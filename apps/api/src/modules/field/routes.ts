import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
import { requireAuth } from '../auth/guard.js';
import type { MediaService } from '../media/service.js';
import type { ExternalSignalPublisher } from '../sessions/external-signal.js';

export const FIELD_CHUNK_SIZE = 512 * 1024;

const UploadParamsSchema = z.object({ id: z.string().uuid() });
const ChunkParamsSchema = z.object({
  id: z.string().uuid(),
  offset: z.coerce.number().int().nonnegative(),
});

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function chunkPath(assetId: string): string {
  return join(tmpdir(), `comclass-field-${assetId}`);
}

async function receivedBytesOf(assetId: string): Promise<number> {
  const path = chunkPath(assetId);
  return existsSync(path) ? statSync(path).size : 0;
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
      const auth = await requireAuth(request, deps.jwtSecret);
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
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = UploadParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '上傳 ID 格式錯誤', request.id));
    }
    const asset = await findFieldAsset(deps.db, auth, params.data.id);
    return reply.send(
      FieldUploadStatusSchema.parse({
        assetId: asset.id,
        receivedBytes: await receivedBytesOf(asset.id),
        totalBytes: asset.sizeBytes,
        complete: asset.status !== 'pending' || (await receivedBytesOf(asset.id)) >= asset.sizeBytes,
      }),
    );
  });

  app.put('/api/v1/field-uploads/:id/chunks/:offset', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ChunkParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '分片參數格式錯誤', request.id));
    }
    const asset = await findFieldAsset(deps.db, auth, params.data.id);
    const data = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    const received = await receivedBytesOf(asset.id);
    const offset = params.data.offset;
    if (offset > received) {
      throw new AppError('CONFLICT', '分片順序不符，請由 offset 續傳', 409);
    }
    if (offset + data.length <= received) {
      // 冪等：已收到的分片直接忽略
      return reply.status(200).send({ receivedBytes: received });
    }
    if (offset !== received) {
      throw new AppError('CONFLICT', '分片 offset 與已接收長度不符', 409);
    }
    const path = chunkPath(asset.id);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data, { flag: received === 0 ? 'w' : 'a' });
    return reply.status(200).send({ receivedBytes: received + data.length });
  });

  app.post('/api/v1/field-uploads/:id/finalize', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = UploadParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '上傳 ID 格式錯誤', request.id));
    }
    const asset = await findFieldAsset(deps.db, auth, params.data.id);
    if (asset.status !== 'pending') {
      return reply.send({ assetId: asset.id, status: asset.status });
    }
    const received = await receivedBytesOf(asset.id);
    if (received !== asset.sizeBytes) {
      throw new AppError('CONFLICT', '素材尚未上傳完整', 409);
    }
    const buffer = await readFile(chunkPath(asset.id));
    await deps.media.putObject({ key: asset.originalKey, body: buffer, mimeType: asset.mimeType });
    await rm(chunkPath(asset.id), { force: true });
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
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    if (auth.sessionId && auth.sessionId !== params.data.id) {
      throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const found = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        return found;
      },
    );
    if (!rows[0]) throw new AppError('NOT_FOUND', '找不到課堂', 404);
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

  async function findFieldAsset(db: Database, auth: { orgId: string }, assetId: string) {
    const rows = await withTenantContext(
      db,
      { orgId: auth.orgId, userId: null },
      async (tx) => {
        const found = await tx
          .select()
          .from(mediaAssets)
          .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.origin, 'field')));
        return found;
      },
    );
    const asset = rows[0];
    if (!asset) throw new AppError('NOT_FOUND', '找不到外景素材', 404);
    return asset;
  }
}
