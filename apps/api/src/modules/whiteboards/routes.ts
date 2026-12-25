import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ReplaceSessionGroupsSchema,
  WhiteboardExportsResponseSchema,
  createApiError,
  type ReplaceSessionGroupsInput,
  type SessionGroup,
} from '@comclass/contracts';
import {
  courseEnrollments,
  listSessionClassWhiteboards,
  listWhiteboardDocuments,
  mediaAssets,
  sessionGroups,
  sessionParticipants,
  sessions,
  withTenantContext,
} from '@comclass/db';
import type { Database, TenantTransaction } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireSessionAuth } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { canManageSession } from '../sessions/routes.js';
import type { MediaService } from '../media/service.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });

export function registerWhiteboardRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string; media?: MediaService },
) {
  app.get('/api/v1/sessions/:id/whiteboards', async (request, reply) => {
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
      allowObserver: true,
    });

    if (!auth.sessionId) {
      const access = await resolveUserSessionAccess(deps.db, auth, params.data.id);
      const result = await listSessionClassWhiteboards(deps.db, {
        orgId: auth.orgId,
        sessionId: params.data.id,
        canManage: access.canManage,
      });
      return reply.send({
        sessionId: params.data.id,
        documents: result.documents,
        myGroupId: null,
        groups: result.groups,
      });
    }

    if (!auth.participantId || !auth.nodeRole) {
      throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
    }

    const result = await listWhiteboardDocuments(deps.db, {
      orgId: auth.orgId,
      sessionId: params.data.id,
      participantId: auth.participantId,
      nodeRole: auth.nodeRole,
    });
    return reply.send({
      sessionId: params.data.id,
      documents: result.documents,
      myGroupId: result.myGroupId,
      groups: result.groups,
    });
  });

  app.get('/api/v1/sessions/:id/groups', async (request, reply) => {
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
    });
    if (!auth.sessionId) {
      const access = await resolveUserSessionAccess(deps.db, auth, params.data.id);
      if (!access.canManage) {
        throw new AppError('FORBIDDEN', '僅教師可檢視分組名單', 403);
      }
    }
    const groups = await listGroups(deps.db, auth.orgId, params.data.id);
    return reply.send({ groups });
  });

  app.get('/api/v1/sessions/:id/whiteboard-exports', async (request, reply) => {
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
    });
    if (!auth.sessionId) {
      await resolveUserSessionAccess(deps.db, auth, params.data.id);
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      (tx) =>
        tx
          .select()
          .from(mediaAssets)
          .where(
            and(
              eq(mediaAssets.sessionId, params.data.id),
              eq(mediaAssets.purpose, 'whiteboard_export'),
              eq(mediaAssets.status, 'ready'),
            ),
          )
          .orderBy(desc(mediaAssets.createdAt))
          .limit(50),
    );
    const exports = await Promise.all(
      rows
        .filter((row) => row.mimeType === 'image/png' || row.mimeType === 'application/pdf')
        .map(async (row) => ({
          id: row.id,
          sessionId: row.sessionId ?? params.data.id,
          title: row.caption ?? (row.mimeType === 'application/pdf' ? '白板電子紀錄 PDF' : '白板快照 PNG'),
          mimeType: row.mimeType as 'image/png' | 'application/pdf',
          sizeBytes: row.sizeBytes,
          downloadUrl:
            row.s3Key && deps.media ? await deps.media.createDownload(row.s3Key) : null,
          createdAt: row.createdAt.toISOString(),
        })),
    );
    return reply.send(
      WhiteboardExportsResponseSchema.parse({ sessionId: params.data.id, exports }),
    );
  });

  app.put(
    '/api/v1/sessions/:id/groups',
    { schema: { body: ReplaceSessionGroupsSchema } },
    async (request, reply) => {
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
      }
      const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id);
      if (auth.role !== 'teacher' && auth.role !== 'org_admin' && auth.role !== 'super_admin') {
        throw new AppError('FORBIDDEN', '僅教師可設定分組', 403);
      }
      const input = request.body as ReplaceSessionGroupsInput;
      const groups = await replaceGroups(
        deps.db,
        auth.orgId,
        auth.sub,
        params.data.id,
        input,
      );
      return reply.send({ groups });
    },
  );
}

async function resolveUserSessionAccess(
  db: Database,
  auth: AuthClaims,
  sessionId: string,
): Promise<{ canManage: boolean }> {
  return withTenantContext(db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
    const session = (
      await tx.select().from(sessions).where(eq(sessions.id, sessionId))
    )[0];
    if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    if (await canManageSession(tx, auth, session)) return { canManage: true };
    if (auth.role === 'student' && session.courseId) {
      const enrolled = await isEnrolledStudent(tx, session.courseId, auth.sub);
      if (enrolled) return { canManage: false };
    }
    throw new AppError('FORBIDDEN', '無權檢視此課堂白板', 403);
  });
}

async function isEnrolledStudent(
  tx: TenantTransaction,
  courseId: string,
  userId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courseEnrollments.userId, userId),
        eq(courseEnrollments.courseRole, 'student'),
      ),
    );
  return Boolean(rows[0]);
}

async function listGroups(
  db: Database,
  orgId: string,
  sessionId: string,
): Promise<SessionGroup[]> {
  return withTenantContext(db, { orgId, userId: null }, async (tx) => {
    const groups = await tx
      .select()
      .from(sessionGroups)
      .where(eq(sessionGroups.sessionId, sessionId));
    const participants = await tx
      .select({ id: sessionParticipants.id, groupId: sessionParticipants.groupId })
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, sessionId));
    return groups.map((group) => ({
      id: group.id,
      name: group.name,
      orderIndex: group.orderIndex,
      participantIds: participants
        .filter((participant) => participant.groupId === group.id)
        .map((participant) => participant.id),
    }));
  });
}

async function replaceGroups(
  db: Database,
  orgId: string,
  userId: string,
  sessionId: string,
  input: ReplaceSessionGroupsInput,
): Promise<SessionGroup[]> {
  return withTenantContext(db, { orgId, userId }, async (tx) => {
    const sessionRows = await tx
      .select({ leadTeacherId: sessions.leadTeacherId })
      .from(sessions)
      .where(eq(sessions.id, sessionId));
    if (!sessionRows[0]) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    if (sessionRows[0].leadTeacherId !== userId) {
      throw new AppError('FORBIDDEN', '僅主控教師可設定分組', 403);
    }

    const participantRows = await tx
      .select({
        id: sessionParticipants.id,
        nodeRole: sessionParticipants.nodeRole,
      })
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, sessionId));
    const participantIds = new Set(
      participantRows
        .filter((participant) => participant.nodeRole === 'student' || participant.nodeRole === 'field')
        .map((participant) => participant.id),
    );
    const requestedIds = input.groups.flatMap((group) => group.participantIds);
    if (requestedIds.some((participantId) => !participantIds.has(participantId))) {
      throw new AppError('VALIDATION_ERROR', '分組包含不屬於本課堂的學生', 400);
    }
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new AppError('VALIDATION_ERROR', '同一學生不能重複分配到多個組別', 400);
    }

    const existing = await tx
      .select()
      .from(sessionGroups)
      .where(eq(sessionGroups.sessionId, sessionId));
    const existingByName = new Map(existing.map((group) => [group.name, group]));
    const created: SessionGroup[] = [];

    for (const [index, groupInput] of input.groups.entries()) {
      const current = existingByName.get(groupInput.name);
      const groupId = current?.id ?? randomUUID();
      if (current) {
        await tx
          .update(sessionGroups)
          .set({ orderIndex: index })
          .where(eq(sessionGroups.id, groupId));
      } else {
        await tx.insert(sessionGroups).values({
          id: groupId,
          sessionId,
          orgId,
          name: groupInput.name,
          orderIndex: index,
        });
      }
      created.push({
        id: groupId,
        name: groupInput.name,
        orderIndex: index,
        participantIds: groupInput.participantIds,
      });
    }

    await tx
      .update(sessionParticipants)
      .set({ groupId: null })
      .where(eq(sessionParticipants.sessionId, sessionId));

    for (const group of created) {
      if (group.participantIds.length === 0) continue;
      await tx
        .update(sessionParticipants)
        .set({ groupId: group.id })
        .where(
          and(
            eq(sessionParticipants.sessionId, sessionId),
            inArray(sessionParticipants.id, group.participantIds),
          ),
        );
    }

    const keepNames = new Set(input.groups.map((group) => group.name));
    const removeIds = existing
      .filter((group) => !keepNames.has(group.name))
      .map((group) => group.id);
    if (removeIds.length > 0) {
      await tx.delete(sessionGroups).where(inArray(sessionGroups.id, removeIds));
    }

    return created;
  });
}
