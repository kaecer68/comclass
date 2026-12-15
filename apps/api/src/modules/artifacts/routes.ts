import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ArtifactDetailSchema,
  ArtifactExportSchema,
  ArtifactExportsResponseSchema,
  ArtifactListItemSchema,
  CreateArtifactExportSchema,
  ParentReportContentSchema,
  ParentReportDtoSchema,
  ParentReportsResponseSchema,
  PatchArtifactSchema,
  PortfolioDraftContentSchema,
  ReturnArtifactSchema,
  RubricAssessmentContentSchema,
  SchoolPortfolioOverviewSchema,
  SessionArtifactsResponseSchema,
  StudentPortfolioResponseSchema,
  TransparencyMetricsSchema,
  createApiError,
  parseArtifactContent,
  type ParentReportDto,
} from '@comclass/contracts';
import {
  aiArtifactExports,
  aiArtifacts,
  auditLogs,
  courses,
  lessons,
  parentStudentLinks,
  sessions,
  users,
  withTenantContext,
  type Database,
  type TenantTransaction,
} from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireOrgAdmin } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { canManageSession } from '../sessions/routes.js';
import { readEffectiveModuleFlags, readOrgDefaultFlags } from '../m7-8/flags.js';
import type { MediaService } from '../media/service.js';

const IdParamsSchema = z.object({ id: z.string().uuid() });
const ParentReportsQuerySchema = z.object({ studentUserId: z.string().uuid() });

type SessionRow = typeof sessions.$inferSelect;
type ArtifactRow = typeof aiArtifacts.$inferSelect;
type ExportRow = typeof aiArtifactExports.$inferSelect;

export interface ArtifactRouteDeps {
  db: Database;
  jwtSecret: string;
  media?: MediaService;
  enqueueArtifacts?: (input: { orgId: string; sessionId: string }) => Promise<void>;
  enqueueArtifactExport?: (input: { orgId: string; exportId: string }) => Promise<void>;
}

async function loadSession(
  tx: TenantTransaction,
  sessionId: string,
): Promise<SessionRow | null> {
  const rows = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  return rows[0] ?? null;
}

async function loadArtifact(
  tx: TenantTransaction,
  artifactId: string,
): Promise<ArtifactRow | null> {
  const rows = await tx.select().from(aiArtifacts).where(eq(aiArtifacts.id, artifactId)).limit(1);
  return rows[0] ?? null;
}

async function requireTeacherAccess(
  tx: TenantTransaction,
  auth: AuthClaims,
  session: SessionRow,
): Promise<void> {
  if (!(await canManageSession(tx, auth, session))) {
    throw new AppError('FORBIDDEN', '無權管理此課堂的學習歷程', 403);
  }
}

async function isApprovedParent(
  tx: TenantTransaction,
  orgId: string,
  parentUserId: string,
  studentUserId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: parentStudentLinks.id })
    .from(parentStudentLinks)
    .where(
      and(
        eq(parentStudentLinks.orgId, orgId),
        eq(parentStudentLinks.parentUserId, parentUserId),
        eq(parentStudentLinks.studentUserId, studentUserId),
        eq(parentStudentLinks.status, 'approved'),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function writeAudit(
  tx: TenantTransaction,
  auth: AuthClaims,
  action: string,
  artifactId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await tx.insert(auditLogs).values({
    orgId: auth.orgId,
    actorUserId: auth.sub,
    action,
    targetType: 'ai_artifact',
    targetId: artifactId,
    metaJson: meta,
  });
}

function toListItem(row: ArtifactRow, studentDisplayName: string) {
  return ArtifactListItemSchema.parse({
    id: row.id,
    sessionId: row.sessionId,
    courseId: row.courseId ?? null,
    studentUserId: row.studentUserId,
    studentDisplayName,
    artifactType: row.artifactType,
    status: row.status,
    generationMode: row.generationMode,
    model: row.model ?? null,
    transparencyHidden: row.transparencyHidden,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function toDetail(row: ArtifactRow, studentDisplayName: string) {
  const transparencyParsed = row.transparencyJson
    ? TransparencyMetricsSchema.safeParse(row.transparencyJson)
    : null;
  const transparency =
    transparencyParsed && transparencyParsed.success ? transparencyParsed.data : null;
  return ArtifactDetailSchema.parse({
    ...toListItem(row, studentDisplayName),
    content: row.contentJson,
    transparency,
  });
}

function toExportDto(row: ExportRow, downloadUrl: string | null) {
  return ArtifactExportSchema.parse({
    id: row.id,
    artifactId: row.artifactId,
    format: row.format,
    status: row.status,
    sizeBytes: row.sizeBytes,
    downloadUrl,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

async function artifactDisplayName(
  tx: TenantTransaction,
  studentUserId: string,
): Promise<string> {
  const rows = await tx
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, studentUserId))
    .limit(1);
  return rows[0]?.displayName ?? '學生';
}

type ArtifactAccess = 'teacher' | 'student' | 'parent';

async function resolveArtifactAccess(
  tx: TenantTransaction,
  auth: AuthClaims,
  artifact: ArtifactRow,
): Promise<ArtifactAccess> {
  if (auth.role === 'teacher' || auth.role === 'org_admin' || auth.role === 'super_admin') {
    const session = await loadSession(tx, artifact.sessionId);
    if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    await requireTeacherAccess(tx, auth, session);
    return 'teacher';
  }
  if (auth.role === 'student') {
    if (
      artifact.artifactType !== 'portfolio_draft' &&
      artifact.artifactType !== 'rubric_assessment'
    ) {
      throw new AppError('NOT_FOUND', '找不到已發布的歷程', 404);
    }
    if (artifact.studentUserId !== auth.sub || artifact.status !== 'published') {
      throw new AppError('NOT_FOUND', '找不到已發布的歷程', 404);
    }
    const session = await loadSession(tx, artifact.sessionId);
    if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    const effective = await readEffectiveModuleFlags(tx, auth.orgId, session.courseId);
    if (!effective.portfolio_draft) {
      throw new AppError('NOT_FOUND', '此課程未開啟歷程模組', 404);
    }
    return 'student';
  }
  if (auth.role === 'parent') {
    if (artifact.artifactType !== 'parent_report') {
      throw new AppError('NOT_FOUND', '找不到已發布的報告', 404);
    }
    if (artifact.status !== 'published') {
      throw new AppError('NOT_FOUND', '找不到已發布的報告', 404);
    }
    if (!(await isApprovedParent(tx, auth.orgId, auth.sub, artifact.studentUserId))) {
      throw new AppError('FORBIDDEN', '未核准的親子連結', 403);
    }
    const session = await loadSession(tx, artifact.sessionId);
    if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    const effective = await readEffectiveModuleFlags(tx, auth.orgId, session.courseId);
    if (!effective.parent_digest) {
      throw new AppError('NOT_FOUND', '此課程未開啟家長報告', 404);
    }
    return 'parent';
  }
  throw new AppError('FORBIDDEN', '此身分無法存取學習歷程', 403);
}

async function buildParentReportDto(
  row: {
    id: string;
    session_id: string;
    student_user_id: string;
    content_json: unknown;
    transparency_hidden: boolean;
    published_at: string | Date;
  },
  lessonTitle: string,
): Promise<ParentReportDto> {
  const parsed = ParentReportContentSchema.safeParse(row.content_json);
  const content = parsed.success
    ? parsed.data
    : null;
  const base = {
    id: row.id,
    studentUserId: row.student_user_id,
    childDisplayName: content?.childDisplayName ?? '學生',
    lessonTitle,
    publishedAt:
      row.published_at instanceof Date
        ? row.published_at.toISOString()
        : new Date(row.published_at).toISOString(),
    weekTheme: content?.weekTheme ?? '本週課堂探究',
    inquiryTopics: content?.inquiryTopics ?? [],
    representativeWorks: content?.representativeWorks ?? [],
    growthHighlights: content?.growthHighlights ?? [],
  };
  const transparency =
    !row.transparency_hidden && content?.transparency ? content.transparency : undefined;
  return ParentReportDtoSchema.parse(
    transparency ? { ...base, transparency } : base,
  );
}

export function registerArtifactRoutes(app: FastifyInstance, deps: ArtifactRouteDeps): void {
  // ── 教師：課堂歷程草稿清單 ──
  app.get('/api/v1/sessions/:id/artifacts', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const session = await loadSession(tx, params.data.id);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        const rows = await tx
          .select()
          .from(aiArtifacts)
          .where(eq(aiArtifacts.sessionId, session.id));
        const studentIds = [...new Set(rows.map((row) => row.studentUserId))];
        const nameRows =
          studentIds.length > 0
            ? await tx
                .select({ id: users.id, displayName: users.displayName })
                .from(users)
                .where(inArray(users.id, studentIds))
            : [];
        const nameMap = new Map(nameRows.map((row) => [row.id, row.displayName]));
        return SessionArtifactsResponseSchema.parse({
          sessionId: session.id,
          artifacts: rows
            .sort((a, b) => {
              const byStudent = a.studentUserId.localeCompare(b.studentUserId);
              return byStudent !== 0 ? byStudent : a.artifactType.localeCompare(b.artifactType);
            })
            .map((row) => toListItem(row, nameMap.get(row.studentUserId) ?? '學生')),
        });
      },
    );
    return reply.send(result);
  });

  // ── 教師：手動補產草稿（idempotent） ──
  app.post('/api/v1/sessions/:id/portfolio/generate', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const sessionId = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const session = await loadSession(tx, params.data.id);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        if (session.status !== 'ended') {
          throw new AppError('CONFLICT', '課堂尚未結束，無法產生歷程草稿', 409);
        }
        return session.id;
      },
    );
    if (deps.enqueueArtifacts) {
      await deps.enqueueArtifacts({ orgId: auth.orgId, sessionId }).catch(() => undefined);
    }
    return reply.status(202).send({ sessionId, status: 'queued' });
  });

  // ── 教師：單一 artifact 詳情 ──
  app.get('/api/v1/artifacts/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const session = await loadSession(tx, artifact.sessionId);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        return toDetail(artifact, await artifactDisplayName(tx, artifact.studentUserId));
      },
    );
    return reply.send(detail);
  });

  // ── 教師：編輯內容／隱藏透明度（teacher_approved 編輯內容會重置為 draft） ──
  app.patch('/api/v1/artifacts/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const body = PatchArtifactSchema.safeParse(request.body);
    if (!body.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '輸入資料格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const session = await loadSession(tx, artifact.sessionId);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        if (artifact.status === 'published') {
          throw new AppError('FORBIDDEN', '已發布的學習歷程不可編輯', 403);
        }
        const update: Partial<typeof aiArtifacts.$inferInsert> = { updatedAt: new Date() };
        if (body.data.content !== undefined) {
          const parsed = parseArtifactContent(artifact.artifactType, body.data.content);
          if (!parsed.ok) {
            throw new AppError('VALIDATION_ERROR', `內容格式不符：${parsed.error}`, 400);
          }
          update.contentJson = parsed.data as Record<string, unknown>;
          if (artifact.status === 'teacher_approved') {
            update.status = 'draft';
            update.approvedBy = null;
            update.approvedAt = null;
            update.publishedBy = null;
            update.publishedAt = null;
          }
        }
        if (body.data.transparencyHidden !== undefined) {
          update.transparencyHidden = body.data.transparencyHidden;
        }
        const updatedRows = await tx
          .update(aiArtifacts)
          .set(update)
          .where(eq(aiArtifacts.id, artifact.id))
          .returning();
        const updated = updatedRows[0]!;
        await writeAudit(tx, auth, 'artifact.edited', artifact.id, {
          fromStatus: artifact.status,
          toStatus: updated.status,
          transparencyHidden: updated.transparencyHidden,
        });
        return toDetail(updated, await artifactDisplayName(tx, updated.studentUserId));
      },
    );
    return reply.send(detail);
  });

  // ── 教師：核准 ──
  app.post('/api/v1/artifacts/:id/approve', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const session = await loadSession(tx, artifact.sessionId);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        if (artifact.status !== 'draft') {
          throw new AppError('CONFLICT', '僅草稿狀態可核准', 409);
        }
        const now = new Date();
        const updatedRows = await tx
          .update(aiArtifacts)
          .set({
            status: 'teacher_approved',
            approvedBy: auth.sub,
            approvedAt: now,
            updatedAt: now,
          })
          .where(eq(aiArtifacts.id, artifact.id))
          .returning();
        const updated = updatedRows[0]!;
        await writeAudit(tx, auth, 'artifact.approved', artifact.id, {
          fromStatus: artifact.status,
          toStatus: updated.status,
        });
        return toDetail(updated, await artifactDisplayName(tx, updated.studentUserId));
      },
    );
    return reply.send(detail);
  });

  // ── 教師：退回 ──
  app.post('/api/v1/artifacts/:id/return', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const body = ReturnArtifactSchema.safeParse(request.body ?? {});
    if (!body.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '輸入資料格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const session = await loadSession(tx, artifact.sessionId);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        if (artifact.status === 'published') {
          throw new AppError('CONFLICT', '已發布的學習歷程不可退回', 409);
        }
        let updated = artifact;
        if (artifact.status === 'teacher_approved') {
          const now = new Date();
          const updatedRows = await tx
            .update(aiArtifacts)
            .set({
              status: 'draft',
              approvedBy: null,
              approvedAt: null,
              publishedBy: null,
              publishedAt: null,
              updatedAt: now,
            })
            .where(eq(aiArtifacts.id, artifact.id))
            .returning();
          updated = updatedRows[0]!;
        }
        await writeAudit(tx, auth, 'artifact.returned', artifact.id, {
          fromStatus: artifact.status,
          toStatus: updated.status,
          ...(body.data.note ? { note: body.data.note } : {}),
        });
        return toDetail(updated, await artifactDisplayName(tx, updated.studentUserId));
      },
    );
    return reply.send(detail);
  });

  // ── 教師：發布 ──
  app.post('/api/v1/artifacts/:id/publish', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const session = await loadSession(tx, artifact.sessionId);
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        await requireTeacherAccess(tx, auth, session);
        if (artifact.status !== 'teacher_approved') {
          throw new AppError('CONFLICT', '需先經教師核准才可發布', 409);
        }
        const now = new Date();
        const updatedRows = await tx
          .update(aiArtifacts)
          .set({ status: 'published', publishedBy: auth.sub, publishedAt: now, updatedAt: now })
          .where(eq(aiArtifacts.id, artifact.id))
          .returning();
        const updated = updatedRows[0]!;
        await writeAudit(tx, auth, 'artifact.published', artifact.id, {
          fromStatus: artifact.status,
          toStatus: updated.status,
        });
        return toDetail(updated, await artifactDisplayName(tx, updated.studentUserId));
      },
    );
    return reply.send(detail);
  });

  // ── 家長：已發布白話報告列表 ──
  app.get('/api/v1/parent/reports', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    if (auth.role !== 'parent') {
      throw new AppError('FORBIDDEN', '僅家長可查看家長報告', 403);
    }
    const query = ParentReportsQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '請提供 studentUserId', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const linked = await isApprovedParent(tx, auth.orgId, auth.sub, query.data.studentUserId);
        if (!linked) throw new AppError('FORBIDDEN', '未核准的親子連結', 403);
        const orgFlags = await readOrgDefaultFlags(tx, auth.orgId);
        const rows = await tx.execute<{
          id: string;
          session_id: string;
          student_user_id: string;
          content_json: unknown;
          transparency_hidden: boolean;
          published_at: string | Date;
        }>(sql`
          SELECT id, session_id, student_user_id, content_json, transparency_hidden, published_at
          FROM ai_artifacts_published
          WHERE org_id = ${auth.orgId}::uuid
            AND student_user_id = ${query.data.studentUserId}::uuid
            AND artifact_type = 'parent_report'
          ORDER BY published_at DESC
          LIMIT 20
        `);
        const items: ParentReportDto[] = [];
        for (const row of rows.rows) {
          const session = await loadSession(tx, row.session_id);
          if (!session) continue;
          const effective = await readEffectiveModuleFlags(tx, auth.orgId, session.courseId);
          if (!effective.parent_digest) continue;
          const lessonRows = await tx
            .select({ title: lessons.title })
            .from(lessons)
            .where(eq(lessons.id, session.lessonId))
            .limit(1);
          const lessonTitle = lessonRows[0]?.title ?? '課堂';
          items.push(await buildParentReportDto(row, lessonTitle));
        }
        return ParentReportsResponseSchema.parse({
          enabled: orgFlags.parent_digest || items.length > 0,
          items,
        });
      },
    );
    return reply.send(result);
  });

  app.get('/api/v1/parent/reports/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    if (auth.role !== 'parent') {
      throw new AppError('FORBIDDEN', '僅家長可查看家長報告', 403);
    }
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '報告 ID 格式錯誤', request.id));
    }
    const dto = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx.execute<{
          id: string;
          session_id: string;
          student_user_id: string;
          content_json: unknown;
          transparency_hidden: boolean;
          published_at: string | Date;
        }>(sql`
          SELECT id, session_id, student_user_id, content_json, transparency_hidden, published_at
          FROM ai_artifacts_published
          WHERE id = ${params.data.id}::uuid
            AND org_id = ${auth.orgId}::uuid
            AND artifact_type = 'parent_report'
          LIMIT 1
        `);
        const row = rows.rows[0];
        if (!row) throw new AppError('NOT_FOUND', '找不到已發布的家長報告', 404);
        const linked = await isApprovedParent(tx, auth.orgId, auth.sub, row.student_user_id);
        if (!linked) throw new AppError('FORBIDDEN', '未核准的親子連結', 403);
        const session = await loadSession(tx, row.session_id);
        if (!session) throw new AppError('NOT_FOUND', '找不到已發布的家長報告', 404);
        const effective = await readEffectiveModuleFlags(tx, auth.orgId, session.courseId);
        if (!effective.parent_digest) {
          throw new AppError('NOT_FOUND', '此課程未開啟家長報告', 404);
        }
        const lessonRows = await tx
          .select({ title: lessons.title })
          .from(lessons)
          .where(eq(lessons.id, session.lessonId))
          .limit(1);
        return buildParentReportDto(row, lessonRows[0]?.title ?? '課堂');
      },
    );
    return reply.send(dto);
  });

  // ── 學生：個人已發布歷程 ──
  app.get('/api/v1/me/portfolio', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    if (auth.role !== 'student') {
      throw new AppError('FORBIDDEN', '僅學生可查看個人歷程', 403);
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const orgFlags = await readOrgDefaultFlags(tx, auth.orgId);
        const rows = await tx.execute<{
          id: string;
          session_id: string;
          artifact_type: 'portfolio_draft' | 'rubric_assessment';
          content_json: unknown;
          published_at: string | Date;
        }>(sql`
          SELECT id, session_id, artifact_type, content_json, published_at
          FROM ai_artifacts_published
          WHERE org_id = ${auth.orgId}::uuid
            AND student_user_id = ${auth.sub}::uuid
            AND artifact_type IN ('portfolio_draft', 'rubric_assessment')
          ORDER BY published_at DESC
          LIMIT 60
        `);
        const portfolioRows = rows.rows.filter((row) => row.artifact_type === 'portfolio_draft');
        const rubricBySession = new Map<string, unknown>();
        for (const row of rows.rows) {
          if (row.artifact_type === 'rubric_assessment' && !rubricBySession.has(row.session_id)) {
            rubricBySession.set(row.session_id, row.content_json);
          }
        }
        const items = [];
        for (const row of portfolioRows.slice(0, 20)) {
          const session = await loadSession(tx, row.session_id);
          if (!session) continue;
          const effective = await readEffectiveModuleFlags(tx, auth.orgId, session.courseId);
          if (!effective.portfolio_draft) continue;
          const lessonRows = await tx
            .select({ title: lessons.title })
            .from(lessons)
            .where(eq(lessons.id, session.lessonId))
            .limit(1);
          const contentParsed = PortfolioDraftContentSchema.safeParse(row.content_json);
          if (!contentParsed.success) continue;
          const rubricRaw = rubricBySession.get(row.session_id);
          const rubricParsed =
            rubricRaw !== undefined
              ? RubricAssessmentContentSchema.safeParse(rubricRaw)
              : null;
          items.push({
            id: row.id,
            lessonTitle: lessonRows[0]?.title ?? contentParsed.data.lessonTitle,
            publishedAt:
              row.published_at instanceof Date
                ? row.published_at.toISOString()
                : new Date(row.published_at).toISOString(),
            content: contentParsed.data,
            rubric: rubricParsed && rubricParsed.success ? rubricParsed.data : null,
          });
        }
        return StudentPortfolioResponseSchema.parse({
          enabled: orgFlags.portfolio_draft || items.length > 0,
          items,
        });
      },
    );
    return reply.send(result);
  });

  // ── 學校治理：最小總覽（org_admin／super_admin） ──
  app.get('/api/v1/admin/portfolios/overview', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireOrgAdmin(auth);
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select({ sessionId: aiArtifacts.sessionId, status: aiArtifacts.status })
          .from(aiArtifacts);
        const totals = { draft: 0, teacherApproved: 0, published: 0 };
        const bySession = new Map<
          string,
          { draft: number; teacherApproved: number; published: number }
        >();
        for (const row of rows) {
          const entry = bySession.get(row.sessionId) ?? {
            draft: 0,
            teacherApproved: 0,
            published: 0,
          };
          if (row.status === 'draft') {
            entry.draft += 1;
            totals.draft += 1;
          } else if (row.status === 'teacher_approved') {
            entry.teacherApproved += 1;
            totals.teacherApproved += 1;
          } else {
            entry.published += 1;
            totals.published += 1;
          }
          bySession.set(row.sessionId, entry);
        }
        const sessionIds = [...bySession.keys()];
        if (sessionIds.length === 0) {
          return SchoolPortfolioOverviewSchema.parse({ totals, sessions: [] });
        }
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(inArray(sessions.id, sessionIds));
        const lessonIds = [...new Set(sessionRows.map((row) => row.lessonId))];
        const lessonRows = lessonIds.length
          ? await tx
              .select({ id: lessons.id, title: lessons.title })
              .from(lessons)
              .where(inArray(lessons.id, lessonIds))
          : [];
        const lessonMap = new Map(lessonRows.map((row) => [row.id, row.title]));
        const courseIds = [
          ...new Set(
            sessionRows
              .map((row) => row.courseId)
              .filter((id): id is string => Boolean(id)),
          ),
        ];
        const courseRows = courseIds.length
          ? await tx
              .select({ id: courses.id, name: courses.name })
              .from(courses)
              .where(inArray(courses.id, courseIds))
          : [];
        const courseMap = new Map(courseRows.map((row) => [row.id, row.name]));
        const sessionsSummary = sessionRows
          .map((session) => {
            const counts = bySession.get(session.id) ?? {
              draft: 0,
              teacherApproved: 0,
              published: 0,
            };
            return {
              sessionId: session.id,
              lessonTitle: lessonMap.get(session.lessonId) ?? '課堂',
              courseName: session.courseId ? (courseMap.get(session.courseId) ?? null) : null,
              endedAt: session.endedAt?.toISOString() ?? null,
              draftCount: counts.draft,
              teacherApprovedCount: counts.teacherApproved,
              publishedCount: counts.published,
              pendingReviewCount: counts.draft + counts.teacherApproved,
            };
          })
          .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
        return SchoolPortfolioOverviewSchema.parse({ totals, sessions: sessionsSummary });
      },
    );
    return reply.send(result);
  });

  // ── 匯出：請求 ──
  app.post('/api/v1/artifacts/:id/exports', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const body = CreateArtifactExportSchema.safeParse(request.body);
    if (!body.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '輸入資料格式錯誤', request.id));
    }
    const created = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        await resolveArtifactAccess(tx, auth, artifact);
        const inserted = await tx
          .insert(aiArtifactExports)
          .values({
            orgId: auth.orgId,
            artifactId: artifact.id,
            format: body.data.format,
            status: 'queued',
            requestedBy: auth.sub,
          })
          .returning();
        await writeAudit(tx, auth, 'artifact.export_requested', artifact.id, {
          exportId: inserted[0]!.id,
          format: body.data.format,
        });
        return inserted[0]!;
      },
    );
    if (deps.enqueueArtifactExport) {
      await deps
        .enqueueArtifactExport({ orgId: auth.orgId, exportId: created.id })
        .catch(() => undefined);
    }
    return reply.status(202).send(toExportDto(created, null));
  });

  // ── 匯出：列表（含簽名下載 URL） ──
  app.get('/api/v1/artifacts/:id/exports', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '歷程 ID 格式錯誤', request.id));
    }
    const response = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const artifact = await loadArtifact(tx, params.data.id);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const access = await resolveArtifactAccess(tx, auth, artifact);
        const rows = await tx
          .select()
          .from(aiArtifactExports)
          .where(eq(aiArtifactExports.artifactId, artifact.id))
          .orderBy(desc(aiArtifactExports.createdAt));
        const visibleRows =
          access === 'teacher'
            ? rows
            : rows.filter(
                (row) =>
                  artifact.publishedAt !== null &&
                  row.createdAt.getTime() >= artifact.publishedAt.getTime(),
              );
        const exports = [];
        for (const row of visibleRows) {
          const url =
            row.status === 'ready' && row.s3Key && deps.media
              ? await deps.media.createDownload(row.s3Key)
              : null;
          exports.push(toExportDto(row, url));
        }
        return ArtifactExportsResponseSchema.parse({ artifactId: artifact.id, exports });
      },
    );
    return reply.send(response);
  });

  // ── 匯出：下載（短效簽名 URL） ──
  app.get('/api/v1/artifact-exports/:id/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = IdParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '匯出 ID 格式錯誤', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select()
          .from(aiArtifactExports)
          .where(eq(aiArtifactExports.id, params.data.id))
          .limit(1);
        const exp = rows[0];
        if (!exp) throw new AppError('NOT_FOUND', '找不到匯出檔', 404);
        const artifact = await loadArtifact(tx, exp.artifactId);
        if (!artifact) throw new AppError('NOT_FOUND', '找不到學習歷程', 404);
        const access = await resolveArtifactAccess(tx, auth, artifact);
        if (
          access !== 'teacher' &&
          (artifact.publishedAt === null ||
            exp.createdAt.getTime() < artifact.publishedAt.getTime())
        ) {
          throw new AppError('NOT_FOUND', '找不到匯出檔', 404);
        }
        if (exp.status !== 'ready' || !exp.s3Key) {
          throw new AppError('NOT_FOUND', '匯出檔尚未就緒', 404);
        }
        if (!deps.media) throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
        const url = await deps.media.createDownload(exp.s3Key);
        return { url, expiresInSeconds: 300 };
      },
    );
    return reply.send(result);
  });
}
