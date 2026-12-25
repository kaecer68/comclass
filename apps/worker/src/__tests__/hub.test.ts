import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  HUB_LINK_BROKEN_AFTER_MS,
  nextLinkStatus,
  processHubMediaAsset,
  runHubLinkPatrol,
  startHubWorker,
  type HubWorkerDb,
} from '../hub.js';

function fakeDb(asset: Record<string, unknown>, rows: Record<string, unknown>[] = []) {
  const updates: Array<{ sql: string; params: unknown[] }> = [];
  const db: HubWorkerDb = {
    async query(sql, params = []) {
      if (sql.startsWith('SELECT * FROM hub_media_assets')) return { rows: [asset] };
      if (sql.startsWith('SELECT v.id')) return { rows };
      updates.push({ sql, params });
      return { rows: [] };
    },
  };
  return { db, updates };
}

function fakeStore(initial: Record<string, Uint8Array>) {
  const objects = new Map(Object.entries(initial));
  const deleted: string[] = [];
  const store = {
    async getObject(key: string) {
      const found = objects.get(key);
      if (!found) throw new Error('missing');
      return found;
    },
    async putObject(input: { key: string; body: Uint8Array }) {
      objects.set(input.key, input.body);
    },
    async deleteObject(key: string) {
      deleted.push(key);
      objects.delete(key);
    },
    async listKeys() {
      return [...objects.keys()];
    },
  };
  return { store, objects, deleted };
}

describe('M9 Worker Hub：媒體 ClamAV／EXIF／刪原鍵與 48 小時斷鏈', () => {
  it('乾淨圖片掃描後去 EXIF、寫入 clean_key、刪除 original_key', async () => {
    const png = await sharp({
      create: { width: 16, height: 12, channels: 3, background: { r: 200, g: 200, b: 200 } },
    })
      .jpeg()
      .toBuffer();
    const assetId = randomUUID();
    const { db, updates } = fakeDb({
      id: assetId,
      version_id: randomUUID(),
      asset_type: 'mindmap_image',
      original_key: 'hub-media/orig.jpg',
      mime_type: 'image/jpeg',
      scan_status: 'pending',
      deleted_at: null,
    });
    const { store, deleted } = fakeStore({ 'hub-media/orig.jpg': png });
    const result = await processHubMediaAsset(
      { db, store, scanner: { scan: async () => ({ clean: true, reason: null, scanner: 'clamav' }) } },
      { assetId },
    );
    expect(result).toBe('ready');
    expect(deleted).toContain('hub-media/orig.jpg');
    const readyUpdate = updates.find((u) => u.sql.includes("scan_status = 'ready'"));
    expect(readyUpdate).toBeTruthy();
    expect(readyUpdate?.params[2]).toBe(true);
    expect(String(readyUpdate?.sql)).toContain('original_key = NULL');
  });

  it('ClamAV 判定惡意時隔離且不寫 clean_key', async () => {
    const assetId = randomUUID();
    const { db, updates } = fakeDb({
      id: assetId,
      version_id: randomUUID(),
      asset_type: 'audio_overview',
      original_key: 'hub-media/bad.mp3',
      mime_type: 'audio/mpeg',
      scan_status: 'pending',
      deleted_at: null,
    });
    const { store } = fakeStore({ 'hub-media/bad.mp3': new Uint8Array([1, 2, 3]) });
    const result = await processHubMediaAsset(
      { db, store, scanner: { scan: async () => ({ clean: false, reason: 'EICAR', scanner: 'clamav' }) } },
      { assetId },
    );
    expect(result).toBe('quarantined');
    expect(updates.some((u) => u.sql.includes("scan_status = 'quarantined'"))).toBe(true);
    expect(updates.some((u) => u.sql.includes("scan_status = 'ready'"))).toBe(false);
  });

  it('外部連結連續失敗 48 小時後標 broken，成功後恢復 healthy', async () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    const old = new Date(now.getTime() - HUB_LINK_BROKEN_AFTER_MS - 60_000);
    expect(
      nextLinkStatus({
        ok: false,
        previousStatus: 'degraded',
        previousCheckedAt: old,
        previousFailureSince: null,
        now,
      }).linkStatus,
    ).toBe('broken');

    const row = {
      id: randomUUID(),
      embed_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      embed_provider: 'youtube',
      link_status: 'degraded',
      link_checked_at: old,
      link_failure_since: null,
    };
    const updates: Array<{ sql: string; params: unknown[] }> = [];
    const db: HubWorkerDb = {
      async query(sql, params = []) {
        if (sql.includes('SELECT v.id')) return { rows: [row] };
        updates.push({ sql, params });
        return { rows: [] };
      },
    };
    const brokenSummary = await runHubLinkPatrol({
      db,
      now,
      fetchImpl: (async () => ({ ok: false, status: 500 }) as Response) as unknown as typeof fetch,
    });
    expect(brokenSummary.broken).toBe(1);
    expect(updates.at(-1)?.params[1]).toBe('broken');

    updates.length = 0;
    const healthySummary = await runHubLinkPatrol({
      db,
      now,
      fetchImpl: (async () => ({ ok: true, status: 200 }) as Response) as unknown as typeof fetch,
    });
    expect(healthySummary.healthy).toBe(1);
    expect(updates.at(-1)?.params[1]).toBe('healthy');
  });

  it('production 無 CLAMAV_HOST 時 Hub worker fail-fast', async () => {
    await expect(
      startHubWorker({
        hubDb: { async query() { return { rows: [] }; } },
        env: { NODE_ENV: 'production', REDIS_URL: 'redis://127.0.0.1:6379' },
      }),
    ).rejects.toThrow(/CLAMAV_HOST/);
  });
});
