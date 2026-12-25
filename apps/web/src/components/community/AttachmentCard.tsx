import { Download } from 'lucide-react';
import type { CommunityAttachment } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { StatusPill } from '../ui/Chip.js';
import { cx } from '../ui/cx.js';
import {
  COMMUNITY_ATTACHMENT_STATUS_LABELS,
  attachmentKindLabel,
  formatAttachmentSize,
} from '../../lib/community-labels.js';

const TONE_BY_STATUS: Record<CommunityAttachment['status'], 'live' | 'warn' | 'neutral'> = {
  pending: 'neutral',
  scanning: 'neutral',
  ready: 'live',
  failed: 'warn',
  quarantined: 'warn',
  deleted: 'neutral',
};

/**
 * 附件卡片（M8.2 視覺規格 §3.9）。
 *
 * - 只有 status === 'ready' 才渲染下載鈕。
 * - quarantined 不顯示檔案內容與預覽。
 */
export function AttachmentCard({
  attachment,
  onDownload,
  className,
  downloadLabel = '下載',
  downloadPrimary = false,
}: {
  attachment: CommunityAttachment;
  onDownload?: (attachment: CommunityAttachment) => void;
  className?: string;
  /** 下載鈕文字（檔案庫用「取得簽名下載」） */
  downloadLabel?: string;
  /** 下載鈕是否為主要動作 */
  downloadPrimary?: boolean;
}) {
  if (attachment.status === 'deleted') return null;
  const ready = attachment.status === 'ready';
  const kind = attachmentKindLabel(attachment.mimeType, attachment.kind);
  const meta = `${kind}・${formatAttachmentSize(attachment.sizeBytes)}`;

  return (
    <div
      className={cx(
        'flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-surface-elevated p-3',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-bold text-text-primary" title={attachment.fileName}>
          {attachment.fileName}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-meta text-text-secondary">
          <span>
            {meta}｜{COMMUNITY_ATTACHMENT_STATUS_LABELS[attachment.status]}
          </span>
          <StatusPill tone={TONE_BY_STATUS[attachment.status]}>
            {attachment.status === 'ready'
              ? '已通過安全掃描・365 天有效'
              : attachment.status === 'scanning' || attachment.status === 'pending'
                ? '安全掃描中…'
                : attachment.status === 'failed'
                  ? '處理失敗'
                  : '未通過安全掃描，已隔離'}
          </StatusPill>
        </p>
      </div>
      {ready ? (
        <button
          type="button"
          onClick={() => onDownload?.(attachment)}
          aria-label={`下載 ${attachment.fileName}`}
          className={
            downloadPrimary
              ? 'inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control bg-role-teacher px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary'
              : 'inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary'
          }
        >
          <AppIcon icon={Download} className="h-5 w-5" />
          {downloadLabel}
        </button>
      ) : null}
    </div>
  );
}
