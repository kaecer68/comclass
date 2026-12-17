import { createS3MediaStore, type MediaObjectStore } from './processor.js';
import { processMediaBuffer } from './media.js';
import type { MediaScanner } from './scanner.js';

export const HUB_QUEUE = 'comclass-hub';
export const HUB_LINK_BROKEN_AFTER_MS = 48 * 60 * 60 * 1000;

export interface HubWorkerDb {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface HubMediaDeps {
  db: HubWorkerDb;
  store: MediaObjectStore;
  scanner: MediaScanner;
}

export async function processHubMediaAsset(
  deps: HubMediaDeps,
  input: { assetId: string },
): Promise<'ready' | 'quarantined' | 'failed'> {
  const assetRows = await deps.db.query('SELECT * FROM hub_media_assets WHERE id = $1', [input.assetId]);
  const asset = assetRows.rows[0];
  if (!asset || asset.deleted_at) return 'quarantined';
  try {
    await deps.db.query(
      "UPDATE hub_media_assets SET scan_status = 'scanning', updated_at = now() WHERE id = $1",
      [input.assetId],
    );
    const originalKey = typeof asset.original_key === 'string' ? asset.original_key : null;
    if (!originalKey) throw new Error('缺少原始媒體 key');
    const original = await deps.store.getObject(originalKey);
    const scan = await deps.scanner.scan(Buffer.from(original));
    if (!scan.clean) {
      await deps.db.query(
        `UPDATE hub_media_assets SET scan_status = 'quarantined', scan_result = $2,
           original_key = NULL, clean_key = NULL, deleted_at = now(), updated_at = now() WHERE id = $1`,
        [input.assetId, scan.reason ?? scan.scanner],
      );
      await deps.store.deleteObject(originalKey).catch(() => undefined);
      return 'quarantined';
    }
    const mimeType = typeof asset.mime_type === 'string' && asset.mime_type ? asset.mime_type : 'application/octet-stream';
    let cleanBuffer: Uint8Array = original;
    let exifStripped = false;
    let contentType = mimeType;
    if (
      mimeType.startsWith('image/') ||
      mimeType.startsWith('audio/') ||
      mimeType.startsWith('video/') ||
      mimeType === 'application/pdf'
    ) {
      const processed = await processMediaBuffer(Buffer.from(original), mimeType);
      cleanBuffer = processed.buffer;
      exifStripped = processed.exifStripped;
      contentType = processed.mimeType;
    }
    const cleanKey = `hub-media/${input.assetId}/clean`;
    await deps.store.putObject({ key: cleanKey, body: cleanBuffer, contentType });
    await deps.db.query(
      `UPDATE hub_media_assets SET scan_status = 'ready', clean_key = $2, original_key = NULL,
         exif_stripped = $3, scan_result = $4, updated_at = now() WHERE id = $1`,
      [input.assetId, cleanKey, exifStripped, scan.scanner],
    );
    await deps.store.deleteObject(originalKey).catch(() => undefined);
    return 'ready';
  } catch (error) {
    await deps.db.query(
      "UPDATE hub_media_assets SET scan_status = 'failed', scan_result = $2, updated_at = now() WHERE id = $1",
      [input.assetId, error instanceof Error ? error.message : 'unknown'],
    );
    return 'failed';
  }
}

export async function probeHubExternalLink(
  url: string,
  provider: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    if (provider === 'youtube') {
      const response = await fetchImpl(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
      );
      return response.ok;
    }
    const response = await fetchImpl(url, { method: 'HEAD' });
    if (response.status === 405 || response.status === 403) {
      const fallback = await fetchImpl(url, { method: 'GET' });
      return fallback.ok;
    }
    return response.ok;
  } catch {
    return false;
  }
}

export function nextLinkStatus(input: {
  ok: boolean;
  previousStatus: string | null | undefined;
  previousCheckedAt: Date | null;
  previousFailureSince: Date | null;
  now: Date;
}): {
  linkStatus: 'healthy' | 'degraded' | 'broken';
  linkCheckedAt: Date;
  linkFailureSince: Date | null;
} {
  if (input.ok) {
    return { linkStatus: 'healthy', linkCheckedAt: input.now, linkFailureSince: null };
  }
  const fallbackFailureSince =
    input.previousStatus === 'degraded' ? input.previousCheckedAt : null;
  const failureSince = input.previousFailureSince ?? fallbackFailureSince ?? input.now;
  const broken =
    input.previousStatus === 'broken' ||
    input.now.getTime() - failureSince.getTime() >= HUB_LINK_BROKEN_AFTER_MS;
  return {
    linkStatus: broken ? 'broken' : 'degraded',
    linkCheckedAt: input.now,
    linkFailureSince: failureSince,
  };
}

export async function runHubLinkPatrol(deps: {
  db: HubWorkerDb;
  fetchImpl?: typeof fetch;
  now?: Date;
}): Promise<{ checked: number; healthy: number; degraded: number; broken: number }> {
  const now = deps.now ?? new Date();
  const fetchImpl = deps.fetchImpl ?? fetch;
  const rows = await deps.db.query(
    `SELECT v.id, v.embed_url, v.embed_provider, v.link_status, v.link_checked_at, v.link_failure_since
     FROM hub_content_versions v
     JOIN hub_resources r ON r.id = v.resource_id
     WHERE r.status = 'active' AND v.status = 'active'
       AND v.embed_url IS NOT NULL AND v.embed_provider <> 'none'`,
  );
  const summary = { checked: 0, healthy: 0, degraded: 0, broken: 0 };
  for (const row of rows.rows) {
    const url = String(row.embed_url ?? '');
    const provider = String(row.embed_provider ?? 'none');
    const ok = url ? await probeHubExternalLink(url, provider, fetchImpl) : false;
    const prevChecked = row.link_checked_at ? new Date(String(row.link_checked_at)) : null;
    const prevFailure = row.link_failure_since ? new Date(String(row.link_failure_since)) : null;
    const next = nextLinkStatus({
      ok,
      previousStatus: row.link_status as string | null,
      previousCheckedAt: prevChecked,
      previousFailureSince: prevFailure,
      now,
    });
    await deps.db.query(
      `UPDATE hub_content_versions SET link_status = $2, link_checked_at = $3, link_failure_since = $4 WHERE id = $1`,
      [row.id, next.linkStatus, next.linkCheckedAt, next.linkFailureSince],
    );
    summary.checked += 1;
    if (next.linkStatus === 'healthy') summary.healthy += 1;
    else if (next.linkStatus === 'degraded') summary.degraded += 1;
    else summary.broken += 1;
  }
  return summary;
}

export async function startHubWorker(deps: {
  hubDb: HubWorkerDb;
  env: Record<string, string | undefined>;
}) {
  const { Worker } = await import('bullmq');
  const env = deps.env;
  const redisUrl = env.REDIS_URL;
  if (!redisUrl) throw new Error('REDIS_URL is required for hub worker');
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT ?? 'http://garage:3900',
    region: env.S3_REGION ?? 'garage',
    bucket: env.HUB_S3_BUCKET ?? 'comclass-hub',
    accessKeyId: env.S3_ACCESS_KEY_ID ?? 'test-key',
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? 'test-secret',
  });
  const { createAllowAllScanner, createClamAvScanner } = await import('./scanner.js');
  if (env.NODE_ENV === 'production' && !env.CLAMAV_HOST) {
    throw new Error('CLAMAV_HOST is required for production hub media scanning');
  }
  const scanner = env.CLAMAV_HOST
    ? createClamAvScanner({ host: env.CLAMAV_HOST, port: Number(env.CLAMAV_PORT ?? 3310) })
    : createAllowAllScanner();
  const worker = new Worker(
    HUB_QUEUE,
    async (job) => {
      const data = job.data as { action?: unknown; assetId?: unknown };
      if (data.action === 'link-patrol') {
        await runHubLinkPatrol({ db: deps.hubDb });
        return;
      }
      if (typeof data.assetId !== 'string') throw new Error('Hub 媒體工作參數錯誤');
      await processHubMediaAsset({ db: deps.hubDb, store, scanner }, { assetId: data.assetId });
    },
    { connection: { url: redisUrl } },
  );
  worker.on('failed', (job, error) => {
    console.error('hub job failed', job?.id, error);
  });
  console.log('hub worker started');
  const patrolTimer = setInterval(() => {
    void runHubLinkPatrol({ db: deps.hubDb }).catch((error) => {
      console.error('hub link patrol failed', error);
    });
  }, 24 * 60 * 60 * 1000);
  return {
    worker,
    async close() {
      clearInterval(patrolTimer);
      await worker.close();
    },
  };
}
