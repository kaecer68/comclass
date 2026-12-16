import { Download, RotateCcw } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { formatFileSize } from '../../lib/assignment-labels.js';
import { PORTFOLIO_FILE_SIZE_LIMIT_BYTES } from '../../lib/learning-blocks-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { StatusPill } from '../ui/Chip.js';

export type ExportPanelStatus = 'idle' | 'pending' | 'processing' | 'ready' | 'failed';

/** 匯出狀態與下載（成果報告與紙本複習卷共用）。 */
export function ExportStatusPanel({
  status,
  fileSizeBytes,
  within4mbLimit,
  showFourMbCheck = false,
  onDownload,
  onRetry,
  downloadBusy = false,
  downloadLabel = '下載成果報告（PDF）',
  readyLabel = '成果報告已準備好 ✓',
  failedLabel = '成果報告產生失敗，請再試一次',
}: {
  status: ExportPanelStatus;
  fileSizeBytes?: number | null;
  within4mbLimit?: boolean | null;
  showFourMbCheck?: boolean;
  onDownload?: () => void;
  onRetry?: () => void;
  downloadBusy?: boolean;
  downloadLabel?: string;
  readyLabel?: string;
  failedLabel?: string;
}) {
  const busy = status === 'pending' || status === 'processing';
  return (
    <div className="grid min-w-0 gap-2">
      {showFourMbCheck &&
      typeof fileSizeBytes === 'number' &&
      typeof within4mbLimit === 'boolean' ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {within4mbLimit ? (
            <StatusPill tone="live">
              檔案大小 {formatFileSize(fileSizeBytes)}（符合上傳 4 MB 限制 ✓）
            </StatusPill>
          ) : (
            <StatusPill tone="lock">
              檔案大小 {formatFileSize(fileSizeBytes)}（超過 4 MB 上限）
            </StatusPill>
          )}
        </div>
      ) : null}
      {showFourMbCheck && within4mbLimit === false ? (
        <p className="break-words text-body text-text-secondary">
          學校學習歷程平台的上限是 4 MB。建議減少照片張數或壓縮後再彙整；這個檔案仍然可以下載。
        </p>
      ) : null}
      <div aria-live="polite" aria-busy={busy || undefined} className="min-w-0">
        {busy ? (
          <p className="break-words text-body text-text-primary">彙整中…</p>
        ) : status === 'ready' ? (
          <StatusPill tone="live">{readyLabel}</StatusPill>
        ) : null}
      </div>
      {status === 'ready' && onDownload ? (
        <div className="flex min-w-0 flex-wrap gap-2">
          {!showFourMbCheck && typeof fileSizeBytes === 'number' ? (
            <p className="self-center text-meta tabular-nums text-text-secondary">
              檔案大小 {formatFileSize(fileSizeBytes)}
            </p>
          ) : null}
          <AppButton
            variant="secondary"
            icon={<AppIcon icon={Download} />}
            loading={downloadBusy}
            onClick={onDownload}
          >
            {downloadLabel}
          </AppButton>
        </div>
      ) : null}
      {status === 'failed' ? (
        <div
          role="alert"
          className="flex min-w-0 flex-wrap items-center gap-2 rounded-tile border border-border-subtle bg-surface-elevated p-3"
        >
          <p className="min-w-0 flex-1 break-words text-body font-semibold text-text-primary">
            {failedLabel}
          </p>
          {onRetry ? (
            <AppButton variant="outline" icon={<AppIcon icon={RotateCcw} />} onClick={onRetry}>
              再試一次
            </AppButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** 4 MB 常數僅供引用，避免前端另寫數字。 */
export const FOUR_MB_BYTES = PORTFOLIO_FILE_SIZE_LIMIT_BYTES;
