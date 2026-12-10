import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { and, eq, sql } from 'drizzle-orm';
import { videoRecordings, withTenantContext, type Database } from '@comclass/db';

export interface VideoIngestConfig {
  db: Database;
  rootDir: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

interface PendingRecording extends Record<string, unknown> {
  id: string;
  org_id: string;
  hls_prefix: string;
  updated_at: string;
}

const STALE_AFTER_MS = 60 * 60 * 1000;

export function playlistDurationSeconds(playlist: string): number {
  let total = 0;
  for (const line of playlist.split('\n')) {
    if (!line.startsWith('#EXTINF:')) continue;
    const value = Number.parseFloat(line.slice('#EXTINF:'.length).split(',')[0] ?? '');
    if (Number.isFinite(value) && value > 0) total += value;
  }
  return Math.round(total);
}

export function contentTypeForSegment(file: string): string {
  if (file.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (file.endsWith('.ts')) return 'video/mp2t';
  if (file.endsWith('.m4s')) return 'video/mp4';
  if (file.endsWith('.vtt')) return 'text/vtt; charset=utf-8';
  if (file.endsWith('.jpg') || file.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

async function listFiles(directory: string, prefix = ''): Promise<Array<{ absolute: string; relative: string }>> {
  const entries = await readdir(path.join(directory, prefix), { withFileTypes: true });
  const files: Array<{ absolute: string; relative: string }> = [];
  for (const entry of entries) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(directory, relative)));
    } else if (entry.isFile()) {
      files.push({ absolute: path.join(directory, relative), relative });
    }
  }
  return files;
}

export async function ingestProcessingRecordings(
  config: VideoIngestConfig,
): Promise<{ ingested: number; skipped: number; failed: number }> {
  const pending = await config.db.execute<PendingRecording>(
    sql`SELECT id, org_id, hls_prefix, updated_at FROM list_processing_video_recordings()`,
  );
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  let ingested = 0;
  let skipped = 0;
  let failed = 0;
  for (const row of pending.rows) {
    const directory = path.join(config.rootDir, row.org_id, row.id);
    let files: Array<{ absolute: string; relative: string }>;
    try {
      files = await listFiles(directory);
    } catch {
      if (Date.now() - new Date(row.updated_at).getTime() > STALE_AFTER_MS) {
        await withTenantContext(config.db, { orgId: row.org_id, userId: null }, (tx) =>
          tx
            .update(videoRecordings)
            .set({
              status: 'failed',
              error: '找不到 Egress 輸出檔',
              updatedAt: new Date(),
            })
            .where(and(eq(videoRecordings.id, row.id), eq(videoRecordings.status, 'processing'))),
        );
        failed += 1;
      } else {
        skipped += 1;
      }
      continue;
    }
    const playlistFile = files.find((file) => file.relative === 'index.m3u8');
    if (!playlistFile) {
      skipped += 1;
      continue;
    }
    try {
      const playlist = await readFile(playlistFile.absolute, 'utf8');
      let sizeBytes = 0;
      for (const file of files) {
        const body = await readFile(file.absolute);
        sizeBytes += body.byteLength;
        await client.send(
          new PutObjectCommand({
            Bucket: config.bucket,
            Key: `${row.hls_prefix}${file.relative.split(path.sep).join('/')}`,
            Body: body,
            ContentType: contentTypeForSegment(file.relative),
          }),
        );
      }
      await withTenantContext(config.db, { orgId: row.org_id, userId: null }, (tx) =>
        tx
          .update(videoRecordings)
          .set({
            status: 'ready',
            readyAt: new Date(),
            durationSeconds: playlistDurationSeconds(playlist),
            sizeBytes,
            error: null,
            updatedAt: new Date(),
          })
          .where(and(eq(videoRecordings.id, row.id), eq(videoRecordings.status, 'processing'))),
      );
      ingested += 1;
    } catch (error) {
      await withTenantContext(config.db, { orgId: row.org_id, userId: null }, (tx) =>
        tx
          .update(videoRecordings)
          .set({
            status: 'failed',
            error: error instanceof Error ? error.message : 'HLS 上傳失敗',
            updatedAt: new Date(),
          })
          .where(and(eq(videoRecordings.id, row.id), eq(videoRecordings.status, 'processing'))),
      );
      failed += 1;
    }
  }
  return { ingested, skipped, failed };
}

export function startVideoIngestWorker(config: VideoIngestConfig, intervalMs = 5000) {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void ingestProcessingRecordings(config)
      .catch((error) => console.error('video ingest failed', error))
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
