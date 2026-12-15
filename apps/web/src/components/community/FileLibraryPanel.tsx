import type { CommunityAttachment } from '@comclass/contracts';
import { AttachmentCard } from './AttachmentCard.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { StatusPill } from '../ui/Chip.js';

/**
 * 檔案庫頁籤（M8.2 視覺規格 §3.11）。
 *
 * - 只列出 ready 附件；下載鈕走後端短效簽名網址。
 */
export function FileLibraryPanel({
  files,
  loading,
  error,
  hasMore,
  loadingMore,
  onLoadMore,
  onDownload,
  onRetry,
}: {
  files: CommunityAttachment[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onDownload: (attachment: CommunityAttachment) => void;
  onRetry: () => void;
}) {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-h2 font-bold text-text-primary">課程共享檔案與語音庫</h3>
        <StatusPill tone="live">安全掃描＋圖片去 EXIF</StatusPill>
      </div>

      {loading ? <Skeleton rows={3} label="載入檔案庫" /> : null}
      {error ? <ErrorState title="無法載入檔案庫" message={error} onRetry={onRetry} /> : null}

      {!loading && !error && files.length === 0 ? (
        <EmptyState
          title="檔案庫還沒有檔案"
          description="在對話中上傳的檔案與語音，會在通過安全掃描後出現在這裡。"
        />
      ) : null}

      <ul className="grid gap-2">
        {files.map((file) => (
          <li key={file.id}>
            <AttachmentCard
              attachment={file}
              onDownload={onDownload}
              downloadLabel="取得簽名下載"
              downloadPrimary
            />
          </li>
        ))}
      </ul>

      {hasMore ? (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={loadingMore}
          className="inline-flex min-h-12 items-center justify-center gap-2 self-center rounded-control border border-border-control bg-surface-elevated px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loadingMore ? '載入中…' : '載入更多'}
        </button>
      ) : null}
    </div>
  );
}
