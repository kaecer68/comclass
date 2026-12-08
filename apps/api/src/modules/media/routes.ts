import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateMediaUploadSchema,
  createApiError,
  type CreateMediaUploadInput,
} from '@comclass/contracts';
import { mediaAssets, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth } from '../auth/guard.js';
import type { MediaService } from './service.js';

const MediaParamsSchema = z.object({ id: z.string().uuid() });

export function registerMediaRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string; media?: MediaService },
) {
  app.post(
    '/api/v1/media/uploads',
    { schema: { body: CreateMediaUploadSchema } },
    async (request, reply) => {
      const media = requireMedia(deps.media);
      const auth = await requireAuth(request, deps.jwtSecret);
      const body = request.body as CreateMediaUploadInput;
      if (auth.sessionId !== body.sessionId || !auth.participantId) {
        throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
      }

      const assetId = randomUUID();
      const ticket = await media.createUpload({
        orgId: auth.orgId,
        sessionId: body.sessionId,
        assetId,
        mimeType: body.mimeType,
      });

      await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          await tx.insert(mediaAssets).values({
            id: assetId,
            orgId: auth.orgId,
            sessionId: body.sessionId,
            uploaderParticipantId: auth.participantId,
            originalKey: ticket.key,
            mimeType: body.mimeType,
            sizeBytes: body.sizeBytes,
            status: 'pending',
          });
        },
      );

      return reply.status(201).send({
        assetId,
        uploadUrl: ticket.uploadUrl,
        key: ticket.key,
        expiresInSeconds: ticket.expiresInSeconds,
      });
    },
  );

  app.post('/api/v1/media/:id/finalize', async (request, reply) => {
    const media = requireMedia(deps.media);
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = MediaParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '媒體 ID 格式錯誤', request.id));
    }

    const asset = await findAsset(deps.db, auth.orgId, params.data.id);
    if (!asset) throw new AppError('NOT_FOUND', '找不到媒體資產', 404);
    if (asset.sessionId !== auth.sessionId) {
      throw new AppError('FORBIDDEN', '無權處理此媒體', 403);
    }
    if (
      asset.uploaderParticipantId !== auth.participantId &&
      auth.role !== 'teacher' &&
      auth.role !== 'org_admin' &&
      auth.role !== 'super_admin'
    ) {
      throw new AppError('FORBIDDEN', '無權處理此媒體', 403);
    }

    await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await tx
          .update(mediaAssets)
          .set({ status: 'processing', updatedAt: new Date() })
          .where(eq(mediaAssets.id, params.data.id));
      },
    );
    await media.enqueue({ orgId: auth.orgId, assetId: params.data.id });
    return reply.status(202).send({ id: params.data.id, status: 'processing' });
  });

  app.get('/api/v1/media/:id', async (request, reply) => {
    const media = requireMedia(deps.media);
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = MediaParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '媒體 ID 格式錯誤', request.id));
    }
    const asset = await findAsset(deps.db, auth.orgId, params.data.id);
    if (!asset) throw new AppError('NOT_FOUND', '找不到媒體資產', 404);
    if (asset.sessionId !== auth.sessionId) {
      throw new AppError('FORBIDDEN', '無權讀取此媒體', 403);
    }

    return reply.send({
      id: asset.id,
      status: asset.status,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      url: asset.status === 'ready' && asset.s3Key ? await media.createDownload(asset.s3Key) : null,
      exifStripped: asset.exifStripped,
      coarseGps: asset.coarseGpsJson,
      expiresAt: asset.expiresAt?.toISOString() ?? null,
    });
  });

  app.delete('/api/v1/media/:id', async (request, reply) => {
    const media = requireMedia(deps.media);
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = MediaParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '媒體 ID 格式錯誤', request.id));
    }
    const asset = await findAsset(deps.db, auth.orgId, params.data.id);
    if (!asset) throw new AppError('NOT_FOUND', '找不到媒體資產', 404);
    if (asset.sessionId !== auth.sessionId) {
      throw new AppError('FORBIDDEN', '無權刪除此媒體', 403);
    }
    if (
      asset.uploaderParticipantId !== auth.participantId &&
      auth.role !== 'teacher' &&
      auth.role !== 'org_admin' &&
      auth.role !== 'super_admin'
    ) {
      throw new AppError('FORBIDDEN', '無權刪除此媒體', 403);
    }

    await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await tx
          .update(mediaAssets)
          .set({ status: 'deleted', deletedAt: new Date(), updatedAt: new Date() })
          .where(eq(mediaAssets.id, params.data.id));
      },
    );
    await media.enqueue({ orgId: auth.orgId, assetId: params.data.id, action: 'delete' });
    return reply.status(202).send({ id: params.data.id, status: 'deleted' });
  });
}

function requireMedia(media: MediaService | undefined): MediaService {
  if (!media) throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
  return media;
}

async function findAsset(db: Database, orgId: string, assetId: string) {
  return withTenantContext(db, { orgId, userId: null }, async (tx) => {
    const rows = await tx.select().from(mediaAssets).where(eq(mediaAssets.id, assetId));
    return rows[0] ?? null;
  });
}
