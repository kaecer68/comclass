import Dexie, { type EntityTable } from 'dexie';
import type { FieldAssetItem } from '@comclass/contracts';

export type FieldCaptureKind = 'photo' | 'video' | 'voice' | 'note';

export interface PendingCapture {
  id: string;
  sessionId: string;
  kind: FieldCaptureKind;
  blob: Blob;
  mimeType: string;
  caption: string | null;
  lat: number | null;
  lng: number | null;
  createdAt: number;
  attempts: number;
  /** 已送達伺服器的位元組（分片續傳游標） */
  sentBytes: number;
  assetId: string | null;
  /** 重試耗盡後標記失敗：不自動刪除，等待使用者手動重試或明確捨棄（0 遺失） */
  failed: boolean;
}

export class OfflineOutboxDb extends Dexie {
  pendingCaptures!: EntityTable<PendingCapture, 'id'>;

  constructor(name = 'comclass-offline-outbox') {
    super(name);
    this.version(1).stores({
      // 依 sessionId 索引以便離線時依課堂歸屬檢視
      pendingCaptures: 'id, sessionId, createdAt',
    });
  }
}

export interface OutboxStats {
  pendingCount: number;
  failedCount: number;
  oldestPendingAtMs: number | null;
}

/** pendingCount 訂閱：供登出護欄與燈號 UI 使用 */
export class OutboxCounter {
  private listeners = new Set<(stats: OutboxStats) => void>();
  private stats: OutboxStats = { pendingCount: 0, failedCount: 0, oldestPendingAtMs: null };

  constructor(private readonly db: OfflineOutboxDb) {}

  async refresh(): Promise<OutboxStats> {
    const rows = await this.db.pendingCaptures.orderBy('createdAt').toArray();
    this.stats = {
      pendingCount: rows.filter((row) => !row.failed).length,
      failedCount: rows.filter((row) => row.failed).length,
      oldestPendingAtMs: rows[0]?.createdAt ?? null,
    };
    for (const listener of this.listeners) listener(this.stats);
    return this.stats;
  }

  subscribe(listener: (stats: OutboxStats) => void): () => void {
    this.listeners.add(listener);
    listener(this.stats);
    return () => this.listeners.delete(listener);
  }

  get current(): OutboxStats {
    return this.stats;
  }
}

export function mimeTypeForKind(kind: FieldCaptureKind): string {
  switch (kind) {
    case 'photo':
      return 'image/jpeg';
    case 'video':
      return 'video/mp4';
    case 'voice':
      return 'audio/webm';
    default:
      return 'text/plain';
  }
}

export type { FieldAssetItem };

export * from './sync.js';
