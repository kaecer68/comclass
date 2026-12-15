import { randomUUID } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateMediaUploadSchema,
  ModerateMediaSchema,
  UpdateMediaRetentionSchema,
  createApiError,
  type CreateMediaUploadInput,
  type ModerateMediaInput,
  type UpdateMediaRetentionInput,
} from '@comclass/contracts';
import { auditLogs, mediaAssets, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireSessionAuth } from '../auth/guard.js';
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
      const auth = await requireSessionAuth(request, deps.jwtSecret);
      const body = request.body as CreateMediaUploadInput;
      if (auth.sessionId !== body.sessionId || !auth.participantId) {
        throw new AppError('FORBIDDEN', '此憑證不屬於這個課堂', 403);
      }
      const teacherRoles = new Set(['teacher', 'org_admin', 'super_admin']);
      if (
        body.purpose === 'whiteboard_export' &&
        (!teacherRoles.has(auth.role) ||
          (auth.nodeRole !== undefined && auth.nodeRole !== 'lead' && auth.nodeRole !== 'co_teacher'))
      ) {
        throw new AppError('FORBIDDEN', '僅教師可匯出白板電子紀錄', 403);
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
            purpose: body.purpose ?? 'attachment',
            caption: body.caption ?? null,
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
    const auth = await requireSessionAuth(request, deps.jwtSecret);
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
    if (asset.status === 'deleted' || asset.status === 'quarantined') {
      throw new AppError('CONFLICT', '此媒體目前不可處理', 409);
    }

    const processing = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .update(mediaAssets)
          .set({ status: 'processing', updatedAt: new Date() })
          .where(and(eq(mediaAssets.id, params.data.id), eq(mediaAssets.status, 'pending')))
          .returning({ id: mediaAssets.id }),
    );
    if (processing.length === 0) {
      throw new AppError('CONFLICT', '此媒體目前不可處理', 409);
    }
    await media.enqueue({ orgId: auth.orgId, assetId: params.data.id });
    return reply.status(202).send({ id: params.data.id, status: 'processing' });
  });

  app.get('/api/v1/media/:id', async (request, reply) => {
    const media = requireMedia(deps.media);
    const auth = await requireSessionAuth(request, deps.jwtSecret, undefined, {
      allowObserver: true,
    });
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
    if (
      auth.nodeRole === 'observer' &&
      (asset.status !== 'ready' ||
        asset.moderationStatus !== 'approved' ||
        asset.purpose !== 'attachment')
    ) {
      throw new AppError('FORBIDDEN', '旁聽者僅可讀取已審核的課堂附件', 403);
    }

    return reply.send({
      id: asset.id,
      status: asset.status,
      mimeType: asset.mimeType,
      sizeBytes: asset.sizeBytes,
      url:
        asset.status === 'ready' && asset.moderationStatus === 'approved' && asset.s3Key
          ? await media.createDownload(asset.s3Key)
          : null,
      exifStripped: asset.exifStripped,
      coarseGps: auth.nodeRole === 'observer' ? null : asset.coarseGpsJson,
      moderationStatus: asset.moderationStatus,
      moderationReason: asset.moderationReason,
      retentionPolicy: asset.retentionPolicy,
      expiresAt: asset.expiresAt?.toISOString() ?? null,
    });
  });

  app.post(
    '/api/v1/media/:id/moderation',
    { schema: { body: ModerateMediaSchema } },
    async (request, reply) => {
      const auth = await requireSessionAuth(request, deps.jwtSecret);
      const params = MediaParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '媒體 ID 格式錯誤', request.id));
      }
      if (auth.role !== 'teacher' && auth.role !== 'org_admin' && auth.role !== 'super_admin') {
        throw new AppError('FORBIDDEN', '僅教師可審核媒體', 403);
      }
      const asset = await findAsset(deps.db, auth.orgId, params.data.id);
      if (!asset) throw new AppError('NOT_FOUND', '找不到媒體資產', 404);
      if (asset.sessionId !== auth.sessionId) {
        throw new AppError('FORBIDDEN', '無權審核此媒體', 403);
      }
      if (asset.status !== 'ready') {
        throw new AppError('CONFLICT', '媒體尚未處理完成，暫不可審核', 409);
      }
      const body = request.body as ModerateMediaInput;
      if (body.decision === 'rejected' && !body.reason) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '拒絕媒體時必須填寫原因', request.id));
      }

      const updated = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .update(mediaAssets)
            .set({
              moderationStatus: body.decision,
              moderationReason: body.reason ?? null,
              moderatedBy: auth.sub,
              moderatedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(and(eq(mediaAssets.id, params.data.id), eq(mediaAssets.status, 'ready')))
            .returning({ id: mediaAssets.id });
          if (rows[0]) {
            await tx.insert(auditLogs).values({
              orgId: auth.orgId,
              actorUserId: auth.sub,
              action: 'media.moderation',
              targetType: 'media_asset',
              targetId: params.data.id,
              metaJson: { decision: body.decision, reason: body.reason ?? null },
            });
          }
          return rows;
        },
      );
      if (updated.length === 0) {
        throw new AppError('CONFLICT', '媒體狀態已變更，請重新讀取', 409);
      }
      return reply.send({
        id: params.data.id,
        moderationStatus: body.decision,
      });
    },
  );

  app.post(
    '/api/v1/media/:id/retention',
    { schema: { body: UpdateMediaRetentionSchema } },
    async (request, reply) => {
      const auth = await requireSessionAuth(request, deps.jwtSecret);
      const params = MediaParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '媒體 ID 格式錯誤', request.id));
      }
      if (auth.role !== 'teacher' && auth.role !== 'org_admin' && auth.role !== 'super_admin') {
        throw new AppError('FORBIDDEN', '僅教師可調整保留政策', 403);
      }
      const asset = await findAsset(deps.db, auth.orgId, params.data.id);
      if (!asset) throw new AppError('NOT_FOUND', '找不到媒體資產', 404);
      if (asset.sessionId !== auth.sessionId) {
        throw new AppError('FORBIDDEN', '無權調整此媒體', 403);
      }
      if (asset.status !== 'ready') {
        throw new AppError('CONFLICT', '媒體尚未處理完成，暫不可調整保留政策', 409);
      }
      const body = request.body as UpdateMediaRetentionInput;
      const days = body.policy === 'standard' ? 30 : body.policy === 'extended' ? 365 : null;
      const expiresAt = days ? new Date(Date.now() + days * 24 * 60 * 60 * 1000) : null;

      const updated = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .update(mediaAssets)
            .set({ retentionPolicy: body.policy, expiresAt, updatedAt: new Date() })
            .where(and(eq(mediaAssets.id, params.data.id), eq(mediaAssets.status, 'ready')))
            .returning({ id: mediaAssets.id });
          if (rows[0]) {
            await tx.insert(auditLogs).values({
              orgId: auth.orgId,
              actorUserId: auth.sub,
              action: 'media.retention',
              targetType: 'media_asset',
              targetId: params.data.id,
              metaJson: {
                policy: body.policy,
                expiresAt: expiresAt?.toISOString() ?? null,
              },
            });
          }
          return rows;
        },
      );
      if (updated.length === 0) {
        throw new AppError('CONFLICT', '媒體狀態已變更，請重新讀取', 409);
      }
      return reply.send({
        id: params.data.id,
        retentionPolicy: body.policy,
        expiresAt: expiresAt?.toISOString() ?? null,
      });
    },
  );

  app.delete('/api/v1/media/:id', async (request, reply) => {
    const media = requireMedia(deps.media);
    const auth = await requireSessionAuth(request, deps.jwtSecret);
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
    if (asset.retentionPolicy === 'legal_hold') {
      throw new AppError('CONFLICT', '法律保留中的媒體不可刪除', 409);
    }

    await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .update(mediaAssets)
          .set({ status: 'deleted', deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(mediaAssets.id, params.data.id), ne(mediaAssets.status, 'deleted')))
          .returning({ id: mediaAssets.id });
        if (rows[0]) {
          await tx.insert(auditLogs).values({
            orgId: auth.orgId,
            actorUserId: auth.sub,
            action: 'media.delete',
            targetType: 'media_asset',
            targetId: params.data.id,
            metaJson: { retentionPolicy: asset.retentionPolicy },
          });
        }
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
