import type { VideoObject } from './storage.js';

const DEFAULT_MAX_BYTES = 128 * 1024 * 1024;
const DEFAULT_MAX_OBJECT_BYTES = 8 * 1024 * 1024;

interface CacheEntry {
  object: VideoObject;
  bytes: number;
}

/**
 * HLS 物件快取：只快取 immutable 的 HLS manifest／segment。
 * 呼叫端必須先完成錄影狀態與權限檢查，撤回後才不會從快取供應。
 *
 * 每個 API replica 各自持有獨立的記憶體快取；deleteByPrefix 只清除本副本。
 * 跨副本仍需等待 TTL、replica 重啟，或改接外部共用快取。
 */
export class HlsObjectCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<VideoObject | null>>();
  private totalBytes = 0;
  private purgeEpoch = 0;

  constructor(
    private readonly maxBytes = DEFAULT_MAX_BYTES,
    private readonly maxObjectBytes = DEFAULT_MAX_OBJECT_BYTES,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  async get(key: string, loader: () => Promise<VideoObject | null>): Promise<VideoObject | null> {
    const hit = this.entries.get(key);
    if (hit) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.object;
    }

    const pending = this.inflight.get(key);
    if (pending) return pending;

    // 若載入期間發生 purge，載入結果不再寫回快取，避免撤回後又留下舊 bytes。
    const epoch = this.purgeEpoch;
    const load = (async () => {
      const object = await loader();
      if (object && object.body.byteLength <= this.maxObjectBytes && epoch === this.purgeEpoch) {
        this.set(key, object);
      }
      return object;
    })().finally(() => {
      this.inflight.delete(key);
    });

    this.inflight.set(key, load);
    return load;
  }

  /**
   * 清除指定前綴的快取項目，回傳移除數量。
   * 撤回錄影後主動呼叫，避免已撤權的 bytes 留在記憶體直到被淘汰。
   */
  deleteByPrefix(prefix: string): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (!key.startsWith(prefix)) continue;
      this.entries.delete(key);
      this.totalBytes -= entry.bytes;
      removed += 1;
    }
    // 即使目前沒有命中項目，也要攔住 purge 當下仍在載入的請求。
    this.purgeEpoch += 1;
    return removed;
  }

  private set(key: string, object: VideoObject): void {
    const bytes = object.body.byteLength;
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      this.entries.delete(key);
    }
    this.entries.set(key, { object, bytes });
    this.totalBytes += bytes;

    while (this.totalBytes > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) this.totalBytes -= oldest.bytes;
    }
  }
}
