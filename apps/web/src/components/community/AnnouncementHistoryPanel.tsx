import type { CommunityMessage } from '@comclass/contracts';
import { Chip } from '../ui/Chip.js';
import { EmptyState } from '../ui/StateViews.js';
import { cx } from '../ui/cx.js';

/**
 * 歷史公告頁籤（M8.2 視覺規格 §3.12）。
 *
 * - 最新一則標「目前置頂」；其餘用一般底色。
 */
export function AnnouncementHistoryPanel({
  announcements,
  pinnedAnnouncementId,
}: {
  announcements: CommunityMessage[];
  pinnedAnnouncementId?: string | null;
}) {
  if (announcements.length === 0) {
    return (
      <EmptyState
        title="目前尚無教師公告"
        description="教師發布公告後會顯示在這裡，也會置頂在對話上方。"
      />
    );
  }

  return (
    <ul className="grid gap-2">
      {announcements.map((announcement, index) => {
        const pinned = announcement.id === pinnedAnnouncementId || index === 0;
        return (
          <li
            key={announcement.id}
            className={cx(
              'min-w-0 rounded-tile border p-3',
              pinned
                ? 'border-accent-lock-strong/30 bg-accent-lock-bg'
                : 'border-border-subtle bg-surface-canvas',
            )}
          >
            <p className="text-body text-text-primary">{announcement.content}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2">
              <Chip>{announcement.senderDisplayName}</Chip>
              <span className="text-meta text-text-secondary tabular-nums">
                {new Date(announcement.createdAt).toLocaleString('zh-TW', {
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })}
              </span>
              {pinned ? <Chip>目前置頂</Chip> : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
