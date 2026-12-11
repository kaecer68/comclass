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
 */
export class HlsObjectCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<VideoObject | null>>();
  private totalBytes = 0;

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

    const load = (async () => {
      const object = await loader();
      if (object && object.body.byteLength <= this.maxObjectBytes) {
        this.set(key, object);
      }
      return object;
    })().finally(() => {
      this.inflight.delete(key);
    });

    this.inflight.set(key, load);
    return load;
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
