import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { eq, sql } from 'drizzle-orm';
import {
  videoDeletionAssets,
  videoRecordings,
  withTenantContext,
  type Database,
} from '@comclass/db';

export interface DeletionStore {
  deleteObject(key: string): Promise<void>;
}

export interface VideoDeletionConfig {
  db: Database;
  store: DeletionStore;
  maxAttempts?: number;
}

interface PendingAsset extends Record<string, unknown> {
  asset_id: string;
  org_id: string;
  recording_id: string;
  object_key: string;
  attempts: number;
}

const DEFAULT_MAX_ATTEMPTS = 5;

/** 失敗後 2、4、8、16 分鐘重試；五次後停止，收據保留錯誤。 */
export function deletionRetryDelayMs(attempts: number): number {
  return Math.min(2 ** Math.max(1, attempts), 24 * 60) * 60 * 1000;
}

export function createS3DeletionStore(input: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}): DeletionStore {
  const client = new S3Client({
    endpoint: input.endpoint,
    region: input.region,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: input.accessKeyId,
      secretAccessKey: input.secretAccessKey,
    },
  });
  return {
    async deleteObject(key) {
      await client.send(new DeleteObjectCommand({ Bucket: input.bucket, Key: key }));
    },
  };
}

async function finalizeRecording(db: Database, orgId: string, recordingId: string): Promise<void> {
  await withTenantContext(db, { orgId, userId: null }, async (tx) => {
    const assets = await tx
      .select()
      .from(videoDeletionAssets)
      .where(eq(videoDeletionAssets.recordingId, recordingId));
    const allDeleted = assets.length > 0 && assets.every((asset) => asset.status === 'deleted');
    if (!allDeleted) return;
    const completedAt = new Date();
    await tx
      .update(videoRecordings)
      .set({
        status: 'deleted',
        deletedAt: completedAt,
        deleteReceiptJson: {
          recordingId,
          assets: assets.map((asset) => ({
            objectKey: asset.objectKey,
            kind: asset.kind,
            status: asset.status,
            deletedAt: asset.deletedAt?.toISOString() ?? null,
          })),
          completedAt: completedAt.toISOString(),
        },
        updatedAt: completedAt,
      })
      .where(eq(videoRecordings.id, recordingId));
  });
}

export async function processPendingDeletionAssets(
  config: VideoDeletionConfig,
): Promise<{ deleted: number; failed: number; skipped: number }> {
  const pending = await config.db.execute<PendingAsset>(
    sql`SELECT asset_id, org_id, recording_id, object_key, attempts FROM list_pending_video_deletion_assets()`,
  );
  const maxAttempts = config.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  let deleted = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of pending.rows) {
    const recording = await withTenantContext(
      config.db,
      { orgId: row.org_id, userId: null },
      (tx) =>
        tx
          .select({ status: videoRecordings.status })
          .from(videoRecordings)
          .where(eq(videoRecordings.id, row.recording_id)),
    );
    if (recording[0]?.status !== 'withdrawn') {
      skipped += 1;
      continue;
    }
    try {
      await config.store.deleteObject(row.object_key);
      await withTenantContext(config.db, { orgId: row.org_id, userId: null }, async (tx) => {
        await tx
          .update(videoDeletionAssets)
          .set({
            status: 'deleted',
            attempts: row.attempts + 1,
            lastError: null,
            deletedAt: new Date(),
            updatedAt: new Date(),
            nextAttemptAt: new Date(),
          })
          .where(eq(videoDeletionAssets.id, row.asset_id));
      });
      deleted += 1;
      await finalizeRecording(config.db, row.org_id, row.recording_id);
    } catch (error) {
      const attempts = row.attempts + 1;
      await withTenantContext(config.db, { orgId: row.org_id, userId: null }, async (tx) => {
        await tx
          .update(videoDeletionAssets)
          .set({
            status: 'failed',
            attempts,
            lastError: error instanceof Error ? error.message.slice(0, 500) : '刪除失敗',
            updatedAt: new Date(),
            nextAttemptAt:
              attempts >= maxAttempts
                ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
                : new Date(Date.now() + deletionRetryDelayMs(attempts)),
          })
          .where(eq(videoDeletionAssets.id, row.asset_id));
      });
      failed += 1;
    }
  }
  return { deleted, failed, skipped };
}

export function startVideoDeletionWorker(config: VideoDeletionConfig, intervalMs = 60_000) {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void processPendingDeletionAssets(config)
      .catch((error) => console.error('video deletion failed', error))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  return {
    close() {
      clearInterval(timer);
    },
  };
}
