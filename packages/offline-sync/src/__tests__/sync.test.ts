import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  OfflineOutboxDb,
  FieldSyncEngine,
  canSafelyLogout,
  type UploadHttpClient,
} from '../index.js';
import type { InitFieldUploadResponse } from '@comclass/contracts';

function makeBlob(size: number): Blob {
  return new Blob([new Uint8Array(size).fill(1)]);
}

function makeHttp(overrides: Partial<UploadHttpClient> = {}): UploadHttpClient & {
  chunks: Array<{ assetId: string; offset: number; size: number }>;
  inits: number;
} {
  const state = { chunks: [] as Array<{ assetId: string; offset: number; size: number }>, inits: 0 };
  return {
    chunks: state.chunks,
    get inits() { return state.inits; },
    async init(): Promise<InitFieldUploadResponse> {
      state.inits += 1;
      return { assetId: 'asset-1', chunkSize: 512 * 1024, receivedBytes: 0 };
    },
    async sendChunk({ offset, chunk }: { assetId: string; offset: number; chunk: Blob }) {
      state.chunks.push({ assetId: 'asset-1', offset, size: chunk.size });
      return { receivedBytes: offset + chunk.size };
    },
    async finalize() {
      return { assetId: 'asset-1', status: 'scanning' };
    },
    ...overrides,
  } as never;
}

describe('offline-sync outbox + foreground sync', () => {
  let db: OfflineOutboxDb;

  beforeEach(async () => {
    db = new OfflineOutboxDb(`test-outbox-${Date.now()}-${Math.random()}`);
    await db.open();
  });

  it('M4 exit gate scenario: 5 captures enqueued offline then all sent after reconnect', async () => {
    const http = makeHttp();
    const engine = new FieldSyncEngine({ db, http, authToken: () => 'token', maxAttempts: 3 });
    // 離線：authToken 為 null，syncNow 不上傳
    const offlineEngine = new FieldSyncEngine({ db, http, authToken: () => null, maxAttempts: 3 });
    for (let i = 0; i < 5; i++) {
      await offlineEngine.enqueue({
        id: `cap-${i}`,
        sessionId: 's1',
        kind: 'photo',
        blob: makeBlob(300 * 1024),
        mimeType: 'image/jpeg',
        caption: null,
        lat: null,
        lng: null,
        createdAt: 1000 + i,
      });
    }
    expect((await offlineEngine.syncNow()).sent).toBe(0);
    expect(offlineEngine.counter.current.pendingCount).toBe(5);
    expect(canSafelyLogout(offlineEngine.counter.current)).toBe(false);

    // 復網：切回有 token 的引擎，5/5 送達 0 遺失
    const result = await engine.syncNow();
    expect(result).toEqual({ sent: 5, failed: 0 });
    expect(engine.counter.current.pendingCount).toBe(0);
    expect(canSafelyLogout(engine.counter.current)).toBe(true);
    // 每筆素材一次 init（assetId 已記錄則續傳不重 init）
    expect(http.inits).toBe(5);
    expect(await db.pendingCaptures.count()).toBe(0);
  });

  it('resumes from sentBytes after a mid-upload failure', async () => {
    let failOnce = true;
    const sentOffsets: number[] = [];
    const http = makeHttp({
      async sendChunk({ offset, chunk }: { assetId: string; offset: number; chunk: Blob }) {
        sentOffsets.push(offset);
        if (failOnce && offset > 0) {
          failOnce = false;
          throw new Error('network drop');
        }
        return { receivedBytes: offset + chunk.size };
      },
    });
    const engine = new FieldSyncEngine({ db, http, authToken: () => 'token', maxAttempts: 5 });
    await engine.enqueue({
      id: 'big',
      sessionId: 's1',
      kind: 'video',
      blob: makeBlob(1200 * 1024), // 3 chunks
      mimeType: 'video/mp4',
      caption: null,
      lat: null,
      lng: null,
      createdAt: 1,
    });
    const first = await engine.syncNow();
    expect(first.sent).toBe(0);
    expect(first.failed).toBe(1);
    // 第二輪：offset 續傳，不重 init
    const second = await engine.syncNow();
    expect(second).toEqual({ sent: 1, failed: 0 });
    expect(http.inits).toBe(1);
    // 失敗的分片會由同一 offset 重送（伺服器冪等）；成功送達的不跳號
    expect(sentOffsets[0]).toBe(0);
    expect(sentOffsets.at(-1)).toBe(1024 * 1024);
    expect(sentOffsets).toContain(512 * 1024);
  });
});
