import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  ImpactAttestationCreateSchema,
  ImpactAttestationStatusSchema,
  ImpactVerificationSchema,
  createApiError,
} from '@comclass/contracts';
import type { Database } from '@comclass/db';
import { impactAttestations, withTenantContext } from '@comclass/db';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import { AppError } from '../../errors.js';
import type { MediaService } from '../media/service.js';

const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

export function registerImpactRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    media: MediaService;
    enqueueImpact: (orgId: string, attestationId: string) => Promise<void>;
  },
) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function enforceRateLimit(userId: string): void {
    const now = Date.now();
    const bucket = buckets.get(userId);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
      return;
    }
    if (bucket.count >= RATE_LIMIT_MAX) {
      throw new AppError('RATE_LIMITED', '產生證明過於頻繁，請稍後再試', 429);
    }
    bucket.count += 1;
  }

  function toStatus(row: typeof impactAttestations.$inferSelect) {
    return ImpactAttestationStatusSchema.parse({
      id: row.id,
      status: row.status,
      periodStart: row.periodStart.toISOString(),
      periodEnd: row.periodEnd.toISOString(),
      error: row.error,
      payload: row.payloadJson,
      signature: row.signature,
      publicKey: row.publicKey,
      pdfSha256: row.pdfSha256,
      downloadUrl: row.pdfKey ? `/api/v1/impact/attestations/${row.id}/pdf` : null,
      verifyUrl: `/api/v1/impact/attestations/${row.id}/verify`,
    });
  }

  app.post(
    '/api/v1/impact/attestations',
    { schema: { body: ImpactAttestationCreateSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      enforceRateLimit(auth.sub);
      const body = request.body as { periodStart: string; periodEnd: string };
      const created = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .insert(impactAttestations)
            .values({
              orgId: auth.orgId,
              userId: auth.sub,
              periodStart: new Date(body.periodStart),
              periodEnd: new Date(body.periodEnd),
            })
            .returning(),
      );
      const row = created[0]!;
      await deps.enqueueImpact(auth.orgId, row.id);
      return reply.status(202).send(toStatus(row));
    },
  );

  app.get('/api/v1/impact/attestations', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .select()
          .from(impactAttestations)
          .where(
            and(
              eq(impactAttestations.orgId, auth.orgId),
              eq(impactAttestations.userId, auth.sub),
            ),
          )
          .orderBy(desc(impactAttestations.createdAt))
          .limit(20),
    );
    return reply.send(rows.map(toStatus));
  });

  app.get('/api/v1/impact/attestations/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '證明 ID 格式錯誤', request.id));
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .select()
          .from(impactAttestations)
          .where(
            and(
              eq(impactAttestations.id, id),
              eq(impactAttestations.orgId, auth.orgId),
              eq(impactAttestations.userId, auth.sub),
            ),
          ),
    );
    const row = rows[0];
    if (!row) return reply.status(404).send(createApiError('NOT_FOUND', '找不到影響力證明', request.id));
    return reply.send(toStatus(row));
  });

  // 公開驗證：任何人不需登入即可依 UUID 取得已簽章內容與公開金鑰（PDF 供離線雜湊比對）
  app.get('/api/v1/impact/attestations/:id/verify', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '證明 ID 格式錯誤', request.id));
    }
    const rows = await deps.db
      .select()
      .from(impactAttestations)
      .where(and(eq(impactAttestations.id, id), eq(impactAttestations.status, 'ready')));
    const row = rows[0];
    if (!row || !row.payloadJson || !row.signature || !row.publicKey || !row.pdfSha256) {
      return reply.status(404).send(createApiError('NOT_FOUND', '找不到可驗證的證明', request.id));
    }
    return reply.send(
      ImpactVerificationSchema.parse({
        attestationId: row.id,
        payload: row.payloadJson,
        signature: row.signature,
        publicKey: row.publicKey,
        pdfSha256: row.pdfSha256,
        algorithm: 'Ed25519',
        canonicalization:
          '以穩定鍵排序 JSON（物件鍵遞迴排序、無多餘空白）之 UTF-8 bytes 簽章；PDF 以 SHA-256 比對。',
        pdfUrl: `/api/v1/impact/attestations/${row.id}/pdf`,
      }),
    );
  });

  app.get('/api/v1/impact/attestations/:id/pdf', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '證明 ID 格式錯誤', request.id));
    }
    const rows = await deps.db
      .select()
      .from(impactAttestations)
      .where(and(eq(impactAttestations.id, id), eq(impactAttestations.status, 'ready')));
    const row = rows[0];
    if (!row?.pdfKey) {
      return reply.status(404).send(createApiError('NOT_FOUND', '找不到證明 PDF', request.id));
    }
    let pdf: Buffer;
    try {
      pdf = await deps.media.getTempObject(row.pdfKey);
    } catch {
      return reply.status(404).send(createApiError('NOT_FOUND', '證明 PDF 已不存在', request.id));
    }
    reply.header('content-type', 'application/pdf');
    reply.header('content-disposition', `inline; filename="impact-${row.id}.pdf"`);
    return reply.send(pdf);
  });
}
