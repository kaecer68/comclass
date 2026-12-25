import { Pin } from 'lucide-react';
import type {
  CommunityAnnouncementPreview,
  CommunityMessage,
  CommunityPin,
} from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { StatusPill } from '../ui/Chip.js';

/**
 * 置頂堆疊（M8.2 視覺規格 §3.6）。
 *
 * - 教師置頂公告橫幅（bg-accent-lock-bg）。
 * - 置頂留言待處理條：教師可撤銷任何人的置頂，學生只能自撤。
 * - 教師公告已在上方橫幅呈現，不列入「置頂留言待處理」（避免重複與錯誤的「等待教師處理」）。
 * - 兩條都不存在時整區不渲染。
 */
export function PinnedStack({
  pinnedAnnouncement,
  pins,
  messages,
  currentUserId,
  canManage,
  onRevoke,
  onShowAnnouncements,
}: {
  pinnedAnnouncement: CommunityAnnouncementPreview | null;
  pins: CommunityPin[];
  messages: CommunityMessage[];
  currentUserId: string | null;
  canManage: boolean;
  onRevoke?: (pin: CommunityPin) => void;
  onShowAnnouncements?: () => void;
}) {
  const messageById = new Map(messages.map((message) => [message.id, message]));
  const attachmentById = new Map(
    messages.flatMap((message) => message.attachments.map((attachment) => [attachment.id, attachment] as const)),
  );

  /**
   * 教師公告本身就是置頂（伺服器會為公告建立一筆置頂），
   * 不得同時出現在「置頂留言待處理」，否則會重複渲染，
   * 學生端還會看到「等待教師處理」這種不該出現的字樣。
   */
  const announcementIds = new Set<string>();
  for (const message of messages) {
    if (message.kind === 'announcement') announcementIds.add(message.id);
  }
  if (pinnedAnnouncement) announcementIds.add(pinnedAnnouncement.id);
  const pendingPins = pins.filter(
    (pin) =>
      !(
        pin.targetType === 'message' &&
        pin.targetMessageId &&
        announcementIds.has(pin.targetMessageId)
      ),
  );

  if (!pinnedAnnouncement && pendingPins.length === 0) return null;

  return (
    <div className="grid gap-2">
      {pinnedAnnouncement ? (
        <section
          role="region"
          aria-label="置頂公告"
          className="flex flex-wrap items-start justify-between gap-3 rounded-tile border border-accent-lock-strong/30 bg-accent-lock-bg p-3"
        >
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-body font-bold text-text-primary">
              <AppIcon icon={Pin} className="h-4 w-4" />
              教師置頂公告
            </p>
            <p className="mt-1 line-clamp-2 text-body text-text-primary">
              {pinnedAnnouncement.content}
            </p>
          </div>
          <button
            type="button"
            onClick={onShowAnnouncements}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-surface-elevated px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            全部公告
          </button>
        </section>
      ) : null}

      {pendingPins.length > 0 ? (
        <section
          role="region"
          aria-label="待處理置頂留言"
          className="rounded-tile border border-role-student/25 bg-tag-sky-bg p-3"
        >
          <p className="text-body font-bold text-text-primary">
            置頂留言待處理（{pendingPins.length} 則）
          </p>
          <p className="mt-1 text-meta text-text-secondary">教師撤銷即代表已看到並處理</p>
          <ul className="mt-2 grid gap-2">
            {pendingPins.map((pin) => {
              const message = pin.targetMessageId ? messageById.get(pin.targetMessageId) : undefined;
              const attachment = pin.targetAttachmentId
                ? attachmentById.get(pin.targetAttachmentId)
                : undefined;
              const content = message?.content ?? attachment?.fileName ?? '（內容已移除）';
              const sender = message?.senderDisplayName ?? attachment?.uploaderDisplayName ?? '未知';
              const isMine = Boolean(currentUserId) && pin.pinnedByUserId === currentUserId;
              return (
                <li
                  key={pin.id}
                  className="flex flex-wrap items-start justify-between gap-2 border-t border-dashed border-border-subtle pt-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-body font-bold text-text-primary">{sender}</p>
                    <p className="line-clamp-2 text-body text-text-secondary">{content}</p>
                    <p className="mt-1 text-meta text-text-secondary">由 {pin.pinnedByDisplayName} 置頂</p>
                  </div>
                  {canManage ? (
                    <button
                      type="button"
                      onClick={() => onRevoke?.(pin)}
                      aria-label="已處理並撤銷置頂"
                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    >
                      已處理並撤銷置頂
                    </button>
                  ) : isMine ? (
                    <button
                      type="button"
                      onClick={() => onRevoke?.(pin)}
                      aria-label="撤銷置頂"
                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    >
                      撤銷置頂
                    </button>
                  ) : (
                    <StatusPill tone="neutral">等待教師處理</StatusPill>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
