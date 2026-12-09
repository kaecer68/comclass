import type {
  InitFieldUploadInput,
  InitFieldUploadResponse,
} from '@comclass/contracts';
import {
  OfflineOutboxDb,
  OutboxCounter,
  mimeTypeForKind,
  type PendingCapture,
} from './index.js';

export interface UploadHttpClient {
  init(
    input: InitFieldUploadInput,
  ): Promise<InitFieldUploadResponse>;
  sendChunk(input: {
    assetId: string;
    offset: number;
    chunk: Blob;
  }): Promise<{ receivedBytes: number }>;
  finalize(input: { assetId: string }): Promise<{ assetId: string; status: string }>;
  /** 續傳前向伺服器校正已收位元組（伺服器重啟／分片遺失時以伺服器為準） */
  status(input: { assetId: string }): Promise<{ receivedBytes: number }>;
}

export interface SyncEngineOptions {
  db?: OfflineOutboxDb;
  http: UploadHttpClient;
  authToken: () => string | null;
  /** 前景機會式同步觸發間隔（毫秒） */
  intervalMs?: number;
  maxAttempts?: number;
  now?: () => number;
  logger?: (message: string) => void;
}

const DEFAULT_INTERVAL_MS = 15_000;

/**
 * 前景機會式同步引擎：online / visibilitychange / interval 觸發，
 * 依建立時間逐一上傳 outbox；單筆失敗不重試整輪，等待下一輪（指數退避由 attempts 控制）。
 */
export class FieldSyncEngine {
  readonly counter: OutboxCounter;
  private readonly db: OfflineOutboxDb;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private readonly options: Required<Omit<SyncEngineOptions, 'db' | 'logger'>> & {
    logger?: (message: string) => void;
  };

  constructor(options: SyncEngineOptions) {
    this.db = options.db ?? new OfflineOutboxDb();
    this.counter = new OutboxCounter(this.db);
    this.options = {
      http: options.http,
      authToken: options.authToken,
      intervalMs: options.intervalMs ?? DEFAULT_INTERVAL_MS,
      maxAttempts: options.maxAttempts ?? 8,
      now: options.now ?? (() => Date.now()),
      logger: options.logger,
    };
  }

  async enqueue(capture: Omit<PendingCapture, 'attempts' | 'sentBytes' | 'assetId' | 'failed'>): Promise<string> {
    const id = capture.id;
    await this.db.pendingCaptures.add({
      ...capture,
      attempts: 0,
      sentBytes: 0,
      assetId: null,
      failed: false,
    });
    await this.counter.refresh();
    return id;
  }

  private readonly onlineHandler = () => void this.syncNow();
  private readonly visibilityHandler = () => {
    if (document.visibilityState === 'visible') void this.syncNow();
  };

  /** 啟動前景同步（重複呼叫為冪等） */
  start(): void {
    if (this.timer) return;
    globalThis.addEventListener?.('online', this.onlineHandler);
    document?.addEventListener?.('visibilitychange', this.visibilityHandler);
    this.timer = setInterval(() => void this.syncNow(), this.options.intervalMs);
    void this.counter.refresh();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    globalThis.removeEventListener?.('online', this.onlineHandler);
    document?.removeEventListener?.('visibilitychange', this.visibilityHandler);
  }

  /** 使用者手動重試：清除 failed 標記與重試計數（不刪素材） */
  async retryFailed(): Promise<void> {
    const rows = await this.db.pendingCaptures.toArray();
    for (const row of rows) {
      if (row.failed) {
        await this.db.pendingCaptures.update(row.id, { failed: false, attempts: 0 });
      }
    }
    await this.counter.refresh();
    await this.syncNow();
  }

  /** 使用者明確捨棄失敗素材（唯一刪除路徑：需人為決定） */
  async discardFailed(): Promise<void> {
    const rows = await this.db.pendingCaptures.toArray();
    for (const row of rows) {
      if (row.failed) await this.db.pendingCaptures.delete(row.id);
    }
    await this.counter.refresh();
  }

  /** 依序上傳所有待傳素材；回傳成功/失敗數（對應 M4 斷網復原 5/5 驗收） */
  async syncNow(): Promise<{ sent: number; failed: number }> {
    if (this.running) return { sent: 0, failed: 0 };
    // 離線期間不消耗重試次數：僅在真正可達網時才嘗試
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { sent: 0, failed: 0 };
    }
    this.running = true;
    let sent = 0;
    let failed = 0;
    try {
      const rows = await this.db.pendingCaptures.orderBy('createdAt').toArray();
      for (const row of rows) {
        if (row.failed) continue;
        const ok = await this.uploadOne(row);
        if (ok) sent += 1;
        else failed += 1;
      }
    } finally {
      this.running = false;
      await this.counter.refresh();
    }
    return { sent, failed };
  }

  /** 512KB 分片續傳：sentBytes 之後的區塊重送，已送達分片伺服器端冪等 */
  private async uploadOne(row: PendingCapture): Promise<boolean> {
    if (!this.options.authToken()) return false;
    try {
      let assetId = row.assetId;
      let chunkSize = 512 * 1024;
      let sent0 = row.sentBytes;
      if (assetId) {
        // 伺服器為準：暫存被清空／重來時由伺服器進度重新起送
        const status = await this.options.http.status({ assetId });
        sent0 = status.receivedBytes;
        if (sent0 !== row.sentBytes) {
          await this.db.pendingCaptures.update(row.id, { sentBytes: sent0 });
        }
      }
      if (!assetId) {
        const init = await this.options.http.init({
          sessionId: row.sessionId,
          mimeType: row.mimeType || mimeTypeForKind(row.kind),
          totalBytes: row.blob.size,
          ...(row.caption ? { caption: row.caption } : {}),
          ...(row.lat !== null && row.lng !== null ? { lat: row.lat, lng: row.lng } : {}),
        });
        assetId = init.assetId;
        chunkSize = init.chunkSize;
        await this.db.pendingCaptures.update(row.id, { assetId });
      }
      const buffer = await row.blob.arrayBuffer();
      let sent = sent0;
      while (sent < buffer.byteLength) {
        const chunk = new Blob([buffer.slice(sent, sent + chunkSize)]);
        const result = await this.options.http.sendChunk({ assetId: assetId!, offset: sent, chunk });
        sent = Math.max(result.receivedBytes, sent + chunk.size);
        await this.db.pendingCaptures.update(row.id, { sentBytes: sent });
      }
      await this.options.http.finalize({ assetId: assetId! });
      await this.db.pendingCaptures.delete(row.id);
      return true;
    } catch (error) {
      const attempts = row.attempts + 1;
      // 超過最大重試：標記失敗保留素材（0 遺失），由使用者手動重試或明確捨棄
      if (attempts >= this.options.maxAttempts) {
        await this.db.pendingCaptures.update(row.id, { failed: true, attempts });
        this.options.logger?.(`field upload marked failed after ${attempts} attempts: ${String(error)}`);
        return false;
      }
      await this.db.pendingCaptures.update(row.id, { attempts });
      this.options.logger?.(`field upload failed (attempt ${attempts}): ${String(error)}`);
      return false;
    }
  }
}

/** 登出護欄：尚有未傳或失敗素材時阻止登出（失敗需使用者重試或明確捨棄） */
export function canSafelyLogout(stats: { pendingCount: number; failedCount: number }): boolean {
  return stats.pendingCount === 0 && stats.failedCount === 0;
}

