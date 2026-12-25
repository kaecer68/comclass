import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AiTutorRequestSchema,
  AiTutorResponseSchema,
  AiTutorSettingsSchema,
  UpdateAiTutorSettingsSchema,
  createApiError,
} from '@comclass/contracts';
import { sessionParticipants, sessions, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import type { AuthClaims } from '../auth/jwt.js';
import { requireAuth } from '../auth/guard.js';
import { AppError } from '../../errors.js';
import { canManageSession } from '../sessions/routes.js';
import { tutorChat, takeTutorSlot } from './tutor.js';
import type { LlmClient } from './llm.js';
import type { AiTutorHintClient } from './platform-client.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });

type SessionRow = typeof sessions.$inferSelect;

/** 課堂存取授權：學生須為該課堂 participant（userId 相符、student 角色）；
 *  教師／管理員須通過 canManageSession。回傳課堂列。 */
async function authorizeSessionAccess(
  db: Database,
  auth: AuthClaims,
  sessionId: string,
): Promise<SessionRow> {
  return withTenantContext(db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
    const rows = await tx.select().from(sessions).where(eq(sessions.id, sessionId));
    const session = rows[0];
    if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    if (auth.role === 'student') {
      const participants = await tx
        .select()
        .from(sessionParticipants)
        .where(
          and(
            eq(sessionParticipants.sessionId, sessionId),
            eq(sessionParticipants.userId, auth.sub),
          ),
        );
      if (!participants.some((row) => row.nodeRole === 'student')) {
        throw new AppError('FORBIDDEN', '您不是這個課堂的學生', 403);
      }
      return session;
    }
    if (auth.role === 'teacher' || auth.role === 'org_admin' || auth.role === 'super_admin') {
      if (!(await canManageSession(tx, auth, session))) {
        throw new AppError('FORBIDDEN', '您無權管理這個課堂', 403);
      }
      return session;
    }
    throw new AppError('FORBIDDEN', '此身分無法使用 AI 助教', 403);
  });
}

function toSettings(session: SessionRow) {
  return { enabled: session.aiTutorEnabled, maxHintLevel: session.aiTutorMaxHint };
}

/** M6-B：蘇格拉底 AI 助教——課堂設定與對話端點。 */
export function registerTutorRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string; llm: LlmClient | null; aiPlatform?: AiTutorHintClient | null },
) {
  app.get<{ Params: z.infer<typeof SessionParamsSchema> }>(
    '/api/v1/sessions/:id/ai-settings',
    { schema: { params: SessionParamsSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const session = await authorizeSessionAccess(deps.db, auth, request.params.id);
      return reply.send(AiTutorSettingsSchema.parse(toSettings(session)));
    },
  );

  app.patch<{ Params: z.infer<typeof SessionParamsSchema> }>(
    '/api/v1/sessions/:id/ai-settings',
    { schema: { params: SessionParamsSchema, body: UpdateAiTutorSettingsSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const body = request.body as z.infer<typeof UpdateAiTutorSettingsSchema>;
      const updated = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx.select().from(sessions).where(eq(sessions.id, request.params.id));
          const session = rows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          if (!(await canManageSession(tx, auth, session))) {
            throw new AppError('FORBIDDEN', '僅授課教師可調整 AI 助教設定', 403);
          }
          const returning = await tx
            .update(sessions)
            .set({
              ...(body.enabled !== undefined ? { aiTutorEnabled: body.enabled } : {}),
              ...(body.maxHintLevel !== undefined ? { aiTutorMaxHint: body.maxHintLevel } : {}),
            })
            .where(eq(sessions.id, session.id))
            .returning();
          return returning[0]!;
        },
      );
      return reply.send(AiTutorSettingsSchema.parse(toSettings(updated)));
    },
  );

  app.post(
    '/api/v1/ai/tutor',
    { schema: { body: AiTutorRequestSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const body = request.body as z.infer<typeof AiTutorRequestSchema>;
      if (!body.sessionId) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '本版本僅支援以 sessionId 呼叫 AI 助教', request.id));
      }
      if (!takeTutorSlot(auth.sub)) {
        return reply
          .status(429)
          .send(createApiError('RATE_LIMITED', 'AI 助教呼叫過於頻繁，請稍後再試', request.id));
      }
      await authorizeSessionAccess(deps.db, auth, body.sessionId);
      const response = await tutorChat(
        { db: deps.db, llm: deps.llm, aiPlatform: deps.aiPlatform ?? null },
        {
          orgId: auth.orgId,
          userId: auth.sub,
          sessionId: body.sessionId,
          message: body.message,
          hintLevel: body.hintLevel,
        },
      );
      return reply.send(AiTutorResponseSchema.parse(response));
    },
  );
}
