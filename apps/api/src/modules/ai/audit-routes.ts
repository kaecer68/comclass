import type { FastifyInstance } from 'fastify';
import { AiAuditQuerySchema, AiAuditResponseSchema } from '@comclass/contracts';
import type { Database } from '@comclass/db';
import { requireAuth, requireSuperAdmin } from '../auth/guard.js';
import { listAuditEvents, serializeAuditEvent } from './audit.js';

/** 平台治理的 AI 稽核檢視：僅 super_admin，且只見自己機構的事件。 */
export function registerAiAuditRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.get(
    '/api/v1/admin/ai/audit',
    { schema: { querystring: AiAuditQuerySchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireSuperAdmin(auth);
      const { limit } = request.query as { limit: number };
      const result = await listAuditEvents(deps.db, {
        orgId: auth.orgId,
        userId: auth.sub,
        limit,
      });
      return reply.send(
        AiAuditResponseSchema.parse({
          windowDays: result.windowDays,
          summary: result.summary,
          events: result.events.map(serializeAuditEvent),
        }),
      );
    },
  );
}
