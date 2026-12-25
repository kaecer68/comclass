import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AttendanceListSchema,
  AttendanceUpdateResponseSchema,
  AttendanceUpdateSchema,
  RemoteInviteCreateSchema,
  RemoteInviteListSchema,
  RemoteAdmitResponseSchema,
  RemoteJoinResponseSchema,
  RemoteJoinSchema,
  RemoteLeaveResponseSchema,
  RemoteLeaveSchema,
  RemoteWaitingDetailSchema,
  RemoteWaitingListSchema,
  RemoteRosterSchema,
  SpeakingListSchema,
  SpeakingRequestResponseSchema,
  SpeakingRequestSchema,
  SpeakingSetResponseSchema,
  SpeakingSetSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  AttendanceRecord,
  RemoteWaitingStatus,
  SpeakingParticipant,
} from '@comclass/contracts';
import {
  attendanceMinutes,
  closeOpenAttendanceIntervals,
  courseEnrollments,
  sessionAttendance,
  sessionAttendanceIntervals,
  sessionEvents,
  sessionParticipants,
  sessionRemoteInvites,
  sessionWaitingRoom,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database, TenantTransaction } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { signToken } from '../auth/jwt.js';
import { studentAlias } from '../sessions/codes.js';
import { canManageSession } from '../sessions/routes.js';
import type { ExternalSignalPublisher } from '../sessions/external-signal.js';
import {
  updateLiveKitParticipantPublish,
  type LiveKitTokenConfig,
} from '../video/livekit.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });
const WaitingParamsSchema = z.object({
  id: z.string().uuid(),
  waitingId: z.string().uuid(),
});
const AttendanceParamsSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});
const SpeakingParamsSchema = z.object({
  id: z.string().uuid(),
  participantId: z.string().uuid(),
});

const INVITE_TTL_MS = 30 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function createRawToken(): string {
  return randomBytes(32).toString('base64url');
}

function requireStudent(auth: AuthClaims): void {
  if (auth.role !== 'student') {
    throw new AppError('FORBIDDEN', '僅學生可執行此操作', 403);
  }
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/**
 * 在租戶交易內附加一筆課堂事件。版本號以課堂為鎖逐筆遞增，
 * 避免 session_events 的 (session_id, version) 唯一鍵衝突。
 */
async function appendSessionEvent(
  tx: TenantTransaction,
  input: {
    sessionId: string;
    orgId: string;
    verb: string;
    objectType: string;
    objectId: string;
    payload?: Record<string, unknown>;
    actorUserId?: string;
  },
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.sessionId}, 0))`,
  );
  const rows = await tx
    .select({ value: sql<number>`coalesce(max(${sessionEvents.version}), 0)` })
    .from(sessionEvents)
    .where(eq(sessionEvents.sessionId, input.sessionId));
  const nextVersion = Number(rows[0]?.value ?? 0) + 1;
  await tx.insert(sessionEvents).values({
    sessionId: input.sessionId,
    orgId: input.orgId,
    version: nextVersion,
    actorParticipantId: null,
    verb: input.verb,
    objectType: input.objectType,
    objectId: input.objectId,
    payloadJson: input.payload ?? {},
  });
}

async function loadManagedSession(
  tx: TenantTransaction,
  auth: AuthClaims,
  sessionId: string,
): Promise<typeof sessions.$inferSelect> {
  const rows = await tx.select().from(sessions).where(eq(sessions.id, sessionId));
  const session = rows[0];
  if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
  if (!(await canManageSession(tx, auth, session))) {
    // 同機構非本班教師一律視為找不到，避免洩漏其他班級存在
    throw new AppError('NOT_FOUND', '找不到課堂', 404);
  }
  return session;
}

async function assertStillEnrolled(
  tx: TenantTransaction,
  session: { courseId: string | null },
  userId: string,
): Promise<void> {
  if (!session.courseId) {
    throw new AppError('FORBIDDEN', '此課堂未綁定班級名冊', 403);
  }
  const rows = await tx
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, session.courseId),
        eq(courseEnrollments.userId, userId),
        eq(courseEnrollments.courseRole, 'student'),
      ),
    );
  if (!rows[0]) {
    throw new AppError('FORBIDDEN', '學生已不在本班名冊，邀請失效', 403);
  }
}

export function registerRemoteRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    publishExternalSignal?: ExternalSignalPublisher['publish'];
    livekit?: LiveKitTokenConfig | null;
  },
) {
  app.post(
    '/api/v1/sessions/:id/remote-invites',
    { schema: { body: RemoteInviteCreateSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
      }
      const body = request.body as { userIds: string[] };
      const userIds = [...new Set(body.userIds)];

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const session = await loadManagedSession(tx, auth, params.data.id);
          if (!session.courseId) {
            throw new AppError('FORBIDDEN', '此課堂未綁定班級名冊，無法發送遠距邀請', 403);
          }

          const userRows = await tx
            .select({ id: users.id })
            .from(users)
            .where(inArray(users.id, userIds));
          if (userRows.length !== userIds.length) {
            throw new AppError('NOT_FOUND', '有學生不存在或不屬於本機構，整批未建立', 404);
          }

          const enrollmentRows = await tx
            .select({ userId: courseEnrollments.userId })
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, session.courseId!),
                inArray(courseEnrollments.userId, userIds),
                eq(courseEnrollments.courseRole, 'student'),
              ),
            );
          const enrolled = new Set(enrollmentRows.map((row) => row.userId));
          if (userIds.some((userId) => !enrolled.has(userId))) {
            throw new AppError('FORBIDDEN', '有學生不在本班名冊，整批未建立', 403);
          }

          const revoked = await tx
            .update(sessionRemoteInvites)
            .set({ status: 'revoked' })
            .where(
              and(
                eq(sessionRemoteInvites.sessionId, session.id),
                inArray(sessionRemoteInvites.userId, userIds),
                eq(sessionRemoteInvites.status, 'pending'),
              ),
            )
            .returning({ id: sessionRemoteInvites.id, userId: sessionRemoteInvites.userId });
          for (const row of revoked) {
            await appendSessionEvent(tx, {
              sessionId: session.id,
              orgId: auth.orgId,
              verb: 'remote.invite_revoked',
              objectType: 'session_invite',
              objectId: row.id,
              payload: { userId: row.userId },
              actorUserId: auth.sub,
            });
          }
          if (revoked.length > 0) {
            await tx
              .update(sessionWaitingRoom)
              .set({ status: 'rejected', decidedAt: new Date(), decidedBy: auth.sub })
              .where(
                and(
                  eq(sessionWaitingRoom.sessionId, session.id),
                  inArray(
                    sessionWaitingRoom.inviteId,
                    revoked.map((row) => row.id),
                  ),
                  eq(sessionWaitingRoom.status, 'waiting'),
                ),
              );
          }

          const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
          const invites: Array<{
            userId: string;
            inviteId: string;
            token: string;
            expiresAt: string;
          }> = [];
          for (const userId of userIds) {
            const token = createRawToken();
            const rows = await tx
              .insert(sessionRemoteInvites)
              .values({
                orgId: auth.orgId,
                sessionId: session.id,
                userId,
                tokenHash: hashToken(token),
                status: 'pending',
                expiresAt,
                createdBy: auth.sub,
              })
              .returning({ id: sessionRemoteInvites.id });
            const inviteId = rows[0]?.id;
            if (!inviteId) throw new AppError('INTERNAL_ERROR', '建立遠距邀請失敗', 500);
            await appendSessionEvent(tx, {
              sessionId: session.id,
              orgId: auth.orgId,
              verb: 'remote.invite_created',
              objectType: 'session_invite',
              objectId: inviteId,
              payload: { userId, expiresAt: expiresAt.toISOString() },
              actorUserId: auth.sub,
            });
            invites.push({ userId, inviteId, token, expiresAt: expiresAt.toISOString() });
          }
          return { invites };
        },
      );
      return reply.status(201).send(RemoteInviteListSchema.parse(result));
    },
  );

  app.post(
    '/api/v1/remote/join',
    { schema: { body: RemoteJoinSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireStudent(auth);
      const body = request.body as { token: string };

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const tokenHash = hashToken(body.token);
          const inviteRows = await tx
            .select()
            .from(sessionRemoteInvites)
            .where(eq(sessionRemoteInvites.tokenHash, tokenHash))
            .for('update');
          const invite = inviteRows[0];
          if (!invite || invite.userId !== auth.sub) {
            throw new AppError('NOT_FOUND', '邀請無效', 404);
          }
          if (invite.status === 'used') {
            throw new AppError('CONFLICT', '邀請已使用', 409);
          }
          if (invite.status === 'revoked') {
            throw new AppError('CONFLICT', '邀請已撤銷', 409);
          }
          if (invite.expiresAt.getTime() <= Date.now()) {
            throw new AppError('UNAUTHORIZED', '邀請已過期', 401);
          }

          const sessionRows = await tx
            .select({ id: sessions.id, status: sessions.status, courseId: sessions.courseId })
            .from(sessions)
            .where(eq(sessions.id, invite.sessionId));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          if (session.status === 'ended') {
            throw new AppError('CONFLICT', '課堂已結束', 409);
          }
          await assertStillEnrolled(tx, session, auth.sub);

          const existingRows = await tx
            .select()
            .from(sessionWaitingRoom)
            .where(eq(sessionWaitingRoom.inviteId, invite.id));
          const existing = existingRows[0];
          if (existing) {
            return {
              waitingId: existing.id,
              sessionId: existing.sessionId,
              status: existing.status as RemoteWaitingStatus,
            };
          }

          const userRows = await tx
            .select({ displayName: users.displayName })
            .from(users)
            .where(eq(users.id, auth.sub));
          const displayName = userRows[0]?.displayName ?? '匿名學生';
          const waitingId = randomUUID();
          await tx.insert(sessionWaitingRoom).values({
            id: waitingId,
            orgId: auth.orgId,
            sessionId: invite.sessionId,
            inviteId: invite.id,
            userId: auth.sub,
            displayName,
            status: 'waiting',
          });
          await appendSessionEvent(tx, {
            sessionId: invite.sessionId,
            orgId: auth.orgId,
            verb: 'remote.waiting_created',
            objectType: 'session_waiting',
            objectId: waitingId,
            payload: { userId: auth.sub },
            actorUserId: auth.sub,
          });
          return { waitingId, sessionId: invite.sessionId, status: 'waiting' as const };
        },
      );
      return reply.send(RemoteJoinResponseSchema.parse(result));
    },
  );

  app.get('/api/v1/remote/waiting/:waitingId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudent(auth);
    const params = z.object({ waitingId: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '等候 ID 格式錯誤', request.id));
    }

    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select()
          .from(sessionWaitingRoom)
          .where(eq(sessionWaitingRoom.id, params.data.waitingId));
        const waiting = rows[0];
        if (!waiting || waiting.userId !== auth.sub) {
          throw new AppError('NOT_FOUND', '找不到等候紀錄', 404);
        }
        if (waiting.status !== 'admitted') {
          return {
            waitingId: waiting.id,
            sessionId: waiting.sessionId,
            status: waiting.status as RemoteWaitingStatus,
            participantId: null,
            decidedAt: iso(waiting.decidedAt),
          };
        }
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, waiting.sessionId));
        const session = sessionRows[0];
        if (!session || session.status === 'ended') {
          throw new AppError('CONFLICT', '課堂已結束，無法再進入', 409);
        }
        await assertStillEnrolled(tx, session, auth.sub);
        const participantRows = await tx
          .select()
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, waiting.sessionId),
              eq(sessionParticipants.userId, auth.sub),
            ),
          );
        const participant = participantRows[0];
        if (!participant) {
          throw new AppError('CONFLICT', '參與者資料尚未建立', 409);
        }
        const wsToken = await signToken(
          {
            sub: auth.sub,
            orgId: auth.orgId,
            role: 'student',
            sessionId: waiting.sessionId,
            participantId: participant.id,
            nodeRole: 'student',
            displayName: participant.displayName,
            anonAlias: participant.anonAlias,
            inPhysicalRoom: false,
          },
          deps.jwtSecret,
        );
        return {
          waitingId: waiting.id,
          sessionId: waiting.sessionId,
          status: waiting.status as RemoteWaitingStatus,
          participantId: participant.id,
          wsToken,
          decidedAt: iso(waiting.decidedAt),
        };
      },
    );
    return reply.send(RemoteWaitingDetailSchema.parse(result));
  });

  app.get('/api/v1/sessions/:id/remote/waiting', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }

    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const session = await loadManagedSession(tx, auth, params.data.id);
        const rows = await tx
          .select()
          .from(sessionWaitingRoom)
          .where(eq(sessionWaitingRoom.sessionId, session.id))
          .orderBy(asc(sessionWaitingRoom.requestedAt));
        return {
          waiting: rows.map((row) => ({
            waitingId: row.id,
            userId: row.userId,
            displayName: row.displayName,
            status: row.status,
            requestedAt: row.requestedAt.toISOString(),
            decidedAt: iso(row.decidedAt),
          })),
        };
      },
    );
    return reply.send(RemoteWaitingListSchema.parse(result));
  });

  app.post(
    '/api/v1/sessions/:id/remote/waiting/:waitingId/admit',
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = WaitingParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '參數格式錯誤', request.id));
      }

      const admitted = await admitWaiting(deps.db, auth, params.data.id, params.data.waitingId);
      // 學生 wsToken 只由學生本人的 waiting status 端點取得，不得回給教師。
      return reply.send(
        RemoteAdmitResponseSchema.parse({
          waitingId: admitted.waitingId,
          sessionId: admitted.sessionId,
          status: 'admitted',
          participantId: admitted.participantId,
          decidedAt: admitted.decidedAt,
        }),
      );
    },
  );

  app.post(
    '/api/v1/sessions/:id/remote/waiting/:waitingId/reject',
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = WaitingParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '參數格式錯誤', request.id));
      }

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          await loadManagedSession(tx, auth, params.data.id);
          const rows = await tx
            .select()
            .from(sessionWaitingRoom)
            .where(
              and(
                eq(sessionWaitingRoom.id, params.data.waitingId),
                eq(sessionWaitingRoom.sessionId, params.data.id),
              ),
            )
            .for('update');
          const waiting = rows[0];
          if (!waiting) throw new AppError('NOT_FOUND', '找不到等候紀錄', 404);
          if (waiting.status === 'admitted') {
            throw new AppError('CONFLICT', '已核准的參與者不可拒絕', 409);
          }
          if (waiting.status === 'rejected') {
            return {
              waitingId: waiting.id,
              sessionId: waiting.sessionId,
              status: 'rejected' as const,
              participantId: null,
              decidedAt: iso(waiting.decidedAt),
            };
          }
          const decidedAt = new Date();
          await tx
            .update(sessionWaitingRoom)
            .set({ status: 'rejected', decidedAt, decidedBy: auth.sub })
            .where(eq(sessionWaitingRoom.id, waiting.id));
          await appendSessionEvent(tx, {
            sessionId: waiting.sessionId,
            orgId: auth.orgId,
            verb: 'remote.waiting_rejected',
            objectType: 'session_waiting',
            objectId: waiting.id,
            payload: { userId: waiting.userId },
            actorUserId: auth.sub,
          });
          return {
            waitingId: waiting.id,
            sessionId: waiting.sessionId,
            status: 'rejected' as const,
            participantId: null,
            decidedAt: decidedAt.toISOString(),
          };
        },
      );
      return reply.send(RemoteWaitingDetailSchema.parse(result));
    },
  );

  app.post(
    '/api/v1/remote/leave',
    { schema: { body: RemoteLeaveSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireStudent(auth);
      const body = request.body as { sessionId: string };

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const participantRows = await tx
            .select({ id: sessionParticipants.id })
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, body.sessionId),
                eq(sessionParticipants.userId, auth.sub),
              ),
            );
          if (!participantRows[0]) {
            throw new AppError('NOT_FOUND', '您不是此課堂的參與者', 404);
          }
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${body.sessionId}, 0))`,
          );
          const leftAt = new Date();
          const closedResult = await closeOpenAttendanceIntervals(tx, {
            sessionId: body.sessionId,
            userId: auth.sub,
            at: leftAt,
          });
          const minutes = closedResult.minutesByUser[auth.sub] ?? 0;
          if (closedResult.closed === 0) {
            const existing = await tx
              .select({ minutes: sessionAttendance.minutes })
              .from(sessionAttendance)
              .where(
                and(
                  eq(sessionAttendance.sessionId, body.sessionId),
                  eq(sessionAttendance.userId, auth.sub),
                ),
              );
            return { closed: false, minutes: existing[0]?.minutes ?? 0 };
          }
          await appendSessionEvent(tx, {
            sessionId: body.sessionId,
            orgId: auth.orgId,
            verb: 'remote.left',
            objectType: 'participant',
            objectId: participantRows[0].id,
            payload: { minutes },
            actorUserId: auth.sub,
          });
          return { closed: true, minutes };
        },
      );
      return reply.send(RemoteLeaveResponseSchema.parse(result));
    },
  );

  app.get('/api/v1/sessions/:id/remote-roster', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }

    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const session = await loadManagedSession(tx, auth, params.data.id);
        if (!session.courseId) {
          return { students: [] };
        }
        const rows = await tx
          .select({
            userId: courseEnrollments.userId,
            displayName: users.displayName,
          })
          .from(courseEnrollments)
          .innerJoin(users, eq(users.id, courseEnrollments.userId))
          .where(
            and(
              eq(courseEnrollments.courseId, session.courseId),
              eq(courseEnrollments.courseRole, 'student'),
            ),
          )
          .orderBy(asc(users.displayName));
        return { students: rows };
      },
    );
    return reply.send(RemoteRosterSchema.parse(result));
  });

  app.get('/api/v1/sessions/:id/attendance', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }

    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const session = await loadManagedSession(tx, auth, params.data.id);
        const participantRows = await tx
          .select()
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, session.id),
              eq(sessionParticipants.nodeRole, 'student'),
            ),
          )
          .orderBy(asc(sessionParticipants.anonAlias));
        const attendanceRows = await tx
          .select()
          .from(sessionAttendance)
          .where(eq(sessionAttendance.sessionId, session.id));
        const intervalRows = await tx
          .select()
          .from(sessionAttendanceIntervals)
          .where(eq(sessionAttendanceIntervals.sessionId, session.id));

        const attendanceByUser = new Map(
          attendanceRows.map((row) => [row.userId, row]),
        );
        const intervalsByUser = new Map<string, typeof intervalRows>();
        for (const row of intervalRows) {
          const list = intervalsByUser.get(row.userId) ?? [];
          list.push(row);
          intervalsByUser.set(row.userId, list);
        }

        const attendance: AttendanceRecord[] = participantRows.map((participant) => {
          const record = participant.userId
            ? attendanceByUser.get(participant.userId)
            : undefined;
          const intervals = participant.userId
            ? (intervalsByUser.get(participant.userId) ?? [])
            : [];
          const minutes =
            intervals.length > 0
              ? attendanceMinutes(
                  intervals,
                  Math.min(Date.now(), session.endedAt?.getTime() ?? Date.now()),
                )
              : (record?.minutes ?? 0);
          let firstJoinedAt = record?.firstJoinedAt ?? null;
          for (const interval of intervals) {
            if (!firstJoinedAt || interval.joinedAt.getTime() < firstJoinedAt.getTime()) {
              firstJoinedAt = interval.joinedAt;
            }
          }
          return {
            participantId: participant.id,
            userId: participant.userId,
            displayName: participant.displayName,
            anonAlias: participant.anonAlias,
            mode: record?.mode ?? null,
            reason: record?.reason ?? null,
            firstJoinedAt: iso(firstJoinedAt),
            lastLeftAt: iso(record?.lastLeftAt),
            minutes,
            source: record?.source ?? null,
            reviewStatus: record?.reviewStatus ?? null,
          };
        });
        if (session.courseId) {
          const rosterRows = await tx
            .select({
              userId: courseEnrollments.userId,
              displayName: users.displayName,
            })
            .from(courseEnrollments)
            .innerJoin(users, eq(users.id, courseEnrollments.userId))
            .where(
              and(
                eq(courseEnrollments.courseId, session.courseId),
                eq(courseEnrollments.courseRole, 'student'),
              ),
            );
          const participantUserIds = new Set(
            participantRows.map((row) => row.userId).filter((id): id is string => Boolean(id)),
          );
          for (const row of rosterRows) {
            if (participantUserIds.has(row.userId)) continue;
            const record = attendanceByUser.get(row.userId);
            attendance.push({
              participantId: `roster:${row.userId}`,
              userId: row.userId,
              displayName: row.displayName,
              anonAlias: '未進班',
              mode: record?.mode ?? null,
              reason: record?.reason ?? null,
              firstJoinedAt: iso(record?.firstJoinedAt),
              lastLeftAt: iso(record?.lastLeftAt),
              minutes: record?.minutes ?? 0,
              source: record?.source ?? null,
              reviewStatus: record?.reviewStatus ?? null,
            });
          }
        }
        return { attendance };
      },
    );
    return reply.send(AttendanceListSchema.parse(result));
  });

  app.patch(
    '/api/v1/sessions/:id/attendance/:userId',
    { schema: { body: AttendanceUpdateSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = AttendanceParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '參數格式錯誤', request.id));
      }
      const body = request.body as { mode: AttendanceRecord['mode']; reason?: string };

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const session = await loadManagedSession(tx, auth, params.data.id);
          const participantRows = await tx
            .select({ id: sessionParticipants.id })
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, session.id),
                eq(sessionParticipants.userId, params.data.userId),
                eq(sessionParticipants.nodeRole, 'student'),
              ),
            );
          if (!participantRows[0]) {
            if (!session.courseId) {
              throw new AppError('NOT_FOUND', '此學生不在本課堂', 404);
            }
            const enrolled = await tx
              .select({ id: courseEnrollments.id })
              .from(courseEnrollments)
              .where(
                and(
                  eq(courseEnrollments.courseId, session.courseId),
                  eq(courseEnrollments.userId, params.data.userId),
                  eq(courseEnrollments.courseRole, 'student'),
                ),
              )
              .limit(1);
            if (!enrolled[0]) {
              throw new AppError('NOT_FOUND', '此學生不在本班名冊', 404);
            }
          }
          const reviewedAt = new Date();
          const rows = await tx
            .insert(sessionAttendance)
            .values({
              orgId: auth.orgId,
              sessionId: session.id,
              userId: params.data.userId,
              mode: body.mode!,
              reason: body.reason ?? null,
              source: 'teacher',
              reviewStatus: 'approved',
              reviewedBy: auth.sub,
              reviewedAt,
            })
            .onConflictDoUpdate({
              target: [sessionAttendance.sessionId, sessionAttendance.userId],
              set: {
                mode: body.mode!,
                reason: body.reason ?? null,
                source: 'teacher',
                reviewStatus: 'approved',
                reviewedBy: auth.sub,
                reviewedAt,
              },
            })
            .returning();
          const record = rows[0];
          if (!record) throw new AppError('INTERNAL_ERROR', '更新出席紀錄失敗', 500);
          await appendSessionEvent(tx, {
            sessionId: session.id,
            orgId: auth.orgId,
            verb: 'attendance_reviewed',
            objectType: 'session_attendance',
            objectId: record.id,
            payload: { userId: params.data.userId, mode: record.mode },
            actorUserId: auth.sub,
          });
          return {
            userId: record.userId,
            mode: record.mode,
            reason: record.reason,
            source: record.source,
            reviewStatus: record.reviewStatus,
            reviewedAt: iso(record.reviewedAt),
          };
        },
      );
      return reply.send(AttendanceUpdateResponseSchema.parse(result));
    },
  );

  app.post(
    '/api/v1/remote/speaking/request',
    { schema: { body: SpeakingRequestSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireStudent(auth);
      const body = request.body as { sessionId: string };

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .select()
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, body.sessionId),
                eq(sessionParticipants.userId, auth.sub),
              ),
            );
          const participant = rows[0];
          if (!participant) {
            throw new AppError('NOT_FOUND', '您尚未加入此課堂', 404);
          }
          if (!participant.speakingRequested) {
            await tx
              .update(sessionParticipants)
              .set({ speakingRequested: true })
              .where(eq(sessionParticipants.id, participant.id));
            await appendSessionEvent(tx, {
              sessionId: body.sessionId,
              orgId: auth.orgId,
              verb: 'request_speaking',
              objectType: 'participant',
              objectId: participant.id,
              payload: { participantId: participant.id, requested: true },
              actorUserId: auth.sub,
            });
          }
          return { participantId: participant.id, requested: true };
        },
      );
      return reply.send(SpeakingRequestResponseSchema.parse(result));
    },
  );

  app.get('/api/v1/sessions/:id/speaking', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }

    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const session = await loadManagedSession(tx, auth, params.data.id);
        const rows = await tx
          .select()
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, session.id))
          .orderBy(asc(sessionParticipants.anonAlias));
        const toItem = (row: typeof rows[number]): SpeakingParticipant => ({
          participantId: row.id,
          userId: row.userId,
          displayName: row.displayName,
          anonAlias: row.anonAlias,
          speakingRequested: row.speakingRequested,
          speakingAllowed: row.speakingAllowed,
        });
        return {
          pending: rows.filter((row) => row.speakingRequested).map(toItem),
          allowed: rows.filter((row) => row.speakingAllowed).map(toItem),
        };
      },
    );
    return reply.send(SpeakingListSchema.parse(result));
  });

  app.post(
    '/api/v1/sessions/:id/speaking/:participantId',
    { schema: { body: SpeakingSetSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = SpeakingParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '參數格式錯誤', request.id));
      }
      const body = request.body as { allowed: boolean };

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const session = await loadManagedSession(tx, auth, params.data.id);
          const rows = await tx
            .select()
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.id, params.data.participantId),
                eq(sessionParticipants.sessionId, session.id),
              ),
            );
          const participant = rows[0];
          if (
            !participant ||
            (participant.nodeRole !== 'student' && participant.nodeRole !== 'field')
          ) {
            throw new AppError('NOT_FOUND', '找不到可授權發言的參與者', 404);
          }
          await tx
            .update(sessionParticipants)
            .set({
              speakingAllowed: body.allowed,
              ...(body.allowed ? { speakingRequested: false } : {}),
            })
            .where(eq(sessionParticipants.id, participant.id));
          await appendSessionEvent(tx, {
            sessionId: session.id,
            orgId: auth.orgId,
            verb: 'set_speaking',
            objectType: 'participant',
            objectId: participant.id,
            payload: { participantId: participant.id, allowed: body.allowed },
            actorUserId: auth.sub,
          });
          return {
            participantId: participant.id,
            allowed: body.allowed,
            identity: participant.userId ?? participant.id,
          };
        },
      );
      if (deps.livekit) {
        await updateLiveKitParticipantPublish(
          deps.livekit,
          `comclass-${params.data.id}`,
          result.identity,
          result.allowed,
        ).catch((error) => {
          console.error('livekit speaking permission update failed', error);
        });
      }
      await deps.publishExternalSignal?.({
        sessionId: params.data.id,
        speaking: { participantId: result.participantId, allowed: result.allowed },
      });
      return reply.send(SpeakingSetResponseSchema.parse(result));
    },
  );
}

async function admitWaiting(
  db: Database,
  auth: AuthClaims,
  sessionId: string,
  waitingId: string,
): Promise<{
  waitingId: string;
  sessionId: string;
  userId: string;
  participantId: string;
  displayName: string;
  anonAlias: string;
  decidedAt: string | null;
}> {
  return withTenantContext(db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
    const session = await loadManagedSession(tx, auth, sessionId);
    if (session.status === 'ended') {
      throw new AppError('CONFLICT', '課堂已結束，不可再核准遠距參與', 409);
    }
    const waitingRows = await tx
      .select()
      .from(sessionWaitingRoom)
      .where(
        and(
          eq(sessionWaitingRoom.id, waitingId),
          eq(sessionWaitingRoom.sessionId, session.id),
        ),
      )
      .for('update');
    const waiting = waitingRows[0];
    if (!waiting) throw new AppError('NOT_FOUND', '找不到等候紀錄', 404);
    if (waiting.status === 'rejected') {
      throw new AppError('CONFLICT', '已拒絕的等候不可核准', 409);
    }

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.id}, 0))`,
    );

    const inviteRows = await tx
      .select()
      .from(sessionRemoteInvites)
      .where(eq(sessionRemoteInvites.id, waiting.inviteId))
      .for('update');
    const invite = inviteRows[0];
    if (!invite) throw new AppError('NOT_FOUND', '找不到邀請', 404);
    if (waiting.status !== 'admitted' && invite.status !== 'pending') {
      throw new AppError('CONFLICT', '邀請已失效，請重新發送', 409);
    }
    await assertStillEnrolled(tx, session, waiting.userId);

    const participantRows = await tx
      .select()
      .from(sessionParticipants)
      .where(
        and(
          eq(sessionParticipants.sessionId, session.id),
          eq(sessionParticipants.userId, waiting.userId),
        ),
      );
    let participant = participantRows[0];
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
      const inserted = await tx
        .insert(sessionParticipants)
        .values({
          sessionId: session.id,
          orgId: auth.orgId,
          userId: waiting.userId,
          displayName: waiting.displayName,
          anonAlias: studentAlias(Number(totals[0]?.value ?? 0) + 1),
          nodeRole: 'student',
          inPhysicalRoom: false,
          isGuest: false,
        })
        .returning();
      participant = inserted[0];
    }
    if (!participant) throw new AppError('INTERNAL_ERROR', '建立參與者失敗', 500);

    const decidedAt = waiting.decidedAt ?? new Date();
    if (waiting.status !== 'admitted') {
      await tx
        .update(sessionWaitingRoom)
        .set({ status: 'admitted', decidedAt, decidedBy: auth.sub })
        .where(eq(sessionWaitingRoom.id, waiting.id));
    }
    await tx
      .update(sessionRemoteInvites)
      .set({ status: 'used', usedAt: new Date() })
      .where(
        and(
          eq(sessionRemoteInvites.id, waiting.inviteId),
          eq(sessionRemoteInvites.status, 'pending'),
        ),
      );

    if (waiting.status !== 'admitted') {
      const insertedAttendance = await tx
        .insert(sessionAttendance)
        .values({
          orgId: auth.orgId,
          sessionId: session.id,
          userId: waiting.userId,
          mode: 'remote',
          firstJoinedAt: new Date(),
          source: 'auto',
          reviewStatus: 'pending',
        })
        .onConflictDoNothing({
          target: [sessionAttendance.sessionId, sessionAttendance.userId],
        })
        .returning({ id: sessionAttendance.id });

      const openRows = await tx
        .select({ id: sessionAttendanceIntervals.id })
        .from(sessionAttendanceIntervals)
        .where(
          and(
            eq(sessionAttendanceIntervals.sessionId, session.id),
            eq(sessionAttendanceIntervals.userId, waiting.userId),
            isNull(sessionAttendanceIntervals.leftAt),
          ),
        );
      if (openRows.length === 0) {
        await tx
          .insert(sessionAttendanceIntervals)
          .values({
            orgId: auth.orgId,
            sessionId: session.id,
            userId: waiting.userId,
            source: 'auto',
          })
          .onConflictDoNothing();
      }

      await appendSessionEvent(tx, {
        sessionId: session.id,
        orgId: auth.orgId,
        verb: 'remote.waiting_admitted',
        objectType: 'session_waiting',
        objectId: waiting.id,
        payload: { userId: waiting.userId, participantId: participant.id },
        actorUserId: auth.sub,
      });
      if (insertedAttendance[0]) {
        await appendSessionEvent(tx, {
          sessionId: session.id,
          orgId: auth.orgId,
          verb: 'attendance_started',
          objectType: 'session_attendance',
          objectId: insertedAttendance[0].id,
          payload: { userId: waiting.userId, mode: 'remote' },
          actorUserId: auth.sub,
        });
      }
    }

    return {
      waitingId: waiting.id,
      sessionId: session.id,
      userId: waiting.userId,
      participantId: participant.id,
      displayName: participant.displayName,
      anonAlias: participant.anonAlias,
      decidedAt: waiting.decidedAt ? iso(waiting.decidedAt) : decidedAt.toISOString(),
    };
  });
}
