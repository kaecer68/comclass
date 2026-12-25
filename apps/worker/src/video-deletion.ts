import { DeleteObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { eq, sql } from 'drizzle-orm';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  videoDeletionAssets,
  videoRecordings,
  withTenantContext,
  type Database,
} from '@comclass/db';

export interface DeletionStore {
  deleteObject(key: string): Promise<void>;
  listKeys?(prefix: string): Promise<string[]>;
}

export interface VideoDeletionConfig {
  db: Database;
  store: DeletionStore;
  localRootDir?: string;
  sttEnabled?: boolean;
}

interface PendingAsset extends Record<string, unknown> {
  asset_id: string;
  org_id: string;
  recording_id: string;
  object_key: string;
  attempts: number;
}

/** 失敗後 2、4、8、16、30 分鐘重試，24 小時內持續重試。 */
export function deletionRetryDelayMs(attempts: number): number {
  return Math.min(2 ** Math.max(1, attempts), 30) * 60 * 1000;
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
    async listKeys(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({
            Bucket: input.bucket,
            Prefix: prefix,
            ContinuationToken: token,
          }),
        );
        for (const item of page.Contents ?? []) {
          if (item.Key) keys.push(item.Key);
        }
        token = page.NextContinuationToken;
      } while (token);
      return keys;
    },
  };
}

async function finalizeRecording(db: Database, orgId: string, recordingId: string): Promise<void> {
  await withTenantContext(db, { orgId, userId: null }, async (tx) => {
    const recordings = await tx
      .select({
        status: videoRecordings.status,
        receipt: videoRecordings.deleteReceiptJson,
        withdrawnAt: videoRecordings.withdrawnAt,
        updatedAt: videoRecordings.updatedAt,
      })
      .from(videoRecordings)
      .where(eq(videoRecordings.id, recordingId));
    const recording = recordings[0];
    if (recording?.status !== 'withdrawn') return;
    const assets = await tx
      .select()
      .from(videoDeletionAssets)
      .where(eq(videoDeletionAssets.recordingId, recordingId));
    const receipt = recording.receipt as Record<string, unknown> | null;
    const queued = typeof receipt?.queuedAt === 'string';
    const allDeleted = assets.every((asset) => asset.status === 'deleted');
    const withdrawnAt = recording.withdrawnAt ?? recording.updatedAt;
    const zeroAssetReady =
      assets.length === 0 &&
      queued &&
      Date.now() - withdrawnAt.getTime() >= 15 * 60 * 1000;
    if (!allDeleted || (assets.length === 0 && !zeroAssetReady)) return;
    const completedAt = new Date();
    await tx
      .update(videoRecordings)
      .set({
        status: 'deleted',
        deletedAt: completedAt,
        deleteReceiptJson: {
          ...(receipt ?? {}),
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

interface ExpiredRecording extends Record<string, unknown> {
  recording_id: string;
  org_id: string;
  hls_prefix: string | null;
  thumbnail_key: string | null;
  transcript_key: string | null;
}

export async function expireRecordings(config: VideoDeletionConfig): Promise<number> {
  if (!config.store.listKeys) return 0;
  const rows = await config.db.execute<ExpiredRecording>(
    sql`SELECT recording_id, org_id, hls_prefix, thumbnail_key, transcript_key FROM list_expired_video_recordings()`,
  );
  let expired = 0;
  for (const row of rows.rows) {
    const keys = new Set<string>();
    if (row.hls_prefix) {
      for (const key of await config.store.listKeys(row.hls_prefix)) keys.add(key);
    }
    for (const key of await config.store.listKeys(`recordings/${row.org_id}/${row.recording_id}/captions/`)) {
      keys.add(key);
    }
    if (row.thumbnail_key) keys.add(row.thumbnail_key);
    if (row.transcript_key) keys.add(row.transcript_key);
    const queued = await withTenantContext(config.db, { orgId: row.org_id, userId: null }, async (tx) => {
      const locked = await tx.execute(
        sql`SELECT status, expires_at FROM video_recordings WHERE id = ${row.recording_id} FOR UPDATE`,
      );
      const recording = locked.rows[0] as
        | { status?: string; expires_at?: string | Date | null }
        | undefined;
      if (
        !recording ||
        !['ready', 'failed'].includes(recording.status ?? '') ||
        !recording.expires_at ||
        new Date(recording.expires_at) > new Date()
      ) {
        return false;
      }
      const now = new Date();
      await tx
        .update(videoRecordings)
        .set({
          status: 'withdrawn',
          publishedSchool: false,
          withdrawnAt: now,
          updatedAt: now,
        })
        .where(eq(videoRecordings.id, row.recording_id));
      for (const key of keys) {
        await tx
          .insert(videoDeletionAssets)
          .values({
            orgId: row.org_id,
            recordingId: row.recording_id,
            objectKey: key,
            kind: key.includes('/captions/') ? 'caption' : 'hls',
            nextAttemptAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      }
      await tx
        .update(videoRecordings)
        .set({
          deleteReceiptJson: {
            recordingId: row.recording_id,
            assets: [...keys].map((objectKey) => ({
              objectKey,
              kind: objectKey.includes('/captions/') ? 'caption' : 'hls',
              status: 'pending',
              deletedAt: null,
            })),
            queuedAt: now.toISOString(),
            deletionDueAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
            completedAt: null,
          },
          updatedAt: now,
        })
        .where(eq(videoRecordings.id, row.recording_id));
      return true;
    });
    if (queued) expired += 1;
  }
  return expired;
}

interface WithdrawnRecording extends Record<string, unknown> {
  recording_id: string;
  org_id: string;
}

export async function cleanupWithdrawnRecordings(config: VideoDeletionConfig): Promise<number> {
  const rows = await config.db.execute<WithdrawnRecording>(
    sql`SELECT recording_id, org_id FROM list_withdrawn_video_recordings_for_cleanup()`,
  );
  let cleaned = 0;
  for (const row of rows.rows) {
    await finalizeRecording(config.db, row.org_id, row.recording_id);
    cleaned += 1;
  }
  return cleaned;
}

interface LocalCleanupRecording extends Record<string, unknown> {
  recording_id: string;
  org_id: string;
  status: string;
  captions_status: string;
}

export async function cleanupLocalRecordings(config: VideoDeletionConfig): Promise<number> {
  if (!config.localRootDir) return 0;
  const rows = await config.db.execute<LocalCleanupRecording>(
    sql`SELECT recording_id, org_id, status, captions_status FROM list_video_recordings_for_local_cleanup()`,
  );
  let cleaned = 0;
  for (const row of rows.rows) {
    if (
      row.status === 'ready' &&
      (row.captions_status === 'pending' || row.captions_status === 'processing') &&
      config.sttEnabled
    ) {
      continue;
    }
    try {
      await rm(path.join(config.localRootDir, row.org_id, row.recording_id), {
        recursive: true,
        force: true,
      });
    } catch (error) {
      console.error('video local cleanup failed', {
        recordingId: row.recording_id,
        error,
      });
      continue;
    }
    try {
      await withTenantContext(config.db, { orgId: row.org_id, userId: null }, (tx) =>
        tx
          .update(videoRecordings)
          .set({ localCleanedAt: new Date() })
          .where(eq(videoRecordings.id, row.recording_id)),
      );
    } catch {
      continue;
    }
    cleaned += 1;
  }
  return cleaned;
}

export async function processPendingDeletionAssets(
  config: VideoDeletionConfig,
): Promise<{ deleted: number; failed: number; skipped: number }> {
  try {
    await expireRecordings(config);
  } catch (error) {
    console.error('video retention expiry failed', error);
  }
  try {
    await cleanupLocalRecordings(config);
  } catch (error) {
    console.error('video local cleanup failed', error);
  }
  try {
    await cleanupWithdrawnRecordings(config);
  } catch (error) {
    console.error('video withdrawal cleanup failed', error);
  }
  const pending = await config.db.execute<PendingAsset>(
    sql`SELECT asset_id, org_id, recording_id, object_key, attempts FROM list_pending_video_deletion_assets()`,
  );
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
            nextAttemptAt: new Date(Date.now() + deletionRetryDelayMs(attempts)),
          })
          .where(eq(videoDeletionAssets.id, row.asset_id));
      });
      if (attempts >= 50) {
        console.error('video deletion SLA exhausted', {
          recordingId: row.recording_id,
          objectKey: row.object_key,
        });
      }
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
