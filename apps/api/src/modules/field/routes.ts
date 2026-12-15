import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  FieldUploadStatusSchema,
  InitFieldUploadResponseSchema,
  InitFieldUploadSchema,
  FieldAssetItemSchema,
  createApiError,
} from '@comclass/contracts';
import type { FieldAssetItem, InitFieldUploadInput } from '@comclass/contracts';
import { mediaAssets, sessions, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireSessionAuth } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { canManageSession } from '../sessions/routes.js';
import type { MediaService } from '../media/service.js';
import type { ExternalSignalPublisher } from '../sessions/external-signal.js';

export const FIELD_CHUNK_SIZE = 512 * 1024;
const FIELD_MAX_BYTES = 200 * 1024 * 1024;

const UploadParamsSchema = z.object({ id: z.string().uuid() });
const ChunkParamsSchema = z.object({
  id: z.string().uuid(),
  offset: z.coerce.number().int().nonnegative(),
});

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function chunkKey(assetId: string, offset: number): string {
  return `field-tmp/${assetId}/${offset}`;
}

export function registerFieldRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    media: MediaService;
    publishExternalSignal?: ExternalSignalPublisher['publish'];
  },
) {
  // 分片上傳為 application/octet-stream；收集完整 body 後交給 chunk handler
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );

  app.post(
    '/api/v1/field-uploads',
    { schema: { body: InitFieldUploadSchema } },
    async (request, reply) => {
      const auth = await requireSessionAuth(request, deps.jwtSecret);
      const body = request.body as InitFieldUploadInput;
      if (!auth.sessionId || auth.sessionId !== body.sessionId) {
        throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
      }
      const assetId = randomUUID();
      const key = `quarantine/${auth.orgId}/${body.sessionId}/${assetId}`;
      // GPS 伺服器端強制 3 位小數（約 100m 精度，Privacy-by-Default）
      const coarseGps =
        body.lat !== undefined && body.lng !== undefined
          ? { lat: round3(body.lat), lng: round3(body.lng) }
          : null;
      await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          await tx.insert(mediaAssets).values({
            id: assetId,
            orgId: auth.orgId,
            sessionId: body.sessionId,
            uploaderParticipantId: auth.participantId ?? null,
            originalKey: key,
            mimeType: body.mimeType,
            sizeBytes: body.totalBytes,
            origin: 'field',
            caption: body.caption?.trim() ? body.caption.trim() : null,
            coarseGpsJson: coarseGps,
            status: 'pending',
          });
        },
      );
      return reply.status(201).send(
        InitFieldUploadResponseSchema.parse({
          assetId,
          chunkSize: FIELD_CHUNK_SIZE,
          receivedBytes: 0,
        }),
      );
    },
  );

  app.get('/api/v1/field-uploads/:id', async (request, reply) => {
    const auth = await requireSessionAuth(request, deps.jwtSecret);
    const params = UploadParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '上傳 ID 格式錯誤', request.id));
    }
    const asset = await findFieldAsset(deps.db, auth, params.data.id);
    return reply.send(
      FieldUploadStatusSchema.parse({
        assetId: asset.id,
        receivedBytes: asset.receivedBytes,
        totalBytes: asset.sizeBytes,
        complete: asset.status !== 'pending' || asset.receivedBytes >= asset.sizeBytes,
      }),
    );
  });

  app.put('/api/v1/field-uploads/:id/chunks/:offset', async (request, reply) => {
    const auth = await requireSessionAuth(request, deps.jwtSecret);
    const params = ChunkParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '分片參數格式錯誤', request.id));
    }
    const asset = await findFieldAsset(deps.db, auth, params.data.id);
    const data = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    const offset = params.data.offset;
    if (data.length === 0 || data.length > FIELD_CHUNK_SIZE) {
      throw new AppError('VALIDATION_ERROR', '分片大小不符', 400);
    }
    if (offset + data.length > asset.sizeBytes) {
      throw new AppError('VALIDATION_ERROR', '分片超出素材總量', 400);
    }
    if (asset.sizeBytes > FIELD_MAX_BYTES) {
      throw new AppError('VALIDATION_ERROR', '素材過大', 400);
    }
    if (offset > asset.receivedBytes) {
      throw new AppError('CONFLICT', '分片順序不符，請由 offset 續傳', 409);
    }
    if (offset + data.length <= asset.receivedBytes) {
      // 冪等：已收到的分片直接忽略
      return reply.status(200).send({ receivedBytes: asset.receivedBytes });
    }
    if (offset !== asset.receivedBytes) {
      throw new AppError('CONFLICT', '分片 offset 與已接收長度不符', 409);
    }
    await deps.media.putTempObject({ key: chunkKey(asset.id, offset), body: data });
    const advanced = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const updated = await tx
          .update(mediaAssets)
          .set({ receivedBytes: offset + data.length })
          .where(
            and(
              eq(mediaAssets.id, asset.id),
              eq(mediaAssets.receivedBytes, offset),
            ),
          )
          .returning({ receivedBytes: mediaAssets.receivedBytes });
        return updated[0]?.receivedBytes ?? null;
      },
    );
    if (advanced === null) {
      throw new AppError('CONFLICT', '分片並發衝突，請重送', 409);
    }
    return reply.status(200).send({ receivedBytes: advanced });
  });

  app.post('/api/v1/field-uploads/:id/finalize', async (request, reply) => {
    const auth = await requireSessionAuth(request, deps.jwtSecret);
    const params = UploadParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '上傳 ID 格式錯誤', request.id));
    }
    const asset = await findFieldAsset(deps.db, auth, params.data.id);
    if (asset.status !== 'pending') {
      return reply.send({ assetId: asset.id, status: asset.status });
    }
    if (asset.receivedBytes !== asset.sizeBytes) {
      throw new AppError('CONFLICT', '素材尚未上傳完整', 409);
    }
    const parts: Buffer[] = [];
    let cursor = 0;
    while (cursor < asset.sizeBytes) {
      const part = await deps.media.getTempObject(chunkKey(asset.id, cursor));
      if (part.length === 0) {
        throw new AppError('CONFLICT', '分片缺失，請重送', 409);
      }
      parts.push(part);
      cursor += part.length;
    }
    const buffer = Buffer.concat(parts);
    if (buffer.length !== asset.sizeBytes) {
      throw new AppError('CONFLICT', '素材長度不符，請重送', 409);
    }
    await deps.media.putObject({ key: asset.originalKey, body: buffer, mimeType: asset.mimeType });
    await deps.media.deleteTempObjects(`field-tmp/${asset.id}/`);
    await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await tx
          .update(mediaAssets)
          .set({ status: 'scanning' })
          .where(eq(mediaAssets.id, asset.id));
      },
    );
    await deps.media.enqueue({ orgId: auth.orgId, assetId: asset.id, action: 'process' });
    // 通知線上房間加入瀑布流（素材就緒與否由前端輪詢 field-assets 判斷）
    const gps = asset.coarseGpsJson;
    deps.publishExternalSignal?.({
      sessionId: asset.sessionId ?? '',
      fieldAsset: {
        assetId: asset.id,
        atMs: Date.now(),
        caption: asset.caption,
        lat: typeof gps?.lat === 'number' ? gps.lat : null,
        lng: typeof gps?.lng === 'number' ? gps.lng : null,
      },
    });
    return reply.send({ assetId: asset.id, status: 'scanning' });
  });

  app.get('/api/v1/sessions/:id/field-assets', async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
    });
    const session = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const found = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        return found[0];
      },
    );
    if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    if (auth.sessionId) {
      if (auth.sessionId !== session.id) {
        throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
      }
    } else {
      const allowed = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        (tx) => canManageSession(tx, auth, session),
      );
      if (!allowed) throw new AppError('FORBIDDEN', '無權檢視此課堂外景素材', 403);
    }
    const assets = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .select()
          .from(mediaAssets)
          .where(
            and(
              eq(mediaAssets.sessionId, params.data.id),
              eq(mediaAssets.origin, 'field'),
              eq(mediaAssets.status, 'ready'),
            ),
          )
          .orderBy(desc(mediaAssets.moderatedAt), desc(mediaAssets.id))
          .limit(50),
    );
    const items: FieldAssetItem[] = [];
    for (const asset of assets) {
      items.push({
        assetId: asset.id,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        caption: asset.caption,
        lat: typeof asset.coarseGpsJson?.lat === 'number' ? asset.coarseGpsJson.lat : null,
        lng: typeof asset.coarseGpsJson?.lng === 'number' ? asset.coarseGpsJson.lng : null,
        createdAt: (asset.moderatedAt ?? asset.createdAt).toISOString(),
        downloadUrl: asset.s3Key ? await deps.media.createDownload(asset.s3Key) : null,
      });
    }
    return reply.send(FieldAssetItemSchema.array().parse(items));
  });

  async function findFieldAsset(db: Database, auth: AuthClaims, assetId: string) {
    const asset = await withTenantContext(
      db,
      { orgId: auth.orgId, userId: null },
      async (tx) => {
        const found = await tx
          .select()
          .from(mediaAssets)
          .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.origin, 'field')));
        return found[0];
      },
    );
    // 統一 404 遮蔽：不區分「不存在」與「跨課堂」
    if (!asset) throw new AppError('NOT_FOUND', '找不到外景素材', 404);
    if (!auth.sessionId || auth.sessionId !== asset.sessionId) {
      throw new AppError('NOT_FOUND', '找不到外景素材', 404);
    }
    if (asset.uploaderParticipantId && asset.uploaderParticipantId !== auth.participantId) {
      throw new AppError('NOT_FOUND', '找不到外景素材', 404);
    }
    return asset;
  }
}
