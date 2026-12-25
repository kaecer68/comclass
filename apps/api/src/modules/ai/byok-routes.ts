import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AiByokCreateSchema,
  AiByokListSchema,
  AiByokMetadataSchema,
} from '@comclass/contracts';
import type { Database } from '@comclass/db';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import { createKey, listKeys, revokeKey } from './byok.js';

const ByokParamsSchema = z.object({ id: z.string().uuid() });

function toMetadata(key: {
  id: string;
  label: string;
  fingerprint: string;
  status: 'active' | 'revoked';
  createdAt: Date;
}) {
  return {
    id: key.id,
    label: key.label,
    fingerprint: key.fingerprint,
    status: key.status,
    createdAt: key.createdAt.toISOString(),
  };
}

/** BYOK：僅 teacher/org_admin（super_admin 亦屬教師側身分可建立），一律只操作本人金鑰。 */
export function registerByokRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.put(
    '/api/v1/ai/byok',
    { schema: { body: AiByokCreateSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const body = request.body as z.infer<typeof AiByokCreateSchema>;
      const created = await createKey(deps.db, {
        orgId: auth.orgId,
        userId: auth.sub,
        label: body.label,
        apiKey: body.apiKey,
      });
      const payload = AiByokMetadataSchema.parse(toMetadata(created));
      return reply.status(201).send(payload);
    },
  );

  app.get('/api/v1/ai/byok', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const keys = await listKeys(deps.db, { orgId: auth.orgId, userId: auth.sub });
    return reply.send(AiByokListSchema.parse({ keys: keys.map(toMetadata) }));
  });

  app.delete<{ Params: z.infer<typeof ByokParamsSchema> }>(
    '/api/v1/ai/byok/:id',
    { schema: { params: ByokParamsSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const { id } = request.params;
      const revoked = await revokeKey(deps.db, {
        orgId: auth.orgId,
        userId: auth.sub,
        keyId: id,
      });
      return reply.send(AiByokMetadataSchema.parse(toMetadata(revoked)));
    },
  );

}
