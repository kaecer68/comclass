import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AiSplitPlanInputSchema,
  AiSplitPlanResponseSchema,
  CreateErrorEntrySchema,
  CreateErrorPrintExportSchema,
  CreatePlanRevisionResponseSchema,
  CreatePlanRevisionSchema,
  CreateSelfAssessmentSchema,
  CreateSelfDirectedExportResponseSchema,
  CreateSelfDirectedExportSchema,
  CreateSelfDirectedPlanSchema,
  CreateWeeklyLogResponseSchema,
  CreateWeeklyLogSchema,
  DeleteErrorEntryResponseSchema,
  ErrorNotebookEntriesResponseSchema,
  ErrorNotebookEntrySchema,
  ErrorNotebookPrintExportSchema,
  ErrorNotebookReviewResponseSchema,
  ImportAssessmentErrorsResponseSchema,
  ImportAssessmentErrorsSchema,
  LearningBlockDownloadResponseSchema,
  LearningBlockUploadInitResponseSchema,
  LearningBlockUploadInitSchema,
  ParentLearningBlocksDigestSchema,
  ReviewErrorOutcomeSchema,
  SelfAssessmentAttemptResultSchema,
  SelfAssessmentsResponseSchema,
  SelfAssessmentSchema,
  SelfDirectedPlanSchema,
  SelfDirectedPlansResponseSchema,
  SocraticErrorHintInputSchema,
  SocraticErrorHintOutputSchema,
  SubmitSelfAssessmentAttemptSchema,
  TeacherApprovePlanSchema,
  TeacherCourseConceptStatsSchema,
  TeacherGuidanceInputSchema,
  TeacherSelfAssessmentsResponseSchema,
  TeacherSelfAssessmentSchema,
  TeacherSelfDirectedPlanSchema,
  TeacherSelfDirectedPlansResponseSchema,
  UpdateErrorEntrySchema,
  VariantQuestionResponseSchema,
  ErrorCauseSchema,
  type ErrorNotebookEntry,
} from '@comclass/contracts';
import {
  courseEnrollments,
  errorNotebookEntries,
  errorNotebookPrintExports,
  errorReviewLogs,
  selfAssessmentAttempts,
  selfAssessmentQuestions,
  selfAssessments,
  selfDirectedExports,
  selfDirectedLogs,
  selfDirectedPlanRevisions,
  selfDirectedPlans,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import { readEffectiveModuleFlags } from '../m7-8/flags.js';
import type { AuthClaims } from '../auth/jwt.js';
import type { LlmClient } from '../ai/llm.js';
import type { MediaService } from '../media/service.js';
import {
  assertLearningFlag,
  buildSelfDirectedPlanDto,
  buildTeacherPlanDto,
  findAdvisorTeacherId,
  getActorNames,
  getParentLearningBlocksDigest,
  getSelfAssessmentQuestions,
  getTaughtCourseIds,
  planAttentionState,
  planSnapshot,
  requestErrorHint,
  requestVariantQuestion,
  requireCourseTeacherForLearning,
  requireParentRole,
  requireStudentEnrolledForLearning,
  requireStudentPlan,
  requireStudentRole,
  requireTeacherPlan,
  splitPlanWithAi,
  syncSelfDirectedPortfolioDraft,
  toErrorEntryDto,
  toErrorPrintExportDto,
  toQuestionTeacherDto,
  toSelfAssessmentDto,
  toSelfDirectedExportDto,
  toSelfDirectedLogDto,
  toSelfDirectedRevisionDto,
  validateUploadKey,
  writeLearningAudit,
  type ErrorEntryRow,
} from './service.js';

export interface LearningBlocksRouteDeps {
  db: Database;
  jwtSecret: string;
  media?: MediaService;
  llm?: LlmClient | null;
  enqueueLearningBlockPhoto?: (input: {
    orgId: string;
    scope: 'self-directed' | 'error-notebook';
    recordId: string;
  }) => Promise<void>;
  enqueueSelfDirectedExport?: (input: { orgId: string; exportId: string }) => Promise<void>;
  enqueueErrorPrintExport?: (input: { orgId: string; exportId: string }) => Promise<void>;
}

const IdParamsSchema = z.object({ id: z.string().uuid() });
const ExportParamsSchema = z.object({ exportId: z.string().uuid() });
const LogParamsSchema = z.object({ logId: z.string().uuid() });
const EntryParamsSchema = z.object({ entryId: z.string().uuid() });
const CourseParamsSchema = z.object({ courseId: z.string().uuid() });
const CourseAssessmentParamsSchema = z.object({
  courseId: z.string().uuid(),
  id: z.string().uuid(),
});
const ParentParamsSchema = z.object({ studentId: z.string().uuid() });
const TeacherListQuerySchema = z.object({
  status: z.enum(['all', 'needs_approval', 'stuck', 'smooth']).optional(),
});
const ErrorListQuerySchema = z.object({
  subject: z.string().trim().max(60).optional(),
  unitName: z.string().trim().max(120).optional(),
  cause: ErrorCauseSchema.optional(),
  dueOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => value === true || value === 'true')
    .optional(),
});
const StudentAssessmentQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
});

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', message, 400);
  return parsed.data;
}

function requireMedia(media: LearningBlocksRouteDeps['media']) {
  if (!media) throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
  return media;
}

function extFromMime(mimeType: string | null): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'application/pdf') return 'pdf';
  return 'jpg';
}

export function registerLearningBlocksRoutes(
  app: FastifyInstance,
  deps: LearningBlocksRouteDeps,
): void {
  const enqueuePhoto = async (input: {
    orgId: string;
    scope: 'self-directed' | 'error-notebook';
    recordId: string;
  }) => {
    if (deps.enqueueLearningBlockPhoto) await deps.enqueueLearningBlockPhoto(input);
  };
  const enqueueExport = async (input: { orgId: string; exportId: string }) => {
    if (deps.enqueueSelfDirectedExport) await deps.enqueueSelfDirectedExport(input);
  };
  const enqueuePrint = async (input: { orgId: string; exportId: string }) => {
    if (deps.enqueueErrorPrintExport) await deps.enqueueErrorPrintExport(input);
  };

  async function initUpload(
    auth: AuthClaims,
    scope: 'self-directed' | 'error-notebook',
    body: unknown,
  ) {
    requireStudentRole(auth);
    const parsed = parseOrThrow(LearningBlockUploadInitSchema, body, '照片上傳格式錯誤');
    const media = requireMedia(deps.media);
    if (!media.createLearningBlockUpload) {
      throw new AppError('INTERNAL_ERROR', '媒體服務未支援學習區塊上傳', 503);
    }
    const uploadId = randomUUID();
    const ticket = await media.createLearningBlockUpload({
      orgId: auth.orgId,
      scope,
      itemId: uploadId,
      mimeType: parsed.mimeType,
    });
    return LearningBlockUploadInitResponseSchema.parse({
      uploadId,
      originalKey: ticket.key,
      uploadUrl: ticket.uploadUrl,
      expiresInSeconds: ticket.expiresInSeconds,
    });
  }

  // ── 上傳預簽名 ──
  app.post('/api/v1/student/self-directed/logs/init-upload', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      return initUpload(auth, 'self-directed', request.body);
    });
    return reply.status(201).send(result);
  });

  app.post('/api/v1/student/error-notebook/init-upload', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      return initUpload(auth, 'error-notebook', request.body);
    });
    return reply.status(201).send(result);
  });

  // ── 自主學習（學生） ──
  app.get('/api/v1/student/self-directed/plans', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const rows = await tx
        .select()
        .from(selfDirectedPlans)
        .where(eq(selfDirectedPlans.studentId, auth.sub))
        .orderBy(desc(selfDirectedPlans.createdAt));
      const result = [];
      for (const row of rows) {
        const courseFlags = await readLearningFlags(tx, auth.orgId, row.courseId);
        if (!courseFlags.self_directed_plan) continue;
        result.push(await buildSelfDirectedPlanDto(tx, row));
      }
      return result;
    });
    return reply.send(SelfDirectedPlansResponseSchema.parse({ items }));
  });

  app.post('/api/v1/student/self-directed/plans', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const body = parseOrThrow(CreateSelfDirectedPlanSchema, request.body, '自主學習計畫格式錯誤');
    const plan = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      let courseId = body.courseId ?? null;
      if (courseId) {
        await requireStudentEnrolledForLearning(tx, auth, courseId);
      } else {
        const enrollments = await tx
          .select({ courseId: courseEnrollments.courseId })
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.userId, auth.sub),
              eq(courseEnrollments.courseRole, 'student'),
            ),
          )
          .limit(1);
        courseId = enrollments[0]?.courseId ?? null;
      }
      const flags = await readLearningFlags(tx, auth.orgId, courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const advisorTeacherId = await findAdvisorTeacherId(tx, courseId);
      const inserted = await tx
        .insert(selfDirectedPlans)
        .values({
          orgId: auth.orgId,
          studentId: auth.sub,
          courseId,
          advisorTeacherId,
          academicTerm: body.academicTerm,
          category: body.category,
          title: body.title,
          motivation: body.motivation,
          targetHours: body.targetHours,
          milestones: body.milestones,
          status: body.submit ? 'pending_approval' : 'draft',
        })
        .returning();
      const row = inserted[0]!;
      await writeLearningAudit(tx, auth, 'self_directed_plan.created', 'self_directed_plan', row.id, {
        title: row.title,
        category: row.category,
        submit: body.submit,
      });
      return buildSelfDirectedPlanDto(tx, row);
    });
    return reply.status(201).send(SelfDirectedPlanSchema.parse(plan));
  });

  app.get('/api/v1/student/self-directed/plans/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const plan = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const row = await requireStudentPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      return buildSelfDirectedPlanDto(tx, row);
    });
    return reply.send(SelfDirectedPlanSchema.parse(plan));
  });

  app.post('/api/v1/student/self-directed/plans/:id/ai-split', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const body = parseOrThrow(AiSplitPlanInputSchema, request.body ?? {}, 'AI 拆解格式錯誤');
    const plan = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const row = await requireStudentPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      assertLearningFlag(flags, 'ai_tutor', 'AI 功能未開啟');
      return row;
    });
    const result = await splitPlanWithAi(deps.db, { llm: deps.llm ?? null }, {
      orgId: auth.orgId,
      userId: auth.sub,
      planId: plan.id,
      title: body.title ?? plan.title,
      category: body.category ?? plan.category,
      motivation: body.motivation ?? plan.motivation,
    });
    return reply.send(AiSplitPlanResponseSchema.parse(result));
  });

  app.post('/api/v1/student/self-directed/plans/:id/submit', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const plan = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const row = await requireStudentPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      if (row.status === 'active' || row.status === 'completed') {
        throw new AppError('CONFLICT', '計畫已進入執行階段，請使用期中調整', 409);
      }
      const updated = await tx
        .update(selfDirectedPlans)
        .set({ status: 'pending_approval', updatedAt: new Date() })
        .where(eq(selfDirectedPlans.id, row.id))
        .returning();
      await writeLearningAudit(tx, auth, 'self_directed_plan.submitted', 'self_directed_plan', row.id, {});
      return buildSelfDirectedPlanDto(tx, updated[0]!);
    });
    return reply.send(SelfDirectedPlanSchema.parse(plan));
  });

  app.post('/api/v1/student/self-directed/plans/:id/revisions', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const body = parseOrThrow(CreatePlanRevisionSchema, request.body, '計畫調整格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const row = await requireStudentPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const before = planSnapshot(row);
      const nextTitle = body.title ?? row.title;
      const nextMotivation = body.motivation ?? row.motivation;
      const nextTarget = body.targetHours ?? Number(row.targetHours);
      const nextMilestones = body.milestones ?? (Array.isArray(row.milestones) ? row.milestones : []);
      const updated = await tx
        .update(selfDirectedPlans)
        .set({
          title: nextTitle,
          motivation: nextMotivation,
          targetHours: nextTarget,
          milestones: nextMilestones,
          updatedAt: new Date(),
        })
        .where(eq(selfDirectedPlans.id, row.id))
        .returning();
      const after = planSnapshot(updated[0]!);
      const inserted = await tx
        .insert(selfDirectedPlanRevisions)
        .values({
          orgId: auth.orgId,
          planId: row.id,
          actorId: auth.sub,
          revisionType: 'student_revision',
          reason: body.reason,
          snapshotBefore: before,
          snapshotAfter: after,
        })
        .returning();
      await writeLearningAudit(tx, auth, 'self_directed_plan.revised', 'self_directed_plan', row.id, {
        reason: body.reason,
      });
      const actorNames = await getActorNames(tx, [auth.sub]);
      return {
        plan: await buildSelfDirectedPlanDto(tx, updated[0]!),
        revision: toSelfDirectedRevisionDto(inserted[0]!, actorNames.get(auth.sub)),
      };
    });
    return reply.send(CreatePlanRevisionResponseSchema.parse(result));
  });

  app.post('/api/v1/student/self-directed/plans/:id/logs', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const body = parseOrThrow(CreateWeeklyLogSchema, request.body, '每週紀錄格式錯誤');
    let job: { orgId: string; scope: 'self-directed'; recordId: string } | null = null;
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const plan = await requireStudentPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, plan.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      if (plan.status === 'archived') throw new AppError('CONFLICT', '計畫已封存', 409);
      let id: string = randomUUID();
      let originalKey: string | null = null;
      let scanStatus: 'none' | 'pending' = 'none';
      let mimeType: string | null = null;
      let fileSizeBytes: number | null = null;
      if (body.photo) {
        originalKey = validateUploadKey({
          orgId: auth.orgId,
          scope: 'self-directed',
          uploadId: body.photo.uploadId,
          originalKey: body.photo.originalKey,
        });
        id = body.photo.uploadId;
        const existing = await tx
          .select({ id: selfDirectedLogs.id })
          .from(selfDirectedLogs)
          .where(eq(selfDirectedLogs.id, id));
        if (existing[0]) throw new AppError('VALIDATION_ERROR', '上傳識別碼已使用', 400);
        scanStatus = 'pending';
        mimeType = body.photo.mimeType;
        fileSizeBytes = body.photo.fileSizeBytes;
      }
      const inserted = await tx
        .insert(selfDirectedLogs)
        .values({
          id,
          orgId: auth.orgId,
          planId: plan.id,
          studentId: auth.sub,
          weekNo: body.weekNo,
          hoursSpent: body.hoursSpent,
          moodStatus: body.moodStatus,
          summary: body.summary,
          originalKey,
          s3Key: null,
          mimeType,
          fileSizeBytes,
          contentSha256: null,
          scanStatus,
          exifStripped: false,
          scannedAt: null,
        })
        .returning();
      await writeLearningAudit(tx, auth, 'self_directed_log.created', 'self_directed_log', inserted[0]!.id, {
        planId: plan.id,
        weekNo: body.weekNo,
        hoursSpent: body.hoursSpent,
        moodStatus: body.moodStatus,
      });
      if (body.photo) job = { orgId: auth.orgId, scope: 'self-directed', recordId: id };
      const updatedPlan = await tx
        .select()
        .from(selfDirectedPlans)
        .where(eq(selfDirectedPlans.id, plan.id));
      return {
        log: toSelfDirectedLogDto(inserted[0]!),
        plan: await buildSelfDirectedPlanDto(tx, updatedPlan[0]!),
      };
    });
    if (job) await enqueuePhoto(job);
    return reply.status(201).send(CreateWeeklyLogResponseSchema.parse(result));
  });

  app.post('/api/v1/student/self-directed/plans/:id/export-pdf', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const body = parseOrThrow(CreateSelfDirectedExportSchema, request.body ?? {}, '匯出格式錯誤');
    let job: { orgId: string; exportId: string } | null = null;
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const plan = await requireStudentPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, plan.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const inserted = await tx
        .insert(selfDirectedExports)
        .values({
          orgId: auth.orgId,
          planId: plan.id,
          studentId: auth.sub,
          reflection: body.reflection,
          status: 'pending',
        })
        .returning();
      const exportRow = inserted[0]!;
      let portfolioArtifactId: string | null = null;
      let portfolioMode: 'created' | 'updated' | 'existing' | null = null;
      if (body.syncPortfolio && flags.portfolio_draft) {
        const logs = await tx
          .select()
          .from(selfDirectedLogs)
          .where(eq(selfDirectedLogs.planId, plan.id))
          .orderBy(desc(selfDirectedLogs.createdAt));
        const sync = await syncSelfDirectedPortfolioDraft(tx, {
          orgId: auth.orgId,
          studentUserId: auth.sub,
          plan,
          contentJson: {
            source: 'self_directed_plan',
            planId: plan.id,
            title: plan.title,
            category: plan.category,
            academicTerm: plan.academicTerm,
            targetHours: Number(plan.targetHours),
            milestones: plan.milestones,
            totalHours: logs.reduce((sum, log) => sum + Number(log.hoursSpent), 0),
            logCount: logs.length,
            reflection: body.reflection,
          },
        });
        if (sync) {
          portfolioArtifactId = sync.artifactId;
          portfolioMode = sync.mode;
        }
      }
      await writeLearningAudit(tx, auth, 'self_directed_export.requested', 'self_directed_export', exportRow.id, {
        planId: plan.id,
        syncPortfolio: body.syncPortfolio,
        portfolioArtifactId,
      });
      job = { orgId: auth.orgId, exportId: exportRow.id };
      return {
        export: toSelfDirectedExportDto(exportRow),
        portfolioArtifactId,
        portfolioMode,
      };
    });
    if (job) await enqueueExport(job);
    return reply.status(201).send(CreateSelfDirectedExportResponseSchema.parse(result));
  });

  app.get('/api/v1/student/self-directed/exports/:exportId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(ExportParamsSchema, request.params, '匯出 ID 格式錯誤');
    const exportDto = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(selfDirectedExports)
        .where(and(eq(selfDirectedExports.id, params.exportId), eq(selfDirectedExports.studentId, auth.sub)));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到匯出紀錄', 404);
      const plan = await requireStudentPlan(tx, auth, row.planId);
      const flags = await readLearningFlags(tx, auth.orgId, plan.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      return toSelfDirectedExportDto(row);
    });
    return reply.send(exportDto);
  });

  app.get('/api/v1/student/self-directed/exports/:exportId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(ExportParamsSchema, request.params, '匯出 ID 格式錯誤');
    const exportRow = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(selfDirectedExports)
        .where(and(eq(selfDirectedExports.id, params.exportId), eq(selfDirectedExports.studentId, auth.sub)));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到匯出檔案', 404);
      const plan = await requireStudentPlan(tx, auth, row.planId);
      const flags = await readLearningFlags(tx, auth.orgId, plan.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      if (row.status !== 'ready' || !row.s3Key) {
        throw new AppError('NOT_FOUND', '找不到匯出檔案', 404);
      }
      return row;
    });
    const media = requireMedia(deps.media);
    const url = await media.createDownload(exportRow.s3Key!, '自主學習多元表現報告.pdf');
    return reply.send(
      LearningBlockDownloadResponseSchema.parse({
        url,
        fileName: '自主學習多元表現報告.pdf',
        expiresInSeconds: 300,
      }),
    );
  });

  // ── 自主學習（教師指導雷達） ──
  app.get('/api/v1/teacher/self-directed/plans', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const query = parseOrThrow(TeacherListQuerySchema, request.query ?? {}, '篩選格式錯誤');
    const data = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const taught = await getTaughtCourseIds(tx, auth);
      const rows = await tx
        .select()
        .from(selfDirectedPlans)
        .orderBy(desc(selfDirectedPlans.updatedAt));
      const visible = rows.filter((row) => {
        if (auth.role === 'org_admin' || auth.role === 'super_admin') return true;
        if (row.advisorTeacherId === auth.sub) return true;
        return row.courseId ? taught.has(row.courseId) : false;
      });
      const flagCache = new Map<string | null, boolean>();
      const enabledVisible: typeof visible = [];
      for (const row of visible) {
        const key = row.courseId ?? null;
        let enabled = flagCache.get(key);
        if (enabled === undefined) {
          const courseFlags = await readLearningFlags(tx, auth.orgId, row.courseId);
          enabled = courseFlags.self_directed_plan;
          flagCache.set(key, enabled);
        }
        if (enabled) enabledVisible.push(row);
      }
      const allDtos = [];
      for (const row of enabledVisible) {
        const dto = await buildTeacherPlanDto(tx, row);
        const logs = await tx
          .select()
          .from(selfDirectedLogs)
          .where(eq(selfDirectedLogs.planId, row.id))
          .orderBy(desc(selfDirectedLogs.createdAt))
          .limit(1);
        const state = planAttentionState(row, logs[0] ?? null);
        allDtos.push({ dto, state });
      }
      const counts = {
        all: allDtos.length,
        needs_approval: allDtos.filter((item) => item.state === 'needs_approval').length,
        stuck: allDtos.filter((item) => item.state === 'stuck').length,
        smooth: allDtos.filter((item) => item.state === 'smooth').length,
      };
      const filter = query.status ?? 'all';
      const items = allDtos
        .filter((item) => filter === 'all' || item.state === filter)
        .map((item) => item.dto);
      return { items, counts };
    });
    return reply.send(TeacherSelfDirectedPlansResponseSchema.parse(data));
  });

  app.post('/api/v1/teacher/self-directed/plans/:id/approve', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const body = parseOrThrow(TeacherApprovePlanSchema, request.body ?? {}, '核准格式錯誤');
    const plan = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const row = await requireTeacherPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const before = planSnapshot(row);
      const now = new Date();
      const updated = await tx
        .update(selfDirectedPlans)
        .set({ status: 'active', approvedAt: now, approvedBy: auth.sub, updatedAt: now })
        .where(eq(selfDirectedPlans.id, row.id))
        .returning();
      await tx.insert(selfDirectedPlanRevisions).values({
        orgId: auth.orgId,
        planId: row.id,
        actorId: auth.sub,
        revisionType: 'approval',
        reason: body.note?.trim() || '教師已核准計畫書',
        snapshotBefore: before,
        snapshotAfter: planSnapshot(updated[0]!),
      });
      await writeLearningAudit(tx, auth, 'self_directed_plan.approved', 'self_directed_plan', row.id, {
        note: body.note ?? null,
      });
      return buildTeacherPlanDto(tx, updated[0]!);
    });
    return reply.send(TeacherSelfDirectedPlanSchema.parse(plan));
  });

  app.post('/api/v1/teacher/self-directed/plans/:id/feedback', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '計畫 ID 格式錯誤');
    const body = parseOrThrow(TeacherGuidanceInputSchema, request.body, '指導回饋格式錯誤');
    const plan = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const row = await requireTeacherPlan(tx, auth, params.id);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      const snapshot = planSnapshot(row);
      await tx.insert(selfDirectedPlanRevisions).values({
        orgId: auth.orgId,
        planId: row.id,
        actorId: auth.sub,
        revisionType: 'teacher_feedback',
        reason: body.message,
        snapshotBefore: snapshot,
        snapshotAfter: snapshot,
      });
      await tx
        .update(selfDirectedPlans)
        .set({ updatedAt: new Date() })
        .where(eq(selfDirectedPlans.id, row.id));
      await writeLearningAudit(tx, auth, 'self_directed_plan.feedback', 'self_directed_plan', row.id, {
        message: body.message,
      });
      const updated = await tx
        .select()
        .from(selfDirectedPlans)
        .where(eq(selfDirectedPlans.id, row.id));
      return buildTeacherPlanDto(tx, updated[0]!);
    });
    return reply.send(TeacherSelfDirectedPlanSchema.parse(plan));
  });

  app.get('/api/v1/teacher/self-directed/exports/:exportId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(ExportParamsSchema, request.params, '匯出 ID 格式錯誤');
    const exportRow = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(selfDirectedExports)
        .where(eq(selfDirectedExports.id, params.exportId));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到匯出檔案', 404);
      const plan = await requireTeacherPlan(tx, auth, row.planId);
      const flags = await readLearningFlags(tx, auth.orgId, plan.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      if (row.status !== 'ready' || !row.s3Key) throw new AppError('NOT_FOUND', '找不到匯出檔案', 404);
      return row;
    });
    const media = requireMedia(deps.media);
    const url = await media.createDownload(exportRow.s3Key!, '自主學習多元表現報告.pdf');
    return reply.send(
      LearningBlockDownloadResponseSchema.parse({
        url,
        fileName: '自主學習多元表現報告.pdf',
        expiresInSeconds: 300,
      }),
    );
  });

  app.get('/api/v1/learning-blocks/self-directed/logs/:logId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = parseOrThrow(LogParamsSchema, request.params, '週誌 ID 格式錯誤');
    const logRow = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(selfDirectedLogs).where(eq(selfDirectedLogs.id, params.logId));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到週誌', 404);
      const planRows = await tx.select().from(selfDirectedPlans).where(eq(selfDirectedPlans.id, row.planId));
      const plan = planRows[0];
      if (!plan) throw new AppError('NOT_FOUND', '找不到週誌', 404);
      if (auth.role === 'student') {
        if (plan.studentId !== auth.sub) throw new AppError('NOT_FOUND', '找不到週誌', 404);
      } else {
        await requireTeacherPlan(tx, auth, plan.id);
      }
      const flags = await readLearningFlags(tx, auth.orgId, plan.courseId);
      assertLearningFlag(flags, 'self_directed_plan', '自主學習功能未開啟');
      if (row.scanStatus !== 'ready' || !row.s3Key) throw new AppError('NOT_FOUND', '找不到週誌照片', 404);
      return row;
    });
    const media = requireMedia(deps.media);
    const fileName = `自主學習週誌-第${logRow.weekNo}週.${extFromMime(logRow.mimeType)}`;
    const url = await media.createDownload(logRow.s3Key!, fileName);
    return reply.send(
      LearningBlockDownloadResponseSchema.parse({ url, fileName, expiresInSeconds: 300 }),
    );
  });

  // ── 個人錯題本 ──
  app.get('/api/v1/student/error-notebook', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const query = parseOrThrow(ErrorListQuerySchema, request.query ?? {}, '篩選格式錯誤');
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(eq(errorNotebookEntries.studentId, auth.sub))
        .orderBy(desc(errorNotebookEntries.createdAt));
      const now = Date.now();
      const flagCache = new Map<string | null, boolean>();
      const filtered = [];
      for (const row of rows) {
        const key = row.courseId ?? null;
        let enabled = flagCache.get(key);
        if (enabled === undefined) {
          const courseFlags = await readLearningFlags(tx, auth.orgId, row.courseId);
          enabled = courseFlags.self_assessment_errorlog;
          flagCache.set(key, enabled);
        }
        if (!enabled) continue;
        if (query.subject && row.subject !== query.subject) continue;
        if (query.unitName && row.unitName !== query.unitName) continue;
        if (query.cause && !(Array.isArray(row.causes) && row.causes.includes(query.cause))) continue;
        if (query.dueOnly) {
          if (row.nextReviewAt && row.nextReviewAt.getTime() > now) continue;
        }
        filtered.push(row);
      }
      return filtered.map(toErrorEntryDto);
    });
    return reply.send(ErrorNotebookEntriesResponseSchema.parse({ items }));
  });

  app.post('/api/v1/student/error-notebook', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const body = parseOrThrow(CreateErrorEntrySchema, request.body, '錯題資料格式錯誤');
    let job: { orgId: string; scope: 'error-notebook'; recordId: string } | null = null;
    const entry = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId, body.courseId ?? null);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      if (body.courseId) await requireStudentEnrolledForLearning(tx, auth, body.courseId);
      let id: string = randomUUID();
      let originalKey: string | null = null;
      let scanStatus: 'none' | 'pending' = 'none';
      let mimeType: string | null = null;
      let fileSizeBytes: number | null = null;
      if (body.photo) {
        originalKey = validateUploadKey({
          orgId: auth.orgId,
          scope: 'error-notebook',
          uploadId: body.photo.uploadId,
          originalKey: body.photo.originalKey,
        });
        id = body.photo.uploadId;
        const existing = await tx
          .select({ id: errorNotebookEntries.id })
          .from(errorNotebookEntries)
          .where(eq(errorNotebookEntries.id, id));
        if (existing[0]) throw new AppError('VALIDATION_ERROR', '上傳識別碼已使用', 400);
        scanStatus = 'pending';
        mimeType = body.photo.mimeType;
        fileSizeBytes = body.photo.fileSizeBytes;
      }
      const inserted = await tx
        .insert(errorNotebookEntries)
        .values({
          id,
          orgId: auth.orgId,
          studentId: auth.sub,
          courseId: body.courseId ?? null,
          sourceType: body.sourceType,
          sourceQuestionId: body.sourceQuestionId ?? null,
          subject: body.subject,
          unitName: body.unitName,
          title: body.title,
          questionText: body.questionText,
          causes: body.causes,
          solutionNote: body.solutionNote,
          masteredCount: 0,
          originalKey,
          s3Key: null,
          mimeType,
          fileSizeBytes,
          contentSha256: null,
          scanStatus,
          exifStripped: false,
          scannedAt: null,
          rotationDeg: body.rotationDeg,
        })
        .returning();
      await writeLearningAudit(tx, auth, 'error_notebook.created', 'error_notebook_entry', inserted[0]!.id, {
        subject: body.subject,
        unitName: body.unitName,
        sourceType: body.sourceType,
      });
      if (body.photo) job = { orgId: auth.orgId, scope: 'error-notebook', recordId: id };
      return toErrorEntryDto(inserted[0]!);
    });
    if (job) await enqueuePhoto(job);
    return reply.status(201).send(ErrorNotebookEntrySchema.parse(entry));
  });

  app.patch('/api/v1/student/error-notebook/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '錯題 ID 格式錯誤');
    const body = parseOrThrow(UpdateErrorEntrySchema, request.body, '錯題更新格式錯誤');
    const entry = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(and(eq(errorNotebookEntries.id, params.id), eq(errorNotebookEntries.studentId, auth.sub)));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到錯題', 404);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      const updated = await tx
        .update(errorNotebookEntries)
        .set({
          ...(body.subject !== undefined ? { subject: body.subject } : {}),
          ...(body.unitName !== undefined ? { unitName: body.unitName } : {}),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.questionText !== undefined ? { questionText: body.questionText } : {}),
          ...(body.causes !== undefined ? { causes: body.causes } : {}),
          ...(body.solutionNote !== undefined ? { solutionNote: body.solutionNote } : {}),
          ...(body.rotationDeg !== undefined ? { rotationDeg: body.rotationDeg } : {}),
          updatedAt: new Date(),
        })
        .where(eq(errorNotebookEntries.id, row.id))
        .returning();
      await writeLearningAudit(tx, auth, 'error_notebook.updated', 'error_notebook_entry', row.id, {
        fields: Object.keys(body),
      });
      return toErrorEntryDto(updated[0]!);
    });
    return reply.send(ErrorNotebookEntrySchema.parse(entry));
  });

  app.delete('/api/v1/student/error-notebook/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '錯題 ID 格式錯誤');
    await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(and(eq(errorNotebookEntries.id, params.id), eq(errorNotebookEntries.studentId, auth.sub)));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到錯題', 404);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      await tx.delete(errorNotebookEntries).where(eq(errorNotebookEntries.id, row.id));
      await writeLearningAudit(tx, auth, 'error_notebook.deleted', 'error_notebook_entry', row.id, {});
    });
    return reply.send(DeleteErrorEntryResponseSchema.parse({ deleted: true }));
  });

  app.post('/api/v1/student/error-notebook/:id/review', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '錯題 ID 格式錯誤');
    const body = parseOrThrow(ReviewErrorOutcomeSchema, request.body, '複習結果格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(and(eq(errorNotebookEntries.id, params.id), eq(errorNotebookEntries.studentId, auth.sub)));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到錯題', 404);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      const now = new Date();
      const masteredDelta = body.outcome === 'mastered' ? 1 : 0;
      const nextReviewAt = new Date(
        now.getTime() + (body.outcome === 'mastered' ? 7 : 1) * 24 * 60 * 60 * 1000,
      );
      const updated = await tx
        .update(errorNotebookEntries)
        .set({
          masteredCount: row.masteredCount + masteredDelta,
          lastReviewedAt: now,
          nextReviewAt,
          updatedAt: now,
        })
        .where(eq(errorNotebookEntries.id, row.id))
        .returning();
      const reviewLog = await tx
        .insert(errorReviewLogs)
        .values({
          orgId: auth.orgId,
          entryId: row.id,
          studentId: auth.sub,
          outcome: body.outcome,
        })
        .returning();
      await writeLearningAudit(tx, auth, 'error_notebook.reviewed', 'error_notebook_entry', row.id, {
        outcome: body.outcome,
      });
      return { entry: toErrorEntryDto(updated[0]!), reviewLogId: reviewLog[0]!.id };
    });
    return reply.send(ErrorNotebookReviewResponseSchema.parse(result));
  });

  app.post('/api/v1/student/error-notebook/:id/hint', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '錯題 ID 格式錯誤');
    const body = parseOrThrow(SocraticErrorHintInputSchema, request.body, '提示請求格式錯誤');
    const entry = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(and(eq(errorNotebookEntries.id, params.id), eq(errorNotebookEntries.studentId, auth.sub)));
      if (!rows[0]) throw new AppError('NOT_FOUND', '找不到錯題', 404);
      const flags = await readLearningFlags(tx, auth.orgId, rows[0].courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      assertLearningFlag(flags, 'ai_tutor', 'AI 功能未開啟');
      return rows[0];
    });
    const result = await requestErrorHint(deps.db, { llm: deps.llm ?? null }, {
      orgId: auth.orgId,
      userId: auth.sub,
      entry,
      message: body.message,
      hintLevel: body.hintLevel,
    });
    return reply.send(SocraticErrorHintOutputSchema.parse(result));
  });

  app.post('/api/v1/student/error-notebook/:id/variant', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '錯題 ID 格式錯誤');
    const entry = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(and(eq(errorNotebookEntries.id, params.id), eq(errorNotebookEntries.studentId, auth.sub)));
      if (!rows[0]) throw new AppError('NOT_FOUND', '找不到錯題', 404);
      const flags = await readLearningFlags(tx, auth.orgId, rows[0].courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      assertLearningFlag(flags, 'ai_tutor', 'AI 功能未開啟');
      return rows[0];
    });
    const result = await requestVariantQuestion(deps.db, { llm: deps.llm ?? null }, {
      orgId: auth.orgId,
      userId: auth.sub,
      entry,
    });
    return reply.send(VariantQuestionResponseSchema.parse(result));
  });

  app.post('/api/v1/student/error-notebook/print-export', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const body = parseOrThrow(CreateErrorPrintExportSchema, request.body ?? {}, '複習卷匯出格式錯誤');
    let job: { orgId: string; exportId: string } | null = null;
    const exportDto = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      let rows: ErrorEntryRow[] = [];
      const requestedEntryIds = body.entryIds ? [...new Set(body.entryIds)] : [];
      if (requestedEntryIds.length > 0) {
        rows = await tx
          .select()
          .from(errorNotebookEntries)
          .where(
            and(
              eq(errorNotebookEntries.studentId, auth.sub),
              inArray(errorNotebookEntries.id, requestedEntryIds),
            ),
          );
        if (rows.length !== requestedEntryIds.length) {
          throw new AppError('VALIDATION_ERROR', '包含不屬於你的錯題', 400);
        }
      } else {
        const all = await tx
          .select()
          .from(errorNotebookEntries)
          .where(eq(errorNotebookEntries.studentId, auth.sub))
          .orderBy(desc(errorNotebookEntries.createdAt));
        rows = all.filter((row) => {
          if (body.subject && row.subject !== body.subject) return false;
          if (body.unitName && row.unitName !== body.unitName) return false;
          return true;
        });
      }
      if (rows.length === 0) throw new AppError('VALIDATION_ERROR', '目前範圍沒有可匯出的錯題', 400);
      const entryIds = rows.map((row) => row.id);
      const inserted = await tx
        .insert(errorNotebookPrintExports)
        .values({
          orgId: auth.orgId,
          studentId: auth.sub,
          subject: body.subject ?? null,
          unitName: body.unitName ?? null,
          entryIds,
          status: 'pending',
        })
        .returning();
      await writeLearningAudit(tx, auth, 'error_print_export.requested', 'error_print_export', inserted[0]!.id, {
        entryCount: entryIds.length,
      });
      job = { orgId: auth.orgId, exportId: inserted[0]!.id };
      return toErrorPrintExportDto(inserted[0]!);
    });
    if (job) await enqueuePrint(job);
    return reply.status(201).send(ErrorNotebookPrintExportSchema.parse(exportDto));
  });

  app.get('/api/v1/student/error-notebook/print-exports/:exportId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(ExportParamsSchema, request.params, '匯出 ID 格式錯誤');
    const exportDto = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      const rows = await tx
        .select()
        .from(errorNotebookPrintExports)
        .where(
          and(
            eq(errorNotebookPrintExports.id, params.exportId),
            eq(errorNotebookPrintExports.studentId, auth.sub),
          ),
        );
      if (!rows[0]) throw new AppError('NOT_FOUND', '找不到複習卷匯出紀錄', 404);
      return toErrorPrintExportDto(rows[0]);
    });
    return reply.send(ErrorNotebookPrintExportSchema.parse(exportDto));
  });

  app.get('/api/v1/student/error-notebook/print-exports/:exportId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(ExportParamsSchema, request.params, '匯出 ID 格式錯誤');
    const exportRow = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      const rows = await tx
        .select()
        .from(errorNotebookPrintExports)
        .where(
          and(
            eq(errorNotebookPrintExports.id, params.exportId),
            eq(errorNotebookPrintExports.studentId, auth.sub),
          ),
        );
      const row = rows[0];
      if (!row || row.status !== 'ready' || !row.s3Key) {
        throw new AppError('NOT_FOUND', '找不到複習卷檔案', 404);
      }
      return row;
    });
    const media = requireMedia(deps.media);
    const fileName = '段考錯題複習卷.pdf';
    const url = await media.createDownload(exportRow.s3Key!, fileName);
    return reply.send(
      LearningBlockDownloadResponseSchema.parse({ url, fileName, expiresInSeconds: 300 }),
    );
  });

  app.get('/api/v1/learning-blocks/error-notebook/:entryId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(EntryParamsSchema, request.params, '錯題 ID 格式錯誤');
    const entryRow = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(errorNotebookEntries)
        .where(and(eq(errorNotebookEntries.id, params.entryId), eq(errorNotebookEntries.studentId, auth.sub)));
      const row = rows[0];
      if (!row) throw new AppError('NOT_FOUND', '找不到錯題照片', 404);
      const flags = await readLearningFlags(tx, auth.orgId, row.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      if (row.scanStatus !== 'ready' || !row.s3Key) {
        throw new AppError('NOT_FOUND', '找不到錯題照片', 404);
      }
      return row;
    });
    const media = requireMedia(deps.media);
    const fileName = `錯題本照片.${extFromMime(entryRow.mimeType)}`;
    const url = await media.createDownload(entryRow.s3Key!, fileName);
    return reply.send(
      LearningBlockDownloadResponseSchema.parse({ url, fileName, expiresInSeconds: 300 }),
    );
  });

  // ── 單元自我評測（教師） ──
  app.post('/api/v1/teacher/courses/:courseId/self-assessments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(CourseParamsSchema, request.params, '班級 ID 格式錯誤');
    const body = parseOrThrow(CreateSelfAssessmentSchema, request.body, '自我評測格式錯誤');
    for (const q of body.questions) {
      if (q.correctIndex >= q.options.length) {
        throw new AppError('VALIDATION_ERROR', '正確選項索引超出範圍', 400);
      }
    }
    const assessment = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId, params.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '自我評測功能未開啟');
      await requireCourseTeacherForLearning(tx, auth, params.courseId);
      const inserted = await tx
        .insert(selfAssessments)
        .values({
          orgId: auth.orgId,
          courseId: params.courseId,
          createdBy: auth.sub,
          subject: body.subject,
          unitName: body.unitName,
          title: body.title,
          phase: body.phase,
          isPublished: body.isPublished,
        })
        .returning();
      const assessmentRow = inserted[0]!;
      const questions = [];
      for (let i = 0; i < body.questions.length; i += 1) {
        const q = body.questions[i]!;
        const qInserted = await tx
          .insert(selfAssessmentQuestions)
          .values({
            orgId: auth.orgId,
            assessmentId: assessmentRow.id,
            orderIndex: i,
            conceptTag: q.conceptTag,
            stem: q.stem,
            options: q.options,
            correctIndex: q.correctIndex,
            explanation: q.explanation,
          })
          .returning();
        questions.push(qInserted[0]!);
      }
      await writeLearningAudit(tx, auth, 'self_assessment.created', 'self_assessment', assessmentRow.id, {
        courseId: params.courseId,
        questionCount: questions.length,
      });
      return TeacherSelfAssessmentSchema.parse({
        ...toSelfAssessmentDto(assessmentRow, questions),
        createdBy: assessmentRow.createdBy,
        questions: questions.map(toQuestionTeacherDto),
      });
    });
    return reply.status(201).send(assessment);
  });

  app.get('/api/v1/teacher/courses/:courseId/self-assessments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(CourseParamsSchema, request.params, '班級 ID 格式錯誤');
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId, params.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '自我評測功能未開啟');
      await requireCourseTeacherForLearning(tx, auth, params.courseId);
      const rows = await tx
        .select()
        .from(selfAssessments)
        .where(eq(selfAssessments.courseId, params.courseId))
        .orderBy(desc(selfAssessments.createdAt));
      const result = [];
      for (const row of rows) {
        const questions = await getSelfAssessmentQuestions(tx, row.id);
        result.push(
          TeacherSelfAssessmentSchema.parse({
            ...toSelfAssessmentDto(row, questions),
            createdBy: row.createdBy,
            questions: questions.map(toQuestionTeacherDto),
          }),
        );
      }
      return result;
    });
    return reply.send(TeacherSelfAssessmentsResponseSchema.parse({ items }));
  });

  app.get('/api/v1/teacher/courses/:courseId/self-assessments/:id/concept-stats', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(CourseAssessmentParamsSchema, request.params, '評測 ID 格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId, params.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '自我評測功能未開啟');
      await requireCourseTeacherForLearning(tx, auth, params.courseId);
      const assessmentRows = await tx
        .select()
        .from(selfAssessments)
        .where(
          and(
            eq(selfAssessments.id, params.id),
            eq(selfAssessments.courseId, params.courseId),
          ),
        );
      if (!assessmentRows[0]) throw new AppError('NOT_FOUND', '找不到自我評測', 404);
      const questions = await getSelfAssessmentQuestions(tx, params.id);
      const attempts = await tx
        .select()
        .from(selfAssessmentAttempts)
        .where(eq(selfAssessmentAttempts.assessmentId, params.id))
        .orderBy(desc(selfAssessmentAttempts.createdAt));
      const latestByStudent = new Map<string, (typeof attempts)[number]>();
      for (const attempt of attempts) {
        if (!latestByStudent.has(attempt.studentId)) {
          latestByStudent.set(attempt.studentId, attempt);
        }
      }
      const latestAttempts = [...latestByStudent.values()];
      const participantIds = new Set(latestAttempts.map((attempt) => attempt.studentId));
      const totalParticipants = participantIds.size;
      if (totalParticipants < 5) {
        return {
          assessmentId: params.id,
          totalParticipants,
          privacyThresholdMet: false,
          stats: [],
        };
      }
      const questionById = new Map(questions.map((q) => [q.id, q]));
      const questionIds = questions.map((q) => q.id);
      const linkedEntries = questionIds.length
        ? await tx
            .select()
            .from(errorNotebookEntries)
            .where(inArray(errorNotebookEntries.sourceQuestionId, questionIds))
        : [];
      const conceptMap = new Map<
        string,
        { wrongCount: number; totalCount: number; causes: Map<string, number> }
      >();
      for (const attempt of latestAttempts) {
        const answers = (attempt.answers ?? {}) as Record<string, number>;
        for (const question of questions) {
          const entry = conceptMap.get(question.conceptTag) ?? {
            wrongCount: 0,
            totalCount: 0,
            causes: new Map<string, number>(),
          };
          entry.totalCount += 1;
          if (answers[question.id] !== question.correctIndex) entry.wrongCount += 1;
          conceptMap.set(question.conceptTag, entry);
        }
      }
      for (const entry of linkedEntries) {
        const question = entry.sourceQuestionId ? questionById.get(entry.sourceQuestionId) : null;
        if (!question) continue;
        const bucket = conceptMap.get(question.conceptTag);
        if (!bucket) continue;
        const causes = Array.isArray(entry.causes) ? (entry.causes as string[]) : [];
        for (const cause of causes) {
          bucket.causes.set(cause, (bucket.causes.get(cause) ?? 0) + 1);
        }
      }
      const stats = [...conceptMap.entries()]
        .map(([conceptTag, bucket]) => ({
          conceptTag,
          wrongCount: bucket.wrongCount,
          totalCount: bucket.totalCount,
          wrongRate: bucket.totalCount > 0 ? bucket.wrongCount / bucket.totalCount : 0,
          causes: [...bucket.causes.entries()]
            .map(([cause, count]) => ({ cause, count }))
            .filter((item): item is { cause: z.infer<typeof ErrorCauseSchema>; count: number } =>
              ErrorCauseSchema.safeParse(item.cause).success,
            ),
        }))
        .sort((a, b) => b.wrongRate - a.wrongRate);
      return {
        assessmentId: params.id,
        totalParticipants,
        privacyThresholdMet: true,
        stats,
      };
    });
    return reply.send(TeacherCourseConceptStatsSchema.parse(result));
  });

  // ── 單元自我評測（學生） ──
  app.get('/api/v1/student/self-assessments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const query = parseOrThrow(StudentAssessmentQuerySchema, request.query ?? {}, '篩選格式錯誤');
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const orgFlags = await readLearningFlags(tx, auth.orgId);
      const enrollments = await tx
        .select({ courseId: courseEnrollments.courseId })
        .from(courseEnrollments)
        .where(
          and(
            eq(courseEnrollments.userId, auth.sub),
            eq(courseEnrollments.courseRole, 'student'),
          ),
        );
      const courseIds = enrollments.map((row) => row.courseId);
      if (query.courseId) {
        if (!courseIds.includes(query.courseId)) {
          throw new AppError('NOT_FOUND', '找不到自我評測', 404);
        }
      }
      const requestedCourses = query.courseId ? [query.courseId] : courseIds;
      const allowedCourses: string[] = [];
      for (const courseId of requestedCourses) {
        const courseFlags = await readLearningFlags(tx, auth.orgId, courseId);
        if (courseFlags.self_assessment_errorlog) {
          allowedCourses.push(courseId);
        } else if (query.courseId) {
          throw new AppError('NOT_FOUND', '找不到自我評測', 404);
        }
      }
      if (allowedCourses.length === 0) {
        if (!orgFlags.self_assessment_errorlog) {
          throw new AppError('NOT_FOUND', '自我評測功能未開啟', 404);
        }
        return [];
      }
      const rows = await tx
        .select()
        .from(selfAssessments)
        .where(
          and(
            eq(selfAssessments.isPublished, true),
            inArray(selfAssessments.courseId, allowedCourses),
          ),
        )
        .orderBy(desc(selfAssessments.createdAt));
      const result = [];
      for (const row of rows) {
        const questions = await getSelfAssessmentQuestions(tx, row.id);
        result.push(SelfAssessmentSchema.parse(toSelfAssessmentDto(row, questions)));
      }
      return result;
    });
    return reply.send(SelfAssessmentsResponseSchema.parse({ items }));
  });

  app.post('/api/v1/student/self-assessments/:id/attempts', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '評測 ID 格式錯誤');
    const body = parseOrThrow(SubmitSelfAssessmentAttemptSchema, request.body, '作答格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const assessmentRows = await tx
        .select()
        .from(selfAssessments)
        .where(and(eq(selfAssessments.id, params.id), eq(selfAssessments.isPublished, true)));
      const assessment = assessmentRows[0];
      if (!assessment) throw new AppError('NOT_FOUND', '找不到自我評測', 404);
      const flags = await readLearningFlags(tx, auth.orgId, assessment.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '自我評測功能未開啟');
      await requireStudentEnrolledForLearning(tx, auth, assessment.courseId);
      const questions = await getSelfAssessmentQuestions(tx, assessment.id);
      if (questions.length === 0) throw new AppError('VALIDATION_ERROR', '此評測沒有題目', 400);
      const results = questions.map((question) => {
        const selectedRaw = body.answers[question.id];
        const selectedIndex =
          typeof selectedRaw === 'number' && Number.isInteger(selectedRaw) ? selectedRaw : null;
        const isCorrect = selectedIndex === question.correctIndex;
        return {
          questionId: question.id,
          selectedIndex,
          correctIndex: question.correctIndex,
          isCorrect,
          explanation: question.explanation,
        };
      });
      const correctCount = results.filter((item) => item.isCorrect).length;
      const wrongQuestionIds = results.filter((item) => !item.isCorrect).map((item) => item.questionId);
      const inserted = await tx
        .insert(selfAssessmentAttempts)
        .values({
          orgId: auth.orgId,
          assessmentId: assessment.id,
          studentId: auth.sub,
          answers: body.answers,
          correctCount,
          totalCount: questions.length,
          wrongQuestionIds,
        })
        .returning();
      await writeLearningAudit(tx, auth, 'self_assessment.attempted', 'self_assessment', assessment.id, {
        correctCount,
        totalCount: questions.length,
      });
      return SelfAssessmentAttemptResultSchema.parse({
        attemptId: inserted[0]!.id,
        assessmentId: assessment.id,
        correctCount,
        totalCount: questions.length,
        wrongQuestionIds,
        results,
      });
    });
    return reply.status(201).send(result);
  });

  app.post('/api/v1/student/self-assessments/:id/import-errors', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '評測 ID 格式錯誤');
    const body = parseOrThrow(ImportAssessmentErrorsSchema, request.body ?? {}, '匯入格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const assessmentRows = await tx
        .select()
        .from(selfAssessments)
        .where(and(eq(selfAssessments.id, params.id), eq(selfAssessments.isPublished, true)));
      const assessment = assessmentRows[0];
      if (!assessment) throw new AppError('NOT_FOUND', '找不到自我評測', 404);
      const flags = await readLearningFlags(tx, auth.orgId, assessment.courseId);
      assertLearningFlag(flags, 'self_assessment_errorlog', '錯題本功能未開啟');
      await requireStudentEnrolledForLearning(tx, auth, assessment.courseId);
      let attempt = null;
      if (body.attemptId) {
        const rows = await tx
          .select()
          .from(selfAssessmentAttempts)
          .where(
            and(
              eq(selfAssessmentAttempts.id, body.attemptId),
              eq(selfAssessmentAttempts.studentId, auth.sub),
              eq(selfAssessmentAttempts.assessmentId, assessment.id),
            ),
          );
        attempt = rows[0] ?? null;
      } else {
        const rows = await tx
          .select()
          .from(selfAssessmentAttempts)
          .where(
            and(
              eq(selfAssessmentAttempts.assessmentId, assessment.id),
              eq(selfAssessmentAttempts.studentId, auth.sub),
            ),
          )
          .orderBy(desc(selfAssessmentAttempts.createdAt))
          .limit(1);
        attempt = rows[0] ?? null;
      }
      if (!attempt) throw new AppError('NOT_FOUND', '找不到作答紀錄', 404);
      const wrongIds = Array.isArray(attempt.wrongQuestionIds)
        ? (attempt.wrongQuestionIds as string[])
        : [];
      if (wrongIds.length === 0) {
        return { importedCount: 0, entries: [] };
      }
      const questions = await getSelfAssessmentQuestions(tx, assessment.id);
      const wrongSet = new Set(wrongIds);
      const wrongQuestions = questions.filter((q) => wrongSet.has(q.id));
      const entries: ErrorNotebookEntry[] = [];
      for (const q of wrongQuestions) {
        const existing = await tx
          .select()
          .from(errorNotebookEntries)
          .where(
            and(
              eq(errorNotebookEntries.studentId, auth.sub),
              eq(errorNotebookEntries.sourceQuestionId, q.id),
            ),
          );
        if (existing[0]) continue;
        const inserted = await tx
          .insert(errorNotebookEntries)
          .values({
            orgId: auth.orgId,
            studentId: auth.sub,
            courseId: assessment.courseId,
            sourceType: 'self_assessment',
            sourceQuestionId: q.id,
            subject: assessment.subject,
            unitName: assessment.unitName,
            title: `${assessment.title} 第 ${q.orderIndex + 1} 題`,
            questionText: q.stem,
            causes: ['觀念模糊'],
            solutionNote: q.explanation,
            masteredCount: 0,
            scanStatus: 'none',
          })
          .returning();
        entries.push(toErrorEntryDto(inserted[0]!));
      }
      await writeLearningAudit(tx, auth, 'self_assessment.errors_imported', 'self_assessment', assessment.id, {
        importedCount: entries.length,
      });
      return { importedCount: entries.length, entries };
    });
    return reply.send(ImportAssessmentErrorsResponseSchema.parse(result));
  });

  // ── 家長正向摘要 ──
  app.get('/api/v1/parent/children/:studentId/learning-blocks', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireParentRole(auth);
    const params = parseOrThrow(ParentParamsSchema, request.params, '學生 ID 格式錯誤');
    const digest = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const flags = await readLearningFlags(tx, auth.orgId);
      assertLearningFlag(flags, 'parent_digest', '家長摘要功能未開啟');
      return getParentLearningBlocksDigest(tx, auth.orgId, auth.sub, params.studentId);
    });
    return reply.send(ParentLearningBlocksDigestSchema.parse(digest));
  });
}

async function readLearningFlags(
  tx: import('@comclass/db').TenantTransaction,
  orgId: string,
  courseId?: string | null,
) {
  return readEffectiveModuleFlags(tx, orgId, courseId ?? undefined);
}
