import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ReplaceSessionGroupsSchema,
  createApiError,
  type ReplaceSessionGroupsInput,
  type SessionGroup,
} from '@comclass/contracts';
import {
  listWhiteboardDocuments,
  sessionGroups,
  sessionParticipants,
  sessions,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireSessionScope } from '../auth/guard.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });

export function registerWhiteboardRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.get('/api/v1/sessions/:id/whiteboards', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    if (auth.sessionId !== params.data.id || !auth.participantId || !auth.nodeRole) {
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
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    requireSessionScope(auth, params.data.id);
    const groups = await listGroups(deps.db, auth.orgId, params.data.id);
    return reply.send({ groups });
  });

  app.put(
    '/api/v1/sessions/:id/groups',
    { schema: { body: ReplaceSessionGroupsSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
      }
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
