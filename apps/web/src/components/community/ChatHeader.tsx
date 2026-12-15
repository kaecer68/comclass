import { ArrowLeft, CalendarClock, Megaphone, Pin, Radio } from 'lucide-react';
import type { CommunityGroup } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { closeCountdownOf } from '../../lib/close-countdown.js';
import { COMMUNITY_GROUP_MODE_LABELS } from '../../lib/community-labels.js';
import type { CommunitySocketStatus } from '../../lib/community-socket.js';

/**
 * 對話標題列與教師工具列（M8.2 視覺規格 §3.4）。
 *
 * - 教師工具列只在使用者是教師／行政時渲染（學生的 DOM 裡不存在這些控制項）。
 * - 「返回群組」鈕只給單欄（<lg）行動版使用；桌機雙欄本來就同時顯示群組清單。
 */
export function ChatHeader({
  group,
  canManage,
  onBack,
  onEditCloseAt,
  onStartClass,
  onPublishAnnouncement,
  onToggleMode,
  socketStatus,
}: {
  group: CommunityGroup;
  canManage: boolean;
  onBack?: () => void;
  onEditCloseAt?: () => void;
  onStartClass?: () => void;
  onPublishAnnouncement?: () => void;
  onToggleMode?: () => void;
  socketStatus?: CommunitySocketStatus;
}) {
  const countdown = closeCountdownOf(group.autoCloseAt, group.isClosed);
  const announcementMode = group.mode === 'announcement';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle p-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="返回群組清單"
            className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-control border border-border-control px-3 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary lg:hidden"
          >
            <AppIcon icon={ArrowLeft} className="h-5 w-5" />
            群組
          </button>
        ) : null}
        <h2 className="min-w-0 text-h2 font-bold text-text-primary">{group.name}</h2>
        <Chip>{group.memberCount} 位成員</Chip>
        <StatusPill tone={countdown.tone}>{countdown.text}</StatusPill>
        <StatusPill tone={announcementMode ? 'lock' : 'neutral'}>
          {announcementMode ? COMMUNITY_GROUP_MODE_LABELS.announcement : COMMUNITY_GROUP_MODE_LABELS.discussion}
        </StatusPill>
        {socketStatus === 'reconnecting' ? (
          <StatusPill tone="warn">連線中斷，正在重新連線…</StatusPill>
        ) : null}
      </div>

      {canManage ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onEditCloseAt}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            <AppIcon icon={CalendarClock} className="h-5 w-5" />
            延長／設定關閉時間
          </button>
          <button
            type="button"
            onClick={onStartClass}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-role-teacher px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            <AppIcon icon={Radio} className="h-5 w-5" />
            群組立即開課
          </button>
          <button
            type="button"
            onClick={onPublishAnnouncement}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            <AppIcon icon={Pin} className="h-5 w-5" />
            發布置頂公告
          </button>
          <button
            type="button"
            onClick={onToggleMode}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-surface-panel px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            <AppIcon icon={Megaphone} className="h-5 w-5" />
            {announcementMode ? '恢復討論' : '公告模式'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
