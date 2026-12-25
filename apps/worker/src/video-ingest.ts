import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  sessionAttendance,
  videoCaptions,
  videoMakeupAssignments,
  videoRecordings,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { buildWebVtt, requiredMakeupSeconds } from '@comclass/contracts';

export interface VideoIngestConfig {
  db: Database;
  rootDir: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  stt?: {
    baseUrl: string;
    apiKey?: string;
    model: string;
    language: string;
  } | null;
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

interface CaptionPendingRecording extends Record<string, unknown> {
  id: string;
  org_id: string;
  hls_prefix: string;
  duration_seconds: number;
}

interface SttSegment {
  start?: number;
  end?: number;
  text?: string;
}

interface SttResponse {
  text?: string;
  segments?: SttSegment[];
}

function createS3Client(config: VideoIngestConfig): S3Client {
  return new S3Client({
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
}

export function captionKeys(orgId: string, recordingId: string, language: string) {
  const prefix = `recordings/${orgId}/${recordingId}/captions`;
  return { vttKey: `${prefix}/${language}.vtt`, transcriptKey: `${prefix}/${language}.json` };
}

export function transcriptToVtt(
  response: SttResponse,
  durationSeconds: number,
  language = 'zh-TW',
): string {
  const segments = (response.segments ?? [])
    .filter(
      (segment) =>
        typeof segment.start === 'number' &&
        typeof segment.end === 'number' &&
        segment.end > segment.start &&
        typeof segment.text === 'string' &&
        segment.text.trim().length > 0,
    )
    .map((segment) => ({
      start: segment.start!,
      end: Math.min(segment.end!, Math.max(durationSeconds, segment.start! + 0.001)),
      text: segment.text!,
    }));
  if (segments.length > 0) return buildWebVtt(segments, language);
  const text = response.text?.trim();
  if (!text) return '';
  return buildWebVtt([{ start: 0, end: Math.max(1, durationSeconds), text }], language);
}

function extractAudio(playlistPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      ['-y', '-i', playlistPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outputPath],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('音訊抽取逾時'));
    }, 10 * 60 * 1000);
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-2000);
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`音訊抽取失敗：${stderr.trim() || `ffmpeg exit ${code}`}`));
    });
  });
}

async function transcribeAudio(
  config: NonNullable<VideoIngestConfig['stt']>,
  wav: Uint8Array,
): Promise<SttResponse> {
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', config.model);
  form.append('language', config.language.split('-')[0] ?? config.language);
  form.append('response_format', 'verbose_json');
  const base = config.baseUrl.replace(/\/$/, '');
  const response = await fetch(`${base}/audio/transcriptions`, {
    method: 'POST',
    headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {},
    body: form,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`STT 失敗：${response.status} ${detail}`);
  }
  return (await response.json()) as SttResponse;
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
  const client = createS3Client(config);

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
      let stopped = false;
      for (const file of files) {
        const body = await readFile(file.absolute);
        sizeBytes += body.byteLength;
        const uploaded = await withTenantContext(
          config.db,
          { orgId: row.org_id, userId: null },
          async (tx) => {
            const locked = await tx.execute(
              sql`SELECT status FROM video_recordings WHERE id = ${row.id} FOR UPDATE`,
            );
            if ((locked.rows[0] as { status?: string } | undefined)?.status !== 'processing') {
              return false;
            }
            await client.send(
              new PutObjectCommand({
                Bucket: config.bucket,
                Key: `${row.hls_prefix}${file.relative.split(path.sep).join('/')}`,
                Body: body,
                ContentType: contentTypeForSegment(file.relative),
              }),
            );
            return true;
          },
        );
        if (!uploaded) {
          stopped = true;
          break;
        }
      }
      if (stopped) {
        skipped += 1;
        continue;
      }
      const finalized = await withTenantContext(
        config.db,
        { orgId: row.org_id, userId: null },
        async (tx) => {
          const locked = await tx.execute(
            sql`SELECT status, session_id, created_by, published_school FROM video_recordings WHERE id = ${row.id} FOR UPDATE`,
          );
          const lockedRow = locked.rows[0] as
            | {
                status?: string;
                session_id?: string;
                created_by?: string;
                published_school?: boolean;
              }
            | undefined;
          if (lockedRow?.status !== 'processing') return false;
          const durationSeconds = playlistDurationSeconds(playlist);
          const updated = await tx
            .update(videoRecordings)
            .set({
              status: 'ready',
              readyAt: new Date(),
              durationSeconds,
              sizeBytes,
              error: null,
              updatedAt: new Date(),
            })
            .where(and(eq(videoRecordings.id, row.id), eq(videoRecordings.status, 'processing')))
            .returning({ id: videoRecordings.id });
          if (!updated[0]) return false;
          if (lockedRow.published_school && lockedRow.session_id && lockedRow.created_by) {
            const absent = await tx
              .select({ userId: sessionAttendance.userId })
              .from(sessionAttendance)
              .where(
                and(
                  eq(sessionAttendance.sessionId, lockedRow.session_id),
                  inArray(sessionAttendance.mode, ['absent', 'excused']),
                ),
              );
            if (absent.length > 0) {
              await tx
                .insert(videoMakeupAssignments)
                .values(
                  absent.map((entry) => ({
                    orgId: row.org_id,
                    recordingId: row.id,
                    studentId: entry.userId,
                    assignedBy: lockedRow.created_by!,
                    requiredSeconds: requiredMakeupSeconds(durationSeconds),
                  })),
                )
                .onConflictDoNothing();
            }
          }
          return true;
        },
      );
      if (finalized) ingested += 1;
      else skipped += 1;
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

export async function processPendingCaptions(
  config: VideoIngestConfig,
): Promise<{ generated: number; skipped: number; failed: number }> {
  if (!config.stt) return { generated: 0, skipped: 0, failed: 0 };
  const pending = await config.db.execute<CaptionPendingRecording>(
    sql`SELECT id, org_id, hls_prefix, duration_seconds FROM list_caption_pending_video_recordings()`,
  );
  const client = createS3Client(config);
  const language = config.stt.language;
  let generated = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of pending.rows) {
    const claimed = await withTenantContext(
      config.db,
      { orgId: row.org_id, userId: null },
      (tx) =>
        tx
          .update(videoRecordings)
          .set({ captionsStatus: 'processing', updatedAt: new Date() })
          .where(
            and(
              eq(videoRecordings.id, row.id),
              eq(videoRecordings.status, 'ready'),
              eq(videoRecordings.captionsStatus, 'pending'),
            ),
          )
          .returning({ id: videoRecordings.id }),
    );
    if (!claimed[0]) {
      skipped += 1;
      continue;
    }

    const tempDir = await mkdtemp(path.join(tmpdir(), 'comclass-stt-'));
    try {
      const playlistPath = path.join(config.rootDir, row.org_id, row.id, 'index.m3u8');
      const wavPath = path.join(tempDir, 'audio.wav');
      await extractAudio(playlistPath, wavPath);
      const wav = await readFile(wavPath);
      const response = await transcribeAudio(config.stt, wav);
      const vtt = transcriptToVtt(response, row.duration_seconds, language);
      if (!vtt) throw new Error('STT 未回傳字幕文字');
      const keys = captionKeys(row.org_id, row.id, language);
      const transcript = JSON.stringify(
        { language, durationSeconds: row.duration_seconds, ...response },
        null,
        2,
      );

      const updated = await withTenantContext(
        config.db,
        { orgId: row.org_id, userId: null },
        async (tx) => {
          const locked = await tx.execute(
            sql`SELECT status, captions_status FROM video_recordings WHERE id = ${row.id} FOR UPDATE`,
          );
          const lockedRow = locked.rows[0] as
            | { status?: string; captions_status?: string }
            | undefined;
          if (lockedRow?.status !== 'ready' || lockedRow.captions_status !== 'processing') {
            return false;
          }
          await Promise.all([
            client.send(
              new PutObjectCommand({
                Bucket: config.bucket,
                Key: keys.vttKey,
                Body: Buffer.from(vtt, 'utf8'),
                ContentType: 'text/vtt; charset=utf-8',
              }),
            ),
            client.send(
              new PutObjectCommand({
                Bucket: config.bucket,
                Key: keys.transcriptKey,
                Body: Buffer.from(transcript, 'utf8'),
                ContentType: 'application/json; charset=utf-8',
              }),
            ),
          ]);
          const rows = await tx
            .update(videoRecordings)
            .set({ captionsStatus: 'ready', updatedAt: new Date() })
            .where(and(eq(videoRecordings.id, row.id), eq(videoRecordings.status, 'ready')))
            .returning({ id: videoRecordings.id });
          if (!rows[0]) return false;
          await tx
            .insert(videoCaptions)
            .values({
              orgId: row.org_id,
              recordingId: row.id,
              language,
              status: 'ready',
              vttKey: keys.vttKey,
              transcriptKey: keys.transcriptKey,
            })
            .onConflictDoUpdate({
              target: [videoCaptions.recordingId, videoCaptions.language],
              set: {
                status: 'ready',
                vttKey: keys.vttKey,
                transcriptKey: keys.transcriptKey,
                error: null,
                updatedAt: new Date(),
              },
            });
          return true;
        },
      );
      if (updated) generated += 1;
      else skipped += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : '字幕產生失敗';
      await withTenantContext(
        config.db,
        { orgId: row.org_id, userId: null },
        async (tx) => {
          const rows = await tx
            .update(videoRecordings)
            .set({ captionsStatus: 'failed', updatedAt: new Date() })
            .where(and(eq(videoRecordings.id, row.id), eq(videoRecordings.status, 'ready')))
            .returning({ id: videoRecordings.id });
          if (!rows[0]) return;
          await tx
            .insert(videoCaptions)
            .values({
              orgId: row.org_id,
              recordingId: row.id,
              language,
              status: 'failed',
              error: message.slice(0, 500),
            })
            .onConflictDoUpdate({
              target: [videoCaptions.recordingId, videoCaptions.language],
              set: { status: 'failed', error: message.slice(0, 500), updatedAt: new Date() },
            });
        },
      );
      failed += 1;
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  return { generated, skipped, failed };
}

export function startVideoIngestWorker(
  config: VideoIngestConfig,
  intervalMs = 5000,
  captionIntervalMs = 15000,
) {
  let ingestRunning = false;
  let captionRunning = false;
  const ingestTimer = setInterval(() => {
    if (ingestRunning) return;
    ingestRunning = true;
    void ingestProcessingRecordings(config)
      .catch((error) => console.error('video ingest failed', error))
      .finally(() => {
        ingestRunning = false;
      });
  }, intervalMs);
  const captionTimer = config.stt
    ? setInterval(() => {
        if (captionRunning) return;
        captionRunning = true;
        void processPendingCaptions(config)
          .catch((error) => console.error('video caption failed', error))
          .finally(() => {
            captionRunning = false;
          });
      }, captionIntervalMs)
    : null;
  return {
    close() {
      clearInterval(ingestTimer);
      if (captionTimer) clearInterval(captionTimer);
    },
  };
}
