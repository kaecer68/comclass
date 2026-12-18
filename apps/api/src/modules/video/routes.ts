import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AssignMakeupSchema,
  CaptionSourceSchema,
  DeletionReceiptSchema,
  LiveKitTokenSchema,
  MakeupListSchema,
  OrgVideoPolicySchema,
  PlaybackSessionSchema,
  StartRecordingSchema,
  UpdateCaptionSchema,
  UpdateRecordingSchema,
  UpdateVideoPolicySchema,
  VideoConsentSchema,
  accumulateWatchProgress,
  requiredMakeupSeconds,
  VideoProgressSchema,
  VideoRecordingListSchema,
  VideoRecordingSchema,
} from '@comclass/contracts';
import type { AuthClaims } from '../auth/jwt.js';
import {
  auditLogs,
  courseEnrollments,
  lessons,
  sessions,
  sessionAttendance,
  sessionParticipants,
  users,
  videoCaptions,
  videoConsents,
  videoDeletionAssets,
  videoMakeupAssignments,
  videoRecordings,
  withTenantContext,
  type Database,
  type TenantTransaction,
} from '@comclass/db';
import { AppError } from '../../errors.js';
import { isLtiTicketToken, requireAuth, requireOrgAdmin, requireSessionAuth, requireTeacher } from '../auth/guard.js';
import { verifyToken } from '../auth/jwt.js';
import { canManageSession } from '../sessions/routes.js';
import { verifyLiveKitWebhook, type EgressClient } from './egress.js';
import { createLiveKitToken, type LiveKitTokenConfig } from './livekit.js';
import { createPlaybackToken, verifyPlaybackToken } from './playback-token.js';
import { getOrgVideoPolicy, saveOrgVideoPolicy } from './policy.js';
import type { VideoStore } from './storage.js';
import { HlsObjectCache } from './hls-cache.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });
const VideoParamsSchema = z.object({ id: z.string().uuid() });
const CaptionParamsSchema = z.object({ id: z.string().uuid(), language: z.string().min(1) });

type RecordingRow = typeof videoRecordings.$inferSelect;

function recordingDto(row: RecordingRow) {
  return VideoRecordingSchema.parse({
    id: row.id,
    sessionId: row.sessionId,
    courseId: row.courseId,
    title: row.title,
    status: row.status,
    source: row.source,
    durationSeconds: row.durationSeconds,
    sizeBytes: row.sizeBytes,
    captionsStatus: row.captionsStatus,
    publishedSchool: row.publishedSchool,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    readyAt: row.readyAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  });
}

function makeupDto(
  row: typeof videoMakeupAssignments.$inferSelect,
  recordingTitle: string,
) {
  return {
    id: row.id,
    recordingId: row.recordingId,
    studentId: row.studentId,
    status: row.status,
    requiredSeconds: row.requiredSeconds,
    watchedSeconds: row.watchedSeconds,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    recordingTitle,
  };
}

async function loadManagedRecording(
  tx: TenantTransaction,
  auth: AuthClaims,
  recordingId: string,
): Promise<RecordingRow> {
  const rows = await tx
    .select()
    .from(videoRecordings)
    .where(eq(videoRecordings.id, recordingId));
  const recording = rows[0];
  if (!recording) throw new AppError('NOT_FOUND', '找不到錄影', 404);
  const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, recording.sessionId));
  const session = sessionRows[0];
  if (!session || !(await canManageSession(tx, auth, session))) {
    throw new AppError('NOT_FOUND', '找不到錄影', 404);
  }
  return recording;
}

function captionLanguage(value: string): string {
  const language = value.replace(/\.vtt$/i, '').trim();
  if (!/^[A-Za-z0-9_-]{2,20}$/.test(language)) {
    throw new AppError('VALIDATION_ERROR', '字幕語言格式錯誤', 400);
  }
  return language;
}

function captionObjectKey(orgId: string, recordingId: string, language: string): string {
  return `recordings/${orgId}/${recordingId}/captions/${language}.vtt`;
}

async function canViewRecording(
  tx: TenantTransaction,
  auth: AuthClaims,
  recording: RecordingRow,
): Promise<boolean> {
  const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, recording.sessionId));
  const session = sessionRows[0];
  if (!session) return false;
  if (await canManageSession(tx, auth, session)) return true;
  if (!recording.courseId) return false;
  const enrolled = await tx
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, recording.courseId),
        eq(courseEnrollments.userId, auth.sub),
        inArray(courseEnrollments.courseRole, ['student']),
      ),
    );
  return Boolean(enrolled[0]);
}

async function writeAudit(
  tx: TenantTransaction,
  auth: AuthClaims,
  action: string,
  targetId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await tx.insert(auditLogs).values({
    orgId: auth.orgId,
    actorUserId: auth.sub,
    action,
    targetType: 'video_recording',
    targetId,
    metaJson: meta,
  });
}

async function assignAbsentMakeup(
  tx: TenantTransaction,
  recording: RecordingRow,
  assignedBy: string,
): Promise<void> {
  const absent = await tx
    .select({ userId: sessionAttendance.userId })
    .from(sessionAttendance)
    .where(
      and(
        eq(sessionAttendance.sessionId, recording.sessionId),
        inArray(sessionAttendance.mode, ['absent', 'excused']),
      ),
    );
  if (absent.length === 0) return;
  const required = requiredMakeupSeconds(recording.durationSeconds);
  await tx
    .insert(videoMakeupAssignments)
    .values(
      absent.map((row) => ({
        orgId: recording.orgId,
        recordingId: recording.id,
        studentId: row.userId,
        assignedBy,
        requiredSeconds: required,
      })),
    )
    .onConflictDoNothing();
}

function contentDispositionInline(): string {
  return 'inline';
}

export function registerVideoRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    videoStore?: VideoStore;
    egress?: EgressClient | null;
    egressWebhook?: { apiKey: string; apiSecret: string } | null;
    livekit?: LiveKitTokenConfig | null;
    publicBaseUrl?: string;
  },
) {
  const hlsCache = new HlsObjectCache();

  // LiveKit webhook 使用 application/webhook+json，Fastify 預設不解析而回 415。
  app.addContentTypeParser(
    'application/webhook+json',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );

  app.post('/api/v1/sessions/:id/livekit-token', async (request) => {
    if (!deps.livekit) {
      throw new AppError('RECORDING_UNAVAILABLE', '媒體服務尚未設定', 503);
    }
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
    const body = z
      .object({ sessionToken: z.string().min(20).optional() })
      .parse(request.body ?? {});
    let sessionClaims: AuthClaims | null = null;
    if (body.sessionToken) {
      try {
        sessionClaims = await verifyToken(body.sessionToken, deps.jwtSecret);
      } catch {
        throw new AppError('FORBIDDEN', '課堂憑證無效，請重新進入課堂', 403);
      }
      if (isLtiTicketToken(sessionClaims)) {
        throw new AppError('FORBIDDEN', 'LTI 啟動票券不可直接存取一般／課堂 API', 403);
      }
    }
    // 已登入使用者可只靠 auth；訪客（/join）沒有登入 cookie，改用已簽章的 sessionToken。
    let auth: AuthClaims | null = null;
    try {
      auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
        allowUserToken: true,
      });
    } catch (error) {
      if (!sessionClaims) throw error;
    }
    const orgId = auth?.orgId ?? sessionClaims?.orgId;
    if (!orgId) throw new AppError('UNAUTHORIZED', '請先登入或使用有效的課堂憑證', 401);
    return withTenantContext(
      deps.db,
      { orgId, userId: auth?.sub ?? null },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        if (session.status === 'ended') {
          throw new AppError('CONFLICT', '課堂已結束，無法加入視訊', 409);
        }
        let participant;
        if (sessionClaims?.participantId) {
          if (
            sessionClaims.sessionId !== session.id ||
            sessionClaims.orgId !== orgId
          ) {
            throw new AppError('FORBIDDEN', '課堂憑證與目前課堂不符', 403);
          }
          const rows = await tx
            .select()
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.id, sessionClaims.participantId),
                eq(sessionParticipants.sessionId, session.id),
              ),
            );
          participant = rows[0];
        } else if (auth) {
          const rows = await tx
            .select()
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, session.id),
                eq(sessionParticipants.userId, auth.sub),
              ),
            );
          participant = rows[0];
        }
        if (!participant) {
          throw new AppError('FORBIDDEN', '請先進入課堂再開啟視訊', 403);
        }
        const teacherRole = participant.nodeRole === 'lead' || participant.nodeRole === 'co_teacher';
        const canPublish =
          teacherRole || (participant.nodeRole === 'student' && participant.speakingAllowed);
        const roomName = `comclass-${session.id}`;
        const issued = await createLiveKitToken(deps.livekit!, {
          roomName,
          identity: participant.userId ?? participant.id,
          name: teacherRole ? participant.displayName : participant.anonAlias,
          role: participant.nodeRole,
          canPublish,
        });
        return LiveKitTokenSchema.parse({
          url: deps.livekit!.url.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:'),
          token: issued.token,
          roomName,
          canPublish,
          expiresAt: issued.expiresAt,
          turnTlsEnabled: Boolean(deps.livekit!.turnTlsEnabled),
        });
      },
    );
  });

  app.get('/api/v1/admin/video-policy', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireOrgAdmin(auth);
    const policy = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      (tx) => getOrgVideoPolicy(tx, auth.orgId),
    );
    return { policy };
  });

  app.patch(
    '/api/v1/admin/video-policy',
    { schema: { body: UpdateVideoPolicySchema } },
    async (request) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireOrgAdmin(auth);
      const body = request.body as z.infer<typeof UpdateVideoPolicySchema>;
      return withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const current = await getOrgVideoPolicy(tx, auth.orgId);
          const policy = OrgVideoPolicySchema.parse({ ...current, ...body });
          await saveOrgVideoPolicy(tx, auth.orgId, policy);
          await writeAudit(tx, auth, 'video.policy.updated', auth.orgId, { policy });
          return { policy };
        },
      );
    },
  );

  app.get('/api/v1/sessions/:id/recordings', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
    return withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session || !(await canManageSession(tx, auth, session))) {
          throw new AppError('NOT_FOUND', '找不到課堂', 404);
        }
        const rows = await tx
          .select()
          .from(videoRecordings)
          .where(eq(videoRecordings.sessionId, params.data.id))
          .orderBy(desc(videoRecordings.createdAt));
        return VideoRecordingListSchema.parse({ recordings: rows.map(recordingDto) });
      },
    );
  });

  app.post(
    '/api/v1/sessions/:id/recordings',
    { schema: { body: StartRecordingSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
      if (!deps.egress) {
        throw new AppError(
          'RECORDING_UNAVAILABLE',
          '錄影服務尚未設定，請聯絡平台管理員',
          503,
        );
      }
      const body = request.body as z.infer<typeof StartRecordingSchema>;
      const created = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session || !(await canManageSession(tx, auth, session))) {
            throw new AppError('NOT_FOUND', '找不到課堂', 404);
          }
          if (session.status !== 'live' && session.status !== 'paused') {
            throw new AppError('CONFLICT', '只有進行中的課堂可以錄影', 409);
          }
          const policy = await getOrgVideoPolicy(tx, auth.orgId);
          if (policy.recordingDefault === 'off') {
            throw new AppError('CONFLICT', '機構目前未開啟錄影，請先由機構管理員開啟', 409);
          }
          const activeRows = await tx
            .select({ id: videoRecordings.id })
            .from(videoRecordings)
            .where(
              and(
                eq(videoRecordings.sessionId, session.id),
                inArray(videoRecordings.status, ['requested', 'recording', 'processing']),
              ),
            );
          if (activeRows[0]) {
            throw new AppError('CONFLICT', '本課堂已有錄影進行中', 409);
          }
          const lessonRows = await tx
            .select({ title: lessons.title })
            .from(lessons)
            .where(eq(lessons.id, session.lessonId));
          const title =
            body.title ??
            `${lessonRows[0]?.title ?? '課堂'} ${new Date().toLocaleDateString('zh-TW')} 錄影`;
          const id = randomUUID();
          const hlsPrefix = `recordings/${auth.orgId}/${id}/hls/`;
          const rows = await tx
            .insert(videoRecordings)
            .values({
              id,
              orgId: auth.orgId,
              sessionId: session.id,
              courseId: session.courseId,
              createdBy: auth.sub,
              title,
              status: 'requested',
              hlsPrefix,
              playlistKey: `${hlsPrefix}index.m3u8`,
              retentionDays: policy.recordingRetentionDays,
              expiresAt: new Date(
                Date.now() + policy.recordingRetentionDays * 24 * 60 * 60 * 1000,
              ),
            })
            .returning();
          const recording = rows[0];
          if (!recording) throw new Error('建立錄影失敗');
          await writeAudit(tx, auth, 'video.recording.requested', id, {
            sessionId: session.id,
            title,
          });
          return recording;
        },
      );

      try {
        const started = await deps.egress.startRoomComposite({
          roomName: `comclass-${created.sessionId}`,
          orgId: created.orgId,
          recordingId: created.id,
        });
        const updated = await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) => {
            const rows = await tx
              .update(videoRecordings)
              .set({
                status: 'recording',
                egressId: started.egressId,
                updatedAt: new Date(),
              })
              .where(eq(videoRecordings.id, created.id))
              .returning();
            await writeAudit(tx, auth, 'video.recording.started', created.id, {
              egressId: started.egressId,
            });
            return rows[0];
          },
        );
        return reply
          .status(201)
          .send(VideoRecordingSchema.parse(recordingDto(updated ?? created)));
      } catch (error) {
        await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) => {
            await tx
              .update(videoRecordings)
              .set({
                status: 'failed',
                error: error instanceof Error ? error.message : 'Egress 啟動失敗',
                updatedAt: new Date(),
              })
              .where(eq(videoRecordings.id, created.id));
            await writeAudit(tx, auth, 'video.recording.start_failed', created.id, {
              error: error instanceof Error ? error.message : 'unknown',
            });
          },
        );
        throw new AppError('RECORDING_UNAVAILABLE', '錄影服務啟動失敗，請稍後再試', 503);
      }
    },
  );

  app.post('/api/v1/videos/:id/stop', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = VideoParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
    const recording = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const row = await loadManagedRecording(tx, auth, params.data.id);
        if (row.status !== 'recording' && row.status !== 'requested') {
          throw new AppError('CONFLICT', '錄影目前不在錄製中', 409);
        }
        const updated = await tx
          .update(videoRecordings)
          .set({ status: 'processing', updatedAt: new Date() })
          .where(eq(videoRecordings.id, row.id))
          .returning();
        await writeAudit(tx, auth, 'video.recording.stopped', row.id, {});
        return updated[0];
      },
    );
    if (recording?.egressId && deps.egress) {
      await deps.egress.stop(recording.egressId).catch(() => undefined);
    }
    return VideoRecordingSchema.parse(recordingDto(recording!));
  });

  app.patch(
    '/api/v1/videos/:id',
    { schema: { body: UpdateRecordingSchema } },
    async (request) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = VideoParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
      const body = request.body as z.infer<typeof UpdateRecordingSchema>;
      return withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const row = await loadManagedRecording(tx, auth, params.data.id);
          if (row.status === 'withdrawn' || row.status === 'deleted') {
            throw new AppError('CONFLICT', '已撤回的錄影不可修改', 409);
          }
          const rows = await tx
            .update(videoRecordings)
            .set({
              ...(body.title === undefined ? {} : { title: body.title }),
              ...(body.publishedSchool === undefined
                ? {}
                : { publishedSchool: body.publishedSchool }),
              updatedAt: new Date(),
            })
            .where(eq(videoRecordings.id, row.id))
            .returning();
          const updated = rows[0]!;
          if (body.publishedSchool === true && updated.status === 'ready') {
            await assignAbsentMakeup(tx, updated, auth.sub);
          }
          await writeAudit(tx, auth, 'video.recording.updated', row.id, body);
          return VideoRecordingSchema.parse(recordingDto(updated));
        },
      );
    },
  );

  app.get('/api/v1/me/recordings', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    return withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const enrollments = await tx
          .select({ courseId: courseEnrollments.courseId, role: courseEnrollments.courseRole })
          .from(courseEnrollments)
          .where(eq(courseEnrollments.userId, auth.sub));
        const studentCourseIds = enrollments
          .filter((row) => row.role === 'student')
          .map((row) => row.courseId);
        const teacherCourseIds = enrollments
          .filter((row) => row.role !== 'student')
          .map((row) => row.courseId);
        const conditions: SQL[] = [eq(videoRecordings.status, 'ready')];
        const access =
          studentCourseIds.length || teacherCourseIds.length
            ? or(
                ...(studentCourseIds.length
                  ? [inArray(videoRecordings.courseId, studentCourseIds)]
                  : []),
                ...(teacherCourseIds.length
                  ? [inArray(videoRecordings.courseId, teacherCourseIds)]
                  : []),
                eq(sessions.leadTeacherId, auth.sub),
              )
            : eq(sessions.leadTeacherId, auth.sub);
        const expiry = or(
          isNull(videoRecordings.expiresAt),
          gt(videoRecordings.expiresAt, new Date()),
        );
        conditions.push(eq(videoRecordings.publishedSchool, true));
        conditions.push(eq(videoRecordings.status, 'ready'));
        if (expiry) conditions.push(expiry);
        if (access) conditions.push(access);
        const rows = await tx
          .select({ recording: videoRecordings })
          .from(videoRecordings)
          .innerJoin(sessions, eq(sessions.id, videoRecordings.sessionId))
          .where(and(...conditions))
          .orderBy(desc(videoRecordings.createdAt));
        return VideoRecordingListSchema.parse({
          recordings: rows.map((row) => recordingDto(row.recording)),
        });
      },
    );
  });

  app.post('/api/v1/videos/:id/playback-session', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = VideoParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
    const playback = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select()
          .from(videoRecordings)
          .where(eq(videoRecordings.id, params.data.id));
        const recording = rows[0];
        if (!recording || !(await canViewRecording(tx, auth, recording))) {
          throw new AppError('NOT_FOUND', '找不到錄影', 404);
        }
        if (
          recording.status !== 'ready' ||
          !recording.publishedSchool ||
          (recording.expiresAt && recording.expiresAt <= new Date())
        ) {
          throw new AppError('NOT_FOUND', '找不到錄影', 404);
        }
        const exp = Date.now() + 2 * 60 * 60 * 1000;
        const token = createPlaybackToken(
          {
            videoId: recording.id,
            orgId: recording.orgId,
            userId: auth.sub,
            exp,
          },
          deps.jwtSecret,
        );
        const captions = await tx
          .select()
          .from(videoCaptions)
          .where(
            and(
              eq(videoCaptions.recordingId, recording.id),
              eq(videoCaptions.status, 'ready'),
              isNull(videoCaptions.error),
            ),
          );
        const playlist = recording.playlistKey?.split('/').pop() ?? 'index.m3u8';
        return PlaybackSessionSchema.parse({
          url: `/api/v1/videos/${recording.id}/hls/${playlist}?token=${encodeURIComponent(token)}`,
          captions: captions.map((caption) => ({
            language: caption.language,
            status: caption.status,
            url: caption.vttKey
              ? `/api/v1/videos/${recording.id}/captions/${encodeURIComponent(caption.language)}.vtt?token=${encodeURIComponent(token)}`
              : null,
          })),
          expiresAt: new Date(exp).toISOString(),
        });
      },
    );
    return playback;
  });

  app.post(
    '/api/v1/videos/:id/progress',
    { schema: { body: VideoProgressSchema } },
    async (request) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = VideoParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
      const body = request.body as z.infer<typeof VideoProgressSchema>;
      return withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .select()
            .from(videoMakeupAssignments)
            .where(
              and(
                eq(videoMakeupAssignments.recordingId, params.data.id),
                eq(videoMakeupAssignments.studentId, auth.sub),
              ),
            );
          const assignment = rows[0];
          if (!assignment) throw new AppError('NOT_FOUND', '找不到補課指派', 404);
          const recordingRows = await tx
            .select({
              status: videoRecordings.status,
              publishedSchool: videoRecordings.publishedSchool,
              durationSeconds: videoRecordings.durationSeconds,
            })
            .from(videoRecordings)
            .where(eq(videoRecordings.id, assignment.recordingId));
          const recordingState = recordingRows[0];
          if (!recordingState || recordingState.status !== 'ready' || !recordingState.publishedSchool) {
            throw new AppError('NOT_FOUND', '找不到可播放的錄影', 404);
          }
          const now = new Date();
          const duration = Math.max(0, recordingState.durationSeconds);
          const accumulated = accumulateWatchProgress({
            durationSeconds: duration,
            watchedSeconds: assignment.watchedSeconds,
            lastPositionSeconds: assignment.lastPositionSeconds,
            positionSeconds: body.watchedSeconds,
            elapsedSeconds: Math.max(
              0,
              (now.getTime() - assignment.updatedAt.getTime()) / 1000,
            ),
          });
          const watched = accumulated.watchedSeconds;
          const required = Math.min(assignment.requiredSeconds, duration);
          const completed = required > 0 && watched >= required;
          const updated = await tx
            .update(videoMakeupAssignments)
            .set({
              watchedSeconds: watched,
              lastPositionSeconds: accumulated.lastPositionSeconds,
              status: completed ? 'completed' : watched > 0 ? 'watched' : 'assigned',
              completedAt: completed ? assignment.completedAt ?? now : null,
              updatedAt: now,
            })
            .where(eq(videoMakeupAssignments.id, assignment.id))
            .returning();
          const titleRows = await tx
            .select({ title: videoRecordings.title })
            .from(videoRecordings)
            .where(eq(videoRecordings.id, assignment.recordingId));
          return makeupDto(updated[0]!, titleRows[0]?.title ?? '課堂錄影');
        },
      );
    },
  );

  app.get('/api/v1/me/makeup', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    return withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select({
            assignment: videoMakeupAssignments,
            title: videoRecordings.title,
          })
          .from(videoMakeupAssignments)
          .innerJoin(videoRecordings, eq(videoRecordings.id, videoMakeupAssignments.recordingId))
          .where(
            and(
              eq(videoMakeupAssignments.studentId, auth.sub),
              eq(videoRecordings.publishedSchool, true),
              eq(videoRecordings.status, 'ready'),
            ),
          )
          .orderBy(desc(videoMakeupAssignments.createdAt));
        return MakeupListSchema.parse({
          assignments: rows.map((row) => makeupDto(row.assignment, row.title)),
        });
      },
    );
  });

  app.post(
    '/api/v1/videos/:id/makeup-assignments',
    { schema: { body: AssignMakeupSchema } },
    async (request) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = VideoParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
      const body = request.body as z.infer<typeof AssignMakeupSchema>;
      return withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const recording = await loadManagedRecording(tx, auth, params.data.id);
          if (recording.status !== 'ready') {
            throw new AppError('CONFLICT', '錄影尚未就緒', 409);
          }
          const required = requiredMakeupSeconds(recording.durationSeconds);
          await tx
            .insert(videoMakeupAssignments)
            .values(
              body.userIds.map((studentId) => ({
                orgId: auth.orgId,
                recordingId: recording.id,
                studentId,
                assignedBy: auth.sub,
                requiredSeconds: required,
              })),
            )
            .onConflictDoNothing();
          const rows = await tx
            .select()
            .from(videoMakeupAssignments)
            .where(
              and(
                eq(videoMakeupAssignments.recordingId, recording.id),
                inArray(videoMakeupAssignments.studentId, body.userIds),
              ),
            );
          await writeAudit(tx, auth, 'video.makeup.assigned', recording.id, {
            userIds: body.userIds,
          });
          return {
            assignments: rows.map((row) => makeupDto(row, recording.title)),
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/sessions/:id/video-consents',
    { schema: { body: VideoConsentSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
      const body = request.body as z.infer<typeof VideoConsentSchema>;
      return withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .insert(videoConsents)
            .values({
              orgId: auth.orgId,
              sessionId: params.data.id,
              userId: auth.sub,
              purpose: body.purpose,
              granted: body.granted,
              noticeVersion: body.noticeVersion,
              capturedBy: auth.sub,
            })
            .returning();
          return reply.status(201).send({ consent: rows[0] });
        },
      );
    },
  );

  app.get('/api/v1/sessions/:id/video-consents', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
    return withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session || !(await canManageSession(tx, auth, session))) {
          throw new AppError('NOT_FOUND', '找不到課堂', 404);
        }
        const rows = await tx
          .select({
            id: videoConsents.id,
            userId: videoConsents.userId,
            displayName: users.displayName,
            purpose: videoConsents.purpose,
            granted: videoConsents.granted,
            noticeVersion: videoConsents.noticeVersion,
            createdAt: videoConsents.createdAt,
          })
          .from(videoConsents)
          .innerJoin(users, eq(users.id, videoConsents.userId))
          .where(eq(videoConsents.sessionId, params.data.id))
          .orderBy(desc(videoConsents.createdAt));
        const latest = new Map<string, (typeof rows)[number]>();
        for (const row of rows) {
          const key = `${row.userId}:${row.purpose}`;
          if (!latest.has(key)) latest.set(key, row);
        }
        return {
          consents: [...latest.values()].map((row) => ({
            ...row,
            createdAt: row.createdAt.toISOString(),
          })),
        };
      },
    );
  });

  app.post('/api/v1/videos/:id/withdraw', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = VideoParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
    const loaded = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const row = await loadManagedRecording(tx, auth, params.data.id);
        if (row.status === 'deleted') return row;
        const updated = await tx
          .update(videoRecordings)
          .set({
            status: 'withdrawn',
            publishedSchool: false,
            withdrawnAt: row.withdrawnAt ?? new Date(),
            updatedAt: new Date(),
          })
          .where(eq(videoRecordings.id, row.id))
          .returning();
        await writeAudit(tx, auth, 'video.recording.withdrawn', row.id, {});
        return updated[0]!;
      },
    );
    // 快取 key 為 `${hls_prefix}${relative}`（recordings/<org>/<id>/hls/…）；
    // 字幕物件在 recordings/<org>/<id>/captions/…，目前不經此快取。
    // 以錄影層前綴一次清除；每個 API replica 只清自己的記憶體快取，跨副本仍需 TTL／重啟。
    hlsCache.deleteByPrefix(`recordings/${auth.orgId}/${loaded.id}/`);
    if (loaded.egressId && deps.egress) {
      await deps.egress.stop(loaded.egressId).catch(() => undefined);
    }
    if (!deps.videoStore) return receiptFor(deps.db, auth, loaded.id);
    await enqueueDeletionAssets(deps, auth, loaded);
    return receiptFor(deps.db, auth, loaded.id);
  });

  app.get('/api/v1/videos/:id/delete-receipt', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = VideoParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
    return receiptFor(deps.db, auth, params.data.id);
  });

  app.post('/api/v1/videos/:id/delete-retry', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = VideoParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '錄影 ID 格式錯誤', 400);
    const loaded = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => loadManagedRecording(tx, auth, params.data.id),
    );
    if (loaded.status === 'deleted') return receiptFor(deps.db, auth, loaded.id);
    if (loaded.status !== 'withdrawn') {
      throw new AppError('CONFLICT', '只有已撤回錄影可重試刪除', 409);
    }
    if (deps.videoStore) await enqueueDeletionAssets(deps, auth, loaded);
    await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      await tx
        .update(videoDeletionAssets)
        .set({
          status: 'pending',
          attempts: 0,
          lastError: null,
          nextAttemptAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(videoDeletionAssets.recordingId, loaded.id),
            ne(videoDeletionAssets.status, 'deleted'),
          ),
        );
      await writeAudit(tx, auth, 'video.recording.delete_retried', loaded.id, {});
    });
    return receiptFor(deps.db, auth, loaded.id);
  });

  app.get('/api/v1/videos/:id/hls/*', async (request, reply) => {
    const params = VideoParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('NOT_FOUND', '找不到影片', 404);
    const query = request.query as { token?: string };
    const claims = query.token ? verifyPlaybackToken(query.token, deps.jwtSecret) : null;
    if (!claims || claims.videoId !== params.data.id) {
      throw new AppError('UNAUTHORIZED', '播放連結無效或已過期', 401);
    }
    const relative = (request.params as { '*'?: string })['*'] ?? '';
    if (!relative || relative.includes('..') || relative.startsWith('/')) {
      throw new AppError('NOT_FOUND', '找不到影片', 404);
    }
    const store = deps.videoStore;
    if (!store) throw new AppError('NOT_FOUND', '找不到影片', 404);
    const key = await withTenantContext(
      deps.db,
      { orgId: claims.orgId, userId: claims.userId },
      async (tx) => {
        const rows = await tx
          .select()
          .from(videoRecordings)
          .where(eq(videoRecordings.id, params.data.id));
        const recording = rows[0];
        if (
          !recording ||
          recording.orgId !== claims.orgId ||
          recording.status !== 'ready' ||
          !recording.publishedSchool ||
          (recording.expiresAt && recording.expiresAt <= new Date()) ||
          !recording.hlsPrefix
        ) {
          throw new AppError('NOT_FOUND', '找不到影片', 404);
        }
        return `${recording.hlsPrefix}${relative}`;
      },
    );
    const object = await hlsCache.get(key, () => store.getObject(key));
    if (!object) throw new AppError('NOT_FOUND', '找不到影片', 404);
    if (relative.endsWith('.m3u8')) {
      const text = rewritePlaylist(Buffer.from(object.body).toString('utf8'), query.token!);
      return reply
        .type('application/vnd.apple.mpegurl')
        .header('cache-control', 'private, no-store')
        .header('referrer-policy', 'no-referrer')
        .header('content-disposition', contentDispositionInline())
        .send(text);
    }
    return reply
      .type(object.contentType ?? contentTypeFor(relative))
      .header('cache-control', 'private, max-age=60')
      .header('referrer-policy', 'no-referrer')
      .header('content-disposition', contentDispositionInline())
      .send(Buffer.from(object.body));
  });

  app.get('/api/v1/videos/:id/captions/:language/source', async (request) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = CaptionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '字幕參數格式錯誤', 400);
    const language = captionLanguage(params.data.language);
    return withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const recording = await loadManagedRecording(tx, auth, params.data.id);
        const rows = await tx
          .select()
          .from(videoCaptions)
          .where(
            and(
              eq(videoCaptions.recordingId, recording.id),
              eq(videoCaptions.language, language),
            ),
          );
        const caption = rows[0];
        if (!caption?.vttKey || !deps.videoStore) {
          return CaptionSourceSchema.parse({
            language,
            status: caption?.status ?? 'pending',
            vtt: null,
            error: caption?.error ?? null,
          });
        }
        const object = await deps.videoStore.getObject(caption.vttKey);
        if (!object) {
          throw new AppError('NOT_FOUND', '找不到字幕檔', 404);
        }
        return CaptionSourceSchema.parse({
          language,
          status: caption.status,
          vtt: Buffer.from(object.body).toString('utf8'),
          error: caption.error,
        });
      },
    );
  });

  app.patch(
    '/api/v1/videos/:id/captions/:language',
    { schema: { body: UpdateCaptionSchema } },
    async (request) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = CaptionParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '字幕參數格式錯誤', 400);
      const language = captionLanguage(params.data.language);
      const body = request.body as z.infer<typeof UpdateCaptionSchema>;
      if (!deps.videoStore) {
        throw new AppError('INTERNAL_ERROR', '字幕儲存未設定', 503);
      }
      const key = captionObjectKey(auth.orgId, params.data.id, language);
      return withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const recording = await loadManagedRecording(tx, auth, params.data.id);
          if (recording.status !== 'ready') {
            throw new AppError('CONFLICT', '錄影尚未就緒', 409);
          }
          await deps.videoStore!.putObject({
            key,
            body: Buffer.from(body.vtt, 'utf8'),
            contentType: 'text/vtt; charset=utf-8',
          });
          await tx
            .insert(videoCaptions)
            .values({
              orgId: auth.orgId,
              recordingId: recording.id,
              language,
              status: 'ready',
              vttKey: key,
            })
            .onConflictDoUpdate({
              target: [videoCaptions.recordingId, videoCaptions.language],
              set: { status: 'ready', vttKey: key, error: null, updatedAt: new Date() },
            });
          await tx
            .update(videoRecordings)
            .set({ captionsStatus: 'ready', updatedAt: new Date() })
            .where(eq(videoRecordings.id, recording.id));
          await writeAudit(tx, auth, 'video.captions.updated', recording.id, { language });
          return { caption: { language, status: 'ready', url: null } };
        },
      );
    },
  );

  app.get('/api/v1/videos/:id/captions/:language', async (request, reply) => {
    const params = CaptionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('NOT_FOUND', '找不到字幕', 404);
    const query = request.query as { token?: string };
    const claims = query.token ? verifyPlaybackToken(query.token, deps.jwtSecret) : null;
    if (!claims || claims.videoId !== params.data.id) {
      throw new AppError('UNAUTHORIZED', '播放連結無效或已過期', 401);
    }
    return withTenantContext(
      deps.db,
      { orgId: claims.orgId, userId: claims.userId },
      async (tx) => {
        const recordingRows = await tx
          .select()
          .from(videoRecordings)
          .where(eq(videoRecordings.id, params.data.id));
        const recording = recordingRows[0];
        if (
          !recording ||
          recording.status !== 'ready' ||
          !recording.publishedSchool ||
          !recording.hlsPrefix
        ) {
          throw new AppError('NOT_FOUND', '找不到字幕', 404);
        }
        const rows = await tx
          .select()
          .from(videoCaptions)
          .where(
            and(
              eq(videoCaptions.recordingId, params.data.id),
              eq(videoCaptions.language, params.data.language.replace(/\.vtt$/i, '')),
              eq(videoCaptions.status, 'ready'),
            ),
          );
        const caption = rows[0];
        if (!caption?.vttKey || !deps.videoStore) {
          throw new AppError('NOT_FOUND', '找不到字幕', 404);
        }
        const object = await deps.videoStore.getObject(caption.vttKey);
        if (!object) throw new AppError('NOT_FOUND', '找不到字幕', 404);
        return reply
          .type('text/vtt; charset=utf-8')
          .header('cache-control', 'private, max-age=60')
          .send(Buffer.from(object.body));
      },
    );
  });

  app.post('/api/v1/videos/egress/webhook', { config: { rawBody: true } }, async (request, reply) => {
    const config = deps.egressWebhook;
    if (!config?.apiKey || !config.apiSecret) {
      return reply.status(503).send({ ok: false });
    }
    const raw = Buffer.isBuffer(request.body)
      ? request.body
      : ((request as { rawBody?: Buffer }).rawBody ??
        Buffer.from(JSON.stringify(request.body ?? {})));
    const payload = await verifyLiveKitWebhook(
      raw,
      request.headers.authorization,
      config.apiKey,
      config.apiSecret,
    );
    if (!payload) return reply.status(401).send({ ok: false });
    const event = payload as {
      event?: string;
      egressInfo?: { egressId?: string; status?: string; error?: string };
    };
    const egressId = event.egressInfo?.egressId;
    if (!egressId) return reply.send({ ok: true });
    const found = await deps.db.execute(
      sql`SELECT id, org_id FROM find_video_recording_by_egress(${egressId})`,
    );
    const record = (found.rows as Array<{ id: string; org_id: string }>)[0];
    if (!record) return reply.send({ ok: true });
    await withTenantContext(
      deps.db,
      { orgId: record.org_id, userId: null },
      async (tx) => {
        if (event.event === 'egress_ended') {
          const status = event.egressInfo?.status;
          const failed = status !== undefined && status !== 'EGRESS_COMPLETE';
          await tx
            .update(videoRecordings)
            .set({
              status: failed ? 'failed' : 'processing',
              error: failed
                ? event.egressInfo?.error ?? `Egress 結束狀態：${status ?? 'unknown'}`
                : null,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(videoRecordings.id, record.id),
                inArray(videoRecordings.status, ['requested', 'recording', 'processing']),
              ),
            );
        }
      },
    );
    return reply.send({ ok: true });
  });
}

function withPlaybackToken(uri: string, token: string): string {
  if (/^https?:\/\//i.test(uri)) return uri;
  const separator = uri.includes('?') ? '&' : '?';
  return `${uri}${separator}token=${encodeURIComponent(token)}`;
}

export function rewritePlaylist(text: string, token: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        if (!/^#EXT-X-(?:MAP|KEY):/i.test(trimmed)) return line;
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${withPlaybackToken(uri, token)}"`);
      }
      return withPlaybackToken(trimmed, token);
    })
    .join('\n');
}

function contentTypeFor(path: string): string {
  if (path.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (path.endsWith('.ts')) return 'video/mp2t';
  if (path.endsWith('.m4s')) return 'video/mp4';
  if (path.endsWith('.vtt')) return 'text/vtt; charset=utf-8';
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg';
  if (path.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

async function receiptFor(db: Database, auth: AuthClaims, recordingId: string) {
  return withTenantContext(db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
    const rows = await tx
      .select()
      .from(videoRecordings)
      .where(eq(videoRecordings.id, recordingId));
    const recording = rows[0];
    if (!recording || recording.orgId !== auth.orgId) {
      throw new AppError('NOT_FOUND', '找不到錄影', 404);
    }
    const assets = await tx
      .select()
      .from(videoDeletionAssets)
      .where(eq(videoDeletionAssets.recordingId, recordingId));
    return DeletionReceiptSchema.parse({
      recordingId,
      status: recording.status,
      withdrawnAt: recording.withdrawnAt?.toISOString() ?? null,
      deletedAt: recording.deletedAt?.toISOString() ?? null,
      deletionDueAt: recording.withdrawnAt
        ? new Date(recording.withdrawnAt.getTime() + 24 * 60 * 60 * 1000).toISOString()
        : null,
      assets: assets.map((asset) => ({
        objectKey: asset.objectKey,
        kind: asset.kind,
        status: asset.status,
        attempts: asset.attempts,
        lastError: asset.lastError,
        deletedAt: asset.deletedAt?.toISOString() ?? null,
      })),
    });
  });
}

async function enqueueDeletionAssets(
  deps: { db: Database; jwtSecret: string; videoStore?: VideoStore },
  auth: AuthClaims,
  recording: RecordingRow,
): Promise<void> {
  const store = deps.videoStore!;
  const prefixes = [recording.hlsPrefix].filter((value): value is string => Boolean(value));
  const keys = new Map<string, 'source' | 'hls' | 'caption' | 'thumbnail' | 'transcript'>();
  for (const prefix of prefixes) {
    for (const item of await store.listKeys(prefix)) keys.set(item.key, 'hls');
  }
  if (recording.thumbnailKey) keys.set(recording.thumbnailKey, 'thumbnail');
  if (recording.transcriptKey) keys.set(recording.transcriptKey, 'transcript');
  const captions = await withTenantContext(
    deps.db,
    { orgId: auth.orgId, userId: auth.sub },
    (tx) =>
      tx
        .select()
        .from(videoCaptions)
        .where(eq(videoCaptions.recordingId, recording.id)),
  );
  for (const caption of captions) {
    if (caption.vttKey) keys.set(caption.vttKey, 'caption');
    if (caption.transcriptKey) keys.set(caption.transcriptKey, 'transcript');
  }

  await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
    const now = new Date();
    for (const [key, kind] of keys) {
      await tx
        .insert(videoDeletionAssets)
        .values({
          orgId: auth.orgId,
          recordingId: recording.id,
          objectKey: key,
          kind,
          nextAttemptAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }
    const dueAt = recording.withdrawnAt
      ? new Date(recording.withdrawnAt.getTime() + 24 * 60 * 60 * 1000).toISOString()
      : null;
    await tx
      .update(videoRecordings)
      .set({
        deleteReceiptJson: {
          recordingId: recording.id,
          assets: [...keys].map(([objectKey, kind]) => ({
            objectKey,
            kind,
            status: 'pending',
            deletedAt: null,
          })),
          deletionDueAt: dueAt,
          completedAt: null,
          queuedAt: now.toISOString(),
        },
        updatedAt: now,
      })
      .where(eq(videoRecordings.id, recording.id));
  });
}
