import { Pause, Play } from 'lucide-react';
import type { CommunityAttachment } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { StatusPill } from '../ui/Chip.js';
import { COMMUNITY_ATTACHMENT_STATUS_LABELS, formatDuration } from '../../lib/community-labels.js';

/** 波形高度（12 根；currentColor 不另外指定色碼） */
const WAVE_HEIGHTS = [12, 18, 24, 16, 28, 20, 14, 26, 22, 16, 20, 12];

/**
 * 語音留言播放條（M8.2 視覺規格 §3.8）。
 *
 * - 進度同時用文字（已播放秒數／總秒數）與波形呈現，顏色不是唯一線索。
 * - 未通過安全掃描（status !== 'ready'）時不得出現下載或播放。
 */
export function VoicePlayer({
  attachment,
  isPlaying = false,
  playedSeconds = 0,
  onToggle,
}: {
  attachment: CommunityAttachment;
  isPlaying?: boolean;
  playedSeconds?: number;
  onToggle?: (attachment: CommunityAttachment) => void;
}) {
  const totalSeconds = Math.max(1, Math.round((attachment.durationMs ?? 0) / 1000));
  const ready = attachment.status === 'ready';
  const ratio = Math.min(1, Math.max(0, playedSeconds / totalSeconds));

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2.5 rounded-control border border-border-control bg-surface-elevated p-2.5">
      <button
        type="button"
        onClick={() => onToggle?.(attachment)}
        disabled={!ready}
        aria-pressed={isPlaying}
        aria-label={isPlaying ? '暫停語音留言' : '播放語音留言'}
        className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border-control bg-surface-elevated text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        <AppIcon icon={isPlaying ? Pause : Play} className="h-5 w-5" />
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex h-7 items-center gap-1" aria-hidden="true">
          {WAVE_HEIGHTS.map((height, index) => (
            <span
              key={index}
              className="w-1 shrink-0 rounded-full bg-current"
              style={{
                height: `${height}px`,
                opacity: index / WAVE_HEIGHTS.length <= ratio ? 1 : 0.35,
              }}
            />
          ))}
        </div>
        <p className="text-meta text-text-secondary tabular-nums">
          {isPlaying
            ? `播放中… 已播放 ${Math.round(playedSeconds)} 秒／共 ${totalSeconds} 秒`
            : `${formatDuration(attachment.durationMs)}・${COMMUNITY_ATTACHMENT_STATUS_LABELS[attachment.status]}`}
        </p>
      </div>

      {ready ? <StatusPill tone="live">可播放</StatusPill> : <StatusPill tone="neutral">語音處理中…</StatusPill>}
    </div>
  );
}
