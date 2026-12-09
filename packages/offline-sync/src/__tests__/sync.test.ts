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
    async status() {
      return { receivedBytes: 0 };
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

  it('offline navigator: syncNow does not consume attempts', async () => {
    const http = makeHttp();
    const engine = new FieldSyncEngine({ db, http, authToken: () => 'token', maxAttempts: 2 });
    await engine.enqueue({
      id: 'off',
      sessionId: 's1',
      kind: 'photo',
      blob: makeBlob(1024),
      mimeType: 'image/jpeg',
      caption: null,
      lat: null,
      lng: null,
      createdAt: 1,
    });
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
    try {
      for (let i = 0; i < 5; i++) {
        expect(await engine.syncNow()).toEqual({ sent: 0, failed: 0 });
      }
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else delete (globalThis as { navigator?: unknown }).navigator;
    }
    const row = (await db.pendingCaptures.toArray())[0]!;
    expect(row.attempts).toBe(0);
    expect(row.failed).toBe(false);
  });

  it('maxAttempts: marks failed without deleting, retry sends it', async () => {
    let broken = true;
    const http = makeHttp({
      async sendChunk({ offset, chunk }: { assetId: string; offset: number; chunk: Blob }) {
        if (broken) throw new Error('network down');
        return { receivedBytes: offset + chunk.size };
      },
    });
    const engine = new FieldSyncEngine({ db, http, authToken: () => 'token', maxAttempts: 2 });
    await engine.enqueue({
      id: 'stuck',
      sessionId: 's1',
      kind: 'voice',
      blob: makeBlob(1024),
      mimeType: 'audio/webm',
      caption: null,
      lat: null,
      lng: null,
      createdAt: 1,
    });
    await engine.syncNow();
    await engine.syncNow();
    // 超過 maxAttempts：素材仍在（0 遺失），標記 failed
    expect(await db.pendingCaptures.count()).toBe(1);
    expect(engine.counter.current.failedCount).toBe(1);
    expect(engine.counter.current.pendingCount).toBe(0);
    expect(canSafelyLogout(engine.counter.current)).toBe(false);
    // 修復網路後手動重試 → 送達
    broken = false;
    await engine.retryFailed();
    expect(engine.counter.current.failedCount).toBe(0);
    expect(await db.pendingCaptures.count()).toBe(0);
  });

  it('server-authoritative offset: temp store reset resumes from 0', async () => {
    const offsets: number[] = [];
    let firstRound = true;
    const http = makeHttp({
      async status() {
        return { receivedBytes: 0 };
      },
      async sendChunk({ offset, chunk }: { assetId: string; offset: number; chunk: Blob }) {
        offsets.push(offset);
        if (firstRound && offset === 512 * 1024) {
          firstRound = false;
          throw new Error('network drop');
        }
        return { receivedBytes: offset + chunk.size };
      },
    });
    const engine = new FieldSyncEngine({ db, http, authToken: () => 'token', maxAttempts: 3 });
    await engine.enqueue({
      id: 'reset',
      sessionId: 's1',
      kind: 'video',
      blob: makeBlob(1200 * 1024),
      mimeType: 'video/mp4',
      caption: null,
      lat: null,
      lng: null,
      createdAt: 1,
    });
    await engine.syncNow();
    const afterFirst = offsets.length;
    await engine.syncNow();
    // 伺服器暫存已清空（receivedBytes=0）：第二輪由 offset 0 重送，不以本機 max 為準
    expect(offsets.slice(afterFirst)[0]).toBe(0);
    expect(await db.pendingCaptures.count()).toBe(0);
  });

  it('reconciles receivedBytes with server before resuming', async () => {
    const offsets: number[] = [];
    const http = makeHttp({
      async status() {
        return { receivedBytes: 512 * 1024 };
      },
      async sendChunk({ offset, chunk }: { assetId: string; offset: number; chunk: Blob }) {
        offsets.push(offset);
        return { receivedBytes: offset + chunk.size };
      },
    });
    const engine = new FieldSyncEngine({ db, http, authToken: () => 'token', maxAttempts: 3 });
    await engine.enqueue({
      id: 'reconcile',
      sessionId: 's1',
      kind: 'video',
      blob: makeBlob(1200 * 1024),
      mimeType: 'video/mp4',
      caption: null,
      lat: null,
      lng: null,
      createdAt: 1,
    });
    // 先 init 一輪記錄 assetId：讓 sendChunk 在第二塊失敗
    let drop = true;
    const http2 = makeHttp({
      async status() {
        return { receivedBytes: 512 * 1024 };
      },
      async sendChunk({ offset, chunk }: { assetId: string; offset: number; chunk: Blob }) {
        if (drop && offset === 512 * 1024) {
          drop = false;
          throw new Error('network drop');
        }
        offsets.push(offset);
        return { receivedBytes: offset + chunk.size };
      },
    });
    void http;
    const engine2 = new FieldSyncEngine({ db, http: http2, authToken: () => 'token', maxAttempts: 3 });
    void engine;
    await engine2.syncNow();
    const afterFirst = offsets.length;
    await engine2.syncNow();
    // 第二輪向伺服器校正：伺服器已有 512KB，續傳直接由 512KB 起送（不重送 offset 0）
    expect(offsets.slice(afterFirst)[0]).toBe(512 * 1024);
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
