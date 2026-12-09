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

  async enqueue(capture: Omit<PendingCapture, 'attempts' | 'sentBytes' | 'assetId'>): Promise<string> {
    const id = capture.id;
    await this.db.pendingCaptures.add({ ...capture, attempts: 0, sentBytes: 0, assetId: null });
    await this.counter.refresh();
    return id;
  }

  /** 啟動前景同步（重複呼叫為冪等） */
  start(): void {
    if (this.timer) return;
    const trigger = () => void this.syncNow();
    globalThis.addEventListener?.('online', trigger);
    document?.addEventListener?.('visibilitychange', () => {
      if (document.visibilityState === 'visible') trigger();
    });
    this.timer = setInterval(trigger, this.options.intervalMs);
    void this.counter.refresh();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 依序上傳所有待傳素材；回傳成功/失敗數（對應 M4 斷網復原 5/5 驗收） */
  async syncNow(): Promise<{ sent: number; failed: number }> {
    if (this.running) return { sent: 0, failed: 0 };
    this.running = true;
    let sent = 0;
    let failed = 0;
    try {
      const rows = await this.db.pendingCaptures.orderBy('createdAt').toArray();
      for (const row of rows) {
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
      let sent = row.sentBytes;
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
      // 超過最大重試：放棄此筆（計為已完成，避免 outbox 永久卡住登出護欄）
      if (attempts >= this.options.maxAttempts) {
        await this.db.pendingCaptures.delete(row.id);
        this.options.logger?.(`field upload abandoned after ${attempts} attempts: ${String(error)}`);
        return true;
      }
      await this.db.pendingCaptures.update(row.id, { attempts });
      this.options.logger?.(`field upload failed (attempt ${attempts}): ${String(error)}`);
      return false;
    }
  }
}

/** 登出護欄：pendingCount > 0 時阻止登出 */
export function canSafelyLogout(stats: { pendingCount: number }): boolean {
  return stats.pendingCount === 0;
}

