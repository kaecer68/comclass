import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, isNull, ne, notExists, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  closeOpenAttendanceIntervals,
  courseEnrollments,
  courses,
  ensureCommunityGroupForEndedSession,
  fieldGuestInvites,
  fieldGuestStreams,
  isUniqueViolation,
  lessons,
  quizSubmissions,
  sessionClassGroups,
  sessionParticipants,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database, TenantTransaction } from '@comclass/db';
import {
  CreateSessionSchema,
  EnterSessionResponseSchema,
  JoinSessionSchema,
  PairProjectorSchema,
  PreClassSummarySchema,
  SessionListItemSchema,
  SessionListQuerySchema,
  UpdateSessionStatusSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateSessionInput,
  EnterSessionResponse,
  JoinSessionResponse,
  PairProjectorInput,
  PairProjectorResponse,
  SessionCreationResponse,
  SessionListItem,
  UpdateSessionStatusInput,
} from '@comclass/contracts';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import {
  isCommunityScopedToken,
  isLtiTicketToken,
  isSessionScopedToken,
  requireAuth,
  requireSessionAuth,
  requireTeacher,
} from '../auth/guard.js';
import { computeSessionMetrics } from '../impact/metrics.js';
import type { AuthClaims } from '../auth/jwt.js';
import { signToken, verifyToken } from '../auth/jwt.js';
import {
  generateAuditCode,
  generateJoinCode,
  generatePairingCode,
  studentAlias,
} from './codes.js';
import { summarizePreClass } from './pre-class-summary.js';
import { deleteLiveKitRoom, type LiveKitTokenConfig } from '../video/livekit.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });

const PAIRING_TTL_MS = 10 * 60 * 1000;

export function registerSessionRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    publishExternalSignal?: (signal: {
      sessionId: string;
      status?: 'scheduled' | 'pre_class' | 'live' | 'paused' | 'ended';
      fieldAsset?: {
        assetId: string;
        atMs: number;
        caption: string | null;
        lat: number | null;
        lng: number | null;
      };
    }) => Promise<void>;
    livekit?: LiveKitTokenConfig | null;
    enqueueArtifacts?: (input: { orgId: string; sessionId: string }) => Promise<void>;
  },
) {
  app.post(
    '/api/v1/sessions',
    { schema: { body: CreateSessionSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const body = request.body as CreateSessionInput;
      const status = body.startMode;
      if (body.auditPolicy !== 'enrolled_only' && body.deliveryMode !== 'online') {
        throw new AppError('VALIDATION_ERROR', '僅線上教室可開放旁聽', 400);
      }

      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const result = await withTenantContext(
            deps.db,
            { orgId: auth.orgId, userId: auth.sub },
            async (tx) => {
              const lessonRows = await tx
                .select()
                .from(lessons)
                .where(and(eq(lessons.id, body.lessonId), eq(lessons.orgId, auth.orgId)));
              const lesson = lessonRows[0];
              if (!lesson) throw new AppError('NOT_FOUND', '找不到教案', 404);

              const courseRows = body.courseId
                ? await tx.select().from(courses).where(eq(courses.id, body.courseId))
                : [];
              const course = courseRows[0];
              if (body.courseId && !course) {
                throw new AppError('NOT_FOUND', '找不到班級', 404);
              }
              if (
                course &&
                auth.role !== 'org_admin' &&
                auth.role !== 'super_admin' &&
                course.createdBy !== auth.sub
              ) {
                const memberRows = await tx
                  .select()
                  .from(courseEnrollments)
                  .where(
                    and(
                      eq(courseEnrollments.courseId, course.id),
                      eq(courseEnrollments.userId, auth.sub),
                    ),
                  );
                const memberRole = memberRows[0]?.courseRole;
                if (memberRole !== 'teacher' && memberRole !== 'co_teacher') {
                  throw new AppError('FORBIDDEN', '您不是這個班級的教師', 403);
                }
              }

              const userRows = await tx
                .select({ displayName: users.displayName })
                .from(users)
                .where(eq(users.id, auth.sub));
              const displayName = userRows[0]?.displayName ?? '授課教師';

              const sessionId = randomUUID();
              const participantId = randomUUID();
              const classGroupId = randomUUID();
              const auditCode = body.auditPolicy === 'code_required' ? generateAuditCode() : null;
              let joinCode = generateJoinCode();
              let pairingCode = generatePairingCode();
              for (let attempt = 0; attempt < 20; attempt += 1) {
                // join_code／pairing_code 的唯一索引是全域的，但 sessions 受 RLS 限制，
                // 直接 select 只看得到同 org，跨 org 碰撞會落到 insert 才爆 unique violation。
                // 這裡改用 SECURITY DEFINER lookup 做全域預檢。
                const conflict = await tx.execute<{ found: number }>(sql`
                  SELECT 1 AS found FROM session_lookup_by_join(${joinCode})
                  UNION ALL
                  SELECT 1 AS found FROM session_lookup_by_pairing(${pairingCode})
                `);
                if (conflict.rows.length === 0) break;
                if (attempt === 19) {
                  throw new AppError('INTERNAL_ERROR', '無法產生唯一課堂代碼', 500);
                }
                joinCode = generateJoinCode();
                pairingCode = generatePairingCode();
              }
              const snapshot = structuredClone(lesson.astJson);
              const initialBlockId =
                status === 'scheduled'
                  ? null
                  : status === 'pre_class'
                    ? (snapshot.blocks.find((block) => block.phase === 'pre_class')?.id ?? null)
                    : (snapshot.blocks.find((block) => block.phase === 'in_class')?.id ?? null);

              await tx.insert(sessions).values({
                id: sessionId,
                orgId: auth.orgId,
                lessonId: lesson.id,
                courseId: course?.id ?? null,
                scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
                lessonSnapshotJson: snapshot,
                leadTeacherId: auth.sub,
                status,
                joinCode,
                pairingCode,
                pairingExpiresAt: new Date(Date.now() + PAIRING_TTL_MS),
                activeBlockId: initialBlockId,
                startedAt: status === 'live' ? new Date() : null,
                deliveryMode: body.deliveryMode,
                auditPolicy: body.auditPolicy,
                auditCode,
                isTestFixture: body.isTestFixture ?? false,
              });

              await tx.insert(sessionClassGroups).values({
                id: classGroupId,
                orgId: auth.orgId,
                sessionId,
                memberOrgId: auth.orgId,
                courseId: course?.id ?? null,
                classLabel: course?.name ?? `${displayName} 的班級`,
                scope: 'same_school',
                roleInBridge: 'origin_host',
                isCurrentLead: true,
              });

              await tx.insert(sessionParticipants).values({
                id: participantId,
                sessionId,
                orgId: auth.orgId,
                userId: auth.sub,
                displayName,
                anonAlias: 'T-01',
                nodeRole: 'lead',
                classGroupId,
                memberOrgId: auth.orgId,
                inPhysicalRoom: true,
                isGuest: false,
              });

              return {
                sessionId,
                participantId,
                joinCode,
                pairingCode,
                displayName,
                status,
                activeBlockId: initialBlockId,
                deliveryMode: body.deliveryMode,
                auditPolicy: body.auditPolicy,
                auditCode,
              };
            },
          );

          const token = await signToken(
            {
              sub: auth.sub,
              orgId: auth.orgId,
              role: auth.role,
              sessionId: result.sessionId,
              participantId: result.participantId,
              nodeRole: 'lead',
              displayName: result.displayName,
              anonAlias: 'T-01',
              inPhysicalRoom: true,
            },
            deps.jwtSecret,
          );
          const response: SessionCreationResponse = {
            sessionId: result.sessionId,
            participantId: result.participantId,
            joinCode: result.joinCode,
            pairingCode: result.pairingCode,
            wsToken: token,
            status: result.status,
            activeBlockId: result.activeBlockId,
            deliveryMode: result.deliveryMode,
            auditPolicy: result.auditPolicy,
            auditCode: result.auditCode,
          };
          return reply.status(201).send(response);
        } catch (error) {
          if (isUniqueViolation(error) && attempt < 4) continue;
          throw error;
        }
      }
      throw new AppError('INTERNAL_ERROR', '無法產生唯一課堂代碼', 500);
    },
  );

  app.post(
    '/api/v1/sessions/pair-projector',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { body: PairProjectorSchema },
    },
    async (request, reply) => {
      const body = request.body as PairProjectorInput;
      const lookup = await deps.db.execute<{
        session_id: string;
        org_id: string;
        pairing_expires_at: string;
      }>(sql`SELECT session_id, org_id, pairing_expires_at FROM session_lookup_by_pairing(${body.pairingCode})`);
      const session = lookup.rows[0];
      if (!session) throw new AppError('NOT_FOUND', '投影配對碼無效', 404);
      if (new Date(session.pairing_expires_at).getTime() < Date.now()) {
        throw new AppError('PAIRING_EXPIRED', '投影配對碼已過期', 410);
      }

      const participantId = randomUUID();
      await withTenantContext(
        deps.db,
        { orgId: session.org_id, userId: null },
        async (tx) => {
          await tx.insert(sessionParticipants).values({
            id: participantId,
            sessionId: session.session_id,
            orgId: session.org_id,
            displayName: '教室大螢幕',
            anonAlias: 'P-01',
            nodeRole: 'projector',
            inPhysicalRoom: true,
            isGuest: true,
          });
        },
      );

      const wsToken = await signToken(
        {
          sub: `projector-${participantId}`,
          orgId: session.org_id,
          role: 'projector',
          sessionId: session.session_id,
          participantId,
          nodeRole: 'projector',
          displayName: '教室大螢幕',
          anonAlias: 'P-01',
          inPhysicalRoom: true,
        },
        deps.jwtSecret,
      );
      const response: PairProjectorResponse = {
        sessionId: session.session_id,
        participantId,
        nodeRole: 'projector',
        wsToken,
      };
      return reply.send(response);
    },
  );

  app.post(
    '/api/v1/sessions/join',
    {
      config: { rateLimit: { max: 300, timeWindow: '1 minute' } },
      schema: { body: JoinSessionSchema },
    },
    async (request, reply) => {
      const body = request.body as z.infer<typeof JoinSessionSchema>;
      const lookup = await deps.db.execute<{ session_id: string; org_id: string }>(
        sql`SELECT session_id, org_id FROM session_lookup_by_join(${body.joinCode})`,
      );
      const session = lookup.rows[0];
      if (!session) throw new AppError('NOT_FOUND', '課堂代碼無效', 404);

      let linkedStudentUserId: string | null = null;
      let linkedMemberOrgId: string | null = null;
      const bearer = request.headers.authorization;
      if (bearer?.startsWith('Bearer ')) {
        try {
          const claims = await verifyToken(bearer.slice('Bearer '.length), deps.jwtSecret);
          if (isLtiTicketToken(claims)) {
            throw new AppError('FORBIDDEN', 'LTI 啟動票券不可直接存取一般／課堂 API', 403);
          }
          if (
            claims.role === 'student' &&
            !isSessionScopedToken(claims) &&
            !isCommunityScopedToken(claims) &&
            claims.orgId === session.org_id
          ) {
            linkedStudentUserId = claims.sub;
            linkedMemberOrgId = claims.orgId;
          }
        } catch {
          linkedStudentUserId = null;
        }
      }

      const participantId = randomUUID();
      const result = await withTenantContext(
        deps.db,
        { orgId: session.org_id, userId: null },
        async (tx) => {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.session_id}, 0))`,
          );
          const totals = await tx
            .select({ value: count() })
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, session.session_id),
                eq(sessionParticipants.nodeRole, 'student'),
              ),
            );
          const alias = studentAlias(Number(totals[0]?.value ?? 0) + 1);
          const displayName = body.displayName ?? '匿名學生';

          await tx.insert(sessionParticipants).values({
            id: participantId,
            sessionId: session.session_id,
            orgId: session.org_id,
            displayName,
            anonAlias: alias,
            nodeRole: 'student',
            userId: linkedStudentUserId,
            memberOrgId: linkedMemberOrgId,
            inPhysicalRoom: body.inPhysicalRoom,
            isGuest: linkedStudentUserId === null,
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          });
          return { alias, displayName };
        },
      );

      const wsToken = await signToken(
        {
          sub: `student-${participantId}`,
          orgId: session.org_id,
          role: 'student',
          sessionId: session.session_id,
          participantId,
          nodeRole: 'student',
          displayName: result.displayName,
          anonAlias: result.alias,
          inPhysicalRoom: body.inPhysicalRoom,
        },
        deps.jwtSecret,
      );
      const response: JoinSessionResponse = {
        sessionId: session.session_id,
        participantId,
        nodeRole: 'student',
        anonAlias: result.alias,
        wsToken,
      };
      return reply.send(response);
    },
  );

  app.get('/api/v1/sessions', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const query = SessionListQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂查詢參數錯誤', request.id));
    }

    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .orderBy(desc(sessions.createdAt));
        const lessonRows = await tx
          .select({ id: lessons.id, title: lessons.title })
          .from(lessons)
          .where(eq(lessons.orgId, auth.orgId));
        const courseRows = await tx
          .select({ id: courses.id, name: courses.name })
          .from(courses);
        const enrollmentRows = await tx
          .select({
            courseId: courseEnrollments.courseId,
            courseRole: courseEnrollments.courseRole,
          })
          .from(courseEnrollments)
          .where(eq(courseEnrollments.userId, auth.sub));
        return { sessionRows, lessonRows, courseRows, enrollmentRows };
      },
    );

    const lessonMap = new Map(result.lessonRows.map((lesson) => [lesson.id, lesson.title]));
    const courseMap = new Map(result.courseRows.map((course) => [course.id, course.name]));
    const teacherCourseIds = new Set(
      result.enrollmentRows
        .filter((entry) => entry.courseRole !== 'student')
        .map((entry) => entry.courseId),
    );
    const studentCourseIds = new Set(
      result.enrollmentRows
        .filter((entry) => entry.courseRole === 'student')
        .map((entry) => entry.courseId),
    );

    let visible = result.sessionRows;
    if (auth.role === 'teacher') {
      visible = visible.filter(
        (session) =>
          session.leadTeacherId === auth.sub ||
          (session.courseId !== null && teacherCourseIds.has(session.courseId)),
      );
    } else if (auth.role === 'student') {
      visible = visible.filter(
        (session) =>
          session.status !== 'scheduled' &&
          session.courseId !== null &&
          studentCourseIds.has(session.courseId),
      );
    } else if (auth.role === 'parent') {
      visible = [];
    }
    if (query.data.courseId) {
      visible = visible.filter((session) => session.courseId === query.data.courseId);
    }
    if (query.data.status) {
      visible = visible.filter((session) => session.status === query.data.status);
    }

    const items: SessionListItem[] = visible.map((session) => ({
      id: session.id,
      lessonId: session.lessonId,
      lessonTitle: lessonMap.get(session.lessonId) ?? '未命名教案',
      courseId: session.courseId,
      courseName: session.courseId ? courseMap.get(session.courseId) ?? null : null,
      status: session.status,
      joinCode: session.joinCode,
      activeBlockId: session.activeBlockId,
      scheduledAt: session.scheduledAt?.toISOString() ?? null,
      startedAt: session.startedAt?.toISOString() ?? null,
      endedAt: session.endedAt?.toISOString() ?? null,
      createdAt: session.createdAt.toISOString(),
    }));
    return reply.send(SessionListItemSchema.array().parse(items));
  });

  app.post('/api/v1/sessions/:id/enter', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = SessionParamsSchema.safeParse(request.params);
    const body = z.object({ as: z.enum(['field']).optional() }).safeParse(request.body ?? {});
    if (!params.success || !body.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const enterAsField = body.data.as === 'field';

    const entered = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);

        const userRows = await tx
          .select()
          .from(users)
          .where(eq(users.id, auth.sub));
        const user = userRows[0];
        if (!user) throw new AppError('NOT_FOUND', '找不到使用者', 404);

        let nodeRole: 'lead' | 'student' | 'field';
        let displayName = user.displayName;
        let anonAlias = '';
        let participantId = '';
        // 先取課堂級鎖再查既有參與者，避免連點產生重複列（partial unique index 為第二道防線）
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.id}, 0))`,
        );
        const existingRows = await tx
          .select()
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, session.id),
              eq(sessionParticipants.userId, auth.sub),
            ),
          );
        let participant = existingRows[0];

        if (auth.role === 'teacher' || auth.role === 'org_admin' || auth.role === 'super_admin') {
          if (!(await canManageSession(tx, auth, session))) {
            throw new AppError('FORBIDDEN', '您無權進入這個課堂', 403);
          }
          nodeRole = enterAsField ? 'field' : 'lead';
          if (!participant) {
            const insertedRows = await tx
              .insert(sessionParticipants)
              .values({
                sessionId: session.id,
                orgId: auth.orgId,
                userId: auth.sub,
                displayName,
                anonAlias: 'T-01',
                nodeRole: 'lead',
                inPhysicalRoom: true,
                isGuest: false,
              })
              .returning();
            participant = insertedRows[0];
          }
          if (!participant) throw new AppError('INTERNAL_ERROR', '無法建立課堂參與者', 500);
          participantId = participant.id;
          anonAlias = participant.anonAlias;
          displayName = participant.displayName;
        } else if (auth.role === 'student') {
          if (session.status === 'scheduled') {
            throw new AppError('FORBIDDEN', '課堂尚未開放，請等候教師開課', 403);
          }
          if (!session.courseId) {
            throw new AppError('FORBIDDEN', '此課堂需使用 6 碼課堂代碼', 403);
          }
          const enrollmentRows = await tx
            .select()
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, session.courseId),
                eq(courseEnrollments.userId, auth.sub),
                eq(courseEnrollments.courseRole, 'student'),
              ),
            );
          if (!enrollmentRows[0]) {
            throw new AppError('FORBIDDEN', '您不在這個課堂的班級名冊', 403);
          }
          nodeRole = enterAsField ? 'field' : 'student';
          if (!participant) {
            const totals = await tx
              .select({ value: count() })
              .from(sessionParticipants)
              .where(
                and(
                  eq(sessionParticipants.sessionId, session.id),
                  eq(sessionParticipants.nodeRole, 'student'),
                ),
              );
            const insertedRows = await tx
              .insert(sessionParticipants)
              .values({
                sessionId: session.id,
                orgId: auth.orgId,
                userId: auth.sub,
                displayName,
                anonAlias: studentAlias(Number(totals[0]?.value ?? 0) + 1),
                nodeRole,
                inPhysicalRoom: true,
                isGuest: false,
              })
              .returning();
            participant = insertedRows[0];
          } else if (participant.nodeRole !== nodeRole) {
            const updatedRows = await tx
              .update(sessionParticipants)
              .set({ nodeRole })
              .where(eq(sessionParticipants.id, participant.id))
              .returning();
            participant = updatedRows[0] ?? participant;
          }
          if (!participant) throw new AppError('INTERNAL_ERROR', '無法建立課堂參與者', 500);
          participantId = participant.id;
          anonAlias = participant.anonAlias;
          displayName = participant.displayName;
        } else {
          throw new AppError('FORBIDDEN', '此角色不可進入課堂', 403);
        }

        return {
          sessionId: session.id,
          participantId,
          nodeRole,
          status: session.status,
          activeBlockId: session.activeBlockId,
          anonAlias,
          displayName,
        };
      },
    );

    const wsToken = await signToken(
      {
        sub: auth.sub,
        orgId: auth.orgId,
        role: auth.role,
        sessionId: entered.sessionId,
        participantId: entered.participantId,
        nodeRole: entered.nodeRole,
        displayName: entered.displayName,
        anonAlias: entered.anonAlias,
        inPhysicalRoom: true,
      },
      deps.jwtSecret,
    );
    const response: EnterSessionResponse = {
      ...entered,
      wsToken,
    };
    return reply.send(EnterSessionResponseSchema.parse(response));
  });

  app.patch(
    '/api/v1/sessions/:id/status',
    { schema: { body: UpdateSessionStatusSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
      }
      const body = request.body as UpdateSessionStatusInput;
      const updated = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          if (!(await canManageSession(tx, auth, session))) {
            throw new AppError('FORBIDDEN', '僅課堂教師可切換狀態', 403);
          }
          if (session.status === 'ended' && body.status !== 'ended') {
            throw new AppError('CONFLICT', '課堂已結束，不可重新開始', 409);
          }

          const blocks = session.lessonSnapshotJson.blocks;
          const firstInClass = blocks.find((block) => block.phase === 'in_class')?.id ?? null;
          const firstPreClass = blocks.find((block) => block.phase === 'pre_class')?.id ?? null;
          const set: Partial<typeof sessions.$inferInsert> = {
            status: body.status,
          };
          if (body.status === 'live') {
            if (!session.activeBlockId || !blocks.some((block) => block.id === session.activeBlockId && block.phase === 'in_class')) {
              set.activeBlockId = firstInClass;
            }
            if (!session.startedAt) set.startedAt = new Date();
          } else if (body.status === 'pre_class' && !session.activeBlockId) {
            set.activeBlockId = firstPreClass;
          } else if (body.status === 'ended' && !session.endedAt) {
            set.endedAt = new Date();
          }

          const rows = await tx
            .update(sessions)
            .set(set)
            .where(eq(sessions.id, session.id))
            .returning({
              id: sessions.id,
              status: sessions.status,
              activeBlockId: sessions.activeBlockId,
              startedAt: sessions.startedAt,
              endedAt: sessions.endedAt,
              orgId: sessions.orgId,
              lessonId: sessions.lessonId,
              courseId: sessions.courseId,
              leadTeacherId: sessions.leadTeacherId,
            });
          const row = rows[0];
          if (!row) throw new AppError('INTERNAL_ERROR', '更新課堂狀態失敗', 500);
          if (body.status === 'ended') {
            await closeOpenAttendanceIntervals(tx, {
              sessionId: row.id,
              at: row.endedAt ?? new Date(),
            });
            await computeSessionMetrics(tx, row);
          }
          return {
            id: row.id,
            status: row.status,
            activeBlockId: row.activeBlockId,
            startedAt: row.startedAt?.toISOString() ?? null,
            endedAt: row.endedAt?.toISOString() ?? null,
          };
        },
      );
      // 通知線上房間的 realtime 節點同步狀態（fire-and-forget，不阻斷 REST 回應）
      if (deps.publishExternalSignal) {
        deps
          .publishExternalSignal({ sessionId: updated.id, status: updated.status })
          .catch(() => undefined);
      }
      if (updated.status === 'ended' && deps.livekit) {
        await deleteLiveKitRoom(deps.livekit, `comclass-${updated.id}`).catch((error) => {
          console.error('livekit room delete failed', error);
        });
      }
      return reply.send(updated);
    },
  );

  app.get('/api/v1/sessions/:id/pre-class-summary', async (request, reply) => {
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
    });
    requireTeacher(auth);

    const summary = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        if (!(await canManageSession(tx, auth, session))) {
          throw new AppError('FORBIDDEN', '僅課堂教師可查看課前學情', 403);
        }
        const participants = await tx
          .select({ id: sessionParticipants.id, nodeRole: sessionParticipants.nodeRole })
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, session.id));
        const submissions = await tx
          .select({
            blockId: quizSubmissions.blockId,
            participantId: quizSubmissions.participantId,
            answersJson: quizSubmissions.answersJson,
          })
          .from(quizSubmissions)
          .where(eq(quizSubmissions.sessionId, session.id));
        return summarizePreClass({
          sessionId: session.id,
          status: session.status,
          blocks: session.lessonSnapshotJson.blocks,
          participants,
          submissions,
        });
      },
    );
    return reply.send(PreClassSummarySchema.parse(summary));
  });

  app.post('/api/v1/sessions/:id/end', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const updated = await tx
          .update(sessions)
          .set({ status: 'ended', endedAt: new Date() })
          .where(
            and(
              eq(sessions.id, params.data.id),
              eq(sessions.leadTeacherId, auth.sub),
              ne(sessions.status, 'ended'),
            ),
          )
          .returning({
            id: sessions.id,
            status: sessions.status,
            orgId: sessions.orgId,
            lessonId: sessions.lessonId,
            courseId: sessions.courseId,
            leadTeacherId: sessions.leadTeacherId,
            startedAt: sessions.startedAt,
            endedAt: sessions.endedAt,
          });
        if (updated[0]) {
          await closeOpenAttendanceIntervals(tx, {
            sessionId: updated[0].id,
            at: updated[0].endedAt ?? new Date(),
          });
          await computeSessionMetrics(tx, updated[0]);
          await ensureCommunityGroupForEndedSession(tx, {
            orgId: auth.orgId,
            sessionId: updated[0].id,
          });
          // P0-1：下課只撤銷尚未被使用的外景邀請（防止下課後新訪客加入）；
          // 已連線者不強制中斷，讓其自然收尾至自行離開或 Token 到期。
          const endedNow = updated[0].endedAt ?? new Date();
          await tx
            .update(fieldGuestInvites)
            .set({ revokedAt: endedNow })
            .where(
              and(
                eq(fieldGuestInvites.sessionId, updated[0].id),
                isNull(fieldGuestInvites.revokedAt),
                notExists(
                  tx
                    .select({ one: sql`1` })
                    .from(fieldGuestStreams)
                    .where(eq(fieldGuestStreams.inviteId, fieldGuestInvites.id)),
                ),
              ),
            );
        }
        if (updated[0]) return updated;
        // 已結束課堂不得覆寫 endedAt（防重呼延長時長）；直接回現有結果
        const existing = await tx
          .select({ id: sessions.id, status: sessions.status })
          .from(sessions)
          .where(and(eq(sessions.id, params.data.id), eq(sessions.leadTeacherId, auth.sub)));
        return existing;
      },
    );
    const row = rows[0];
    if (!row) return reply.status(404).send(createApiError('NOT_FOUND', '找不到課堂', request.id));
    if (row.status === 'ended') {
      if (deps.enqueueArtifacts) {
        void deps
          .enqueueArtifacts({ orgId: auth.orgId, sessionId: row.id })
          .catch(() => undefined);
      }
      if (deps.publishExternalSignal) {
        deps
          .publishExternalSignal({ sessionId: row.id, status: 'ended' })
          .catch(() => undefined);
      }
      if (deps.livekit) {
        await deleteLiveKitRoom(deps.livekit, `comclass-${row.id}`).catch((error) => {
          console.error('livekit room delete failed', error);
        });
      }
    }
    return reply.send({ id: row.id, status: row.status });
  });
}

export async function canManageSession(
  tx: TenantTransaction,
  auth: AuthClaims,
  session: typeof sessions.$inferSelect,
): Promise<boolean> {
  if (auth.role === 'org_admin' || auth.role === 'super_admin') return true;
  if (session.leadTeacherId === auth.sub) return true;
  if (!session.courseId) return false;
  const rows = await tx
    .select()
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, session.courseId),
        eq(courseEnrollments.userId, auth.sub),
      ),
    );
  const role = rows[0]?.courseRole;
  return role === 'teacher' || role === 'co_teacher';
}

