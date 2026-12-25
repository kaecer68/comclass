import type { FastifyInstance } from 'fastify';
import { SystemCapabilitiesSchema } from '@comclass/contracts';
import type { SystemCapabilities } from '@comclass/contracts';

/**
 * GET /api/v1/system/capabilities（ADR-026 P1b）。
 * 公開唯讀、無需認證：只回 edition 與布林能力開關，零個資、零憑證。
 * 回應經 SystemCapabilitiesSchema 驗證，保證符合契約。
 */
export function registerSystemRoutes(
  app: FastifyInstance,
  deps: { capabilities: SystemCapabilities },
) {
  app.get('/api/v1/system/capabilities', async () =>
    SystemCapabilitiesSchema.parse(deps.capabilities),
  );
}
