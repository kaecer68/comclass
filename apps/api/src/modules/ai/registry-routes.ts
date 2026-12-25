import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { AiTaskRegistryListSchema } from '@comclass/contracts';
import type { Database } from '@comclass/db';
import { aiTaskRegistry } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireSuperAdmin } from '../auth/guard.js';
import { listRegistry } from './registry.js';

const RegistryParamsSchema = z.object({ id: z.string().uuid() });

const PatchRegistrySchema = z
  .object({
    enabled: z.boolean().optional(),
    approvalStatus: z.enum(['approved', 'pending', 'blocked']).optional(),
    costTier: z.enum(['low', 'medium', 'high']).optional(),
    notes: z.string().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: '至少要更新一個欄位',
  });

type RegistryRow = {
  id: string;
  taskKey: string;
  provider: string;
  model: string;
  displayName: string;
  minStage: 'elementary' | 'junior' | 'high';
  maxStage: 'elementary' | 'junior' | 'high';
  enabled: boolean;
  approvalStatus: 'approved' | 'pending' | 'blocked';
  costTier: 'low' | 'medium' | 'high';
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function serializeEntry(entry: RegistryRow) {
  return {
    id: entry.id,
    taskKey: entry.taskKey,
    provider: entry.provider,
    model: entry.model,
    displayName: entry.displayName,
    minStage: entry.minStage,
    maxStage: entry.maxStage,
    enabled: entry.enabled,
    approvalStatus: entry.approvalStatus,
    costTier: entry.costTier,
    notes: entry.notes,
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString(),
  };
}

/** 平台治理：Task Registry 唯 super_admin 可讀寫（全域表）。 */
export function registerAiRegistryRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.get('/api/v1/admin/ai/registry', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireSuperAdmin(auth);
    const entries = await listRegistry(deps.db);
    return reply.send(AiTaskRegistryListSchema.parse({ entries: entries.map(serializeEntry) }));
  });

  app.patch<{ Params: z.infer<typeof RegistryParamsSchema>; Body: z.infer<typeof PatchRegistrySchema> }>(
    '/api/v1/admin/ai/registry/:id',
    { schema: { params: RegistryParamsSchema, body: PatchRegistrySchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireSuperAdmin(auth);
      const { id } = request.params;
      const body = request.body;
      const rows = await deps.db
        .update(aiTaskRegistry)
        .set({
          ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
          ...(body.approvalStatus !== undefined
            ? { approvalStatus: body.approvalStatus }
            : {}),
          ...(body.costTier !== undefined ? { costTier: body.costTier } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          updatedAt: new Date(),
        })
        .where(eq(aiTaskRegistry.id, id))
        .returning();
      if (rows.length === 0) {
        throw new AppError('NOT_FOUND', '找不到任務登錄列', 404);
      }
      return reply.send(serializeEntry(rows[0]! as RegistryRow));
    },
  );
}
