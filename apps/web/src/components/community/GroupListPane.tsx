import { ArrowDown, ArrowUp, Search, StickyNote } from 'lucide-react';
import type { CommunityGroup } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { CountBadge, StatusPill } from '../ui/Chip.js';
import { cx } from '../ui/cx.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { PALETTE_CLASSES, isPaletteKey } from '../../lib/palette.js';
import { closeCountdownOf } from '../../lib/close-countdown.js';
import {
  COMMUNITY_DELETED_PREVIEW_TEXT,
  COMMUNITY_GROUP_FILTERS,
  COMMUNITY_GROUP_MODE_LABELS,
  communityGroupFilterOf,
} from '../../lib/community-labels.js';

export type CommunityGroupFilter = 'all' | 'class' | 'custom';

export interface GroupListPaneProps {
  groups: CommunityGroup[];
  activeGroupId: string | null;
  filter: CommunityGroupFilter;
  search: string;
  loading: boolean;
  error: string | null;
  onFilterChange: (filter: CommunityGroupFilter) => void;
  onSearchChange: (value: string) => void;
  onSelect: (group: CommunityGroup) => void;
  onMoveUp: (group: CommunityGroup) => void;
  onMoveDown: (group: CommunityGroup) => void;
  onTag: (group: CommunityGroup) => void;
  onRetry: () => void;
  /** 教師可前往課堂管理 */
  canManageClasses?: boolean;
  onGoToClasses?: () => void;
}

/**
 * 群組清單欄（M8.2 視覺規格 §3.3）。
 *
 * - 搜尋比對群組名稱與「自己的」便利貼文字（不搜訊息內容）。
 * - 排序與標籤是個人設定，寫回後端（不是只做前端排序）。
 */
export function GroupListPane({
  groups,
  activeGroupId,
  filter,
  search,
  loading,
  error,
  onFilterChange,
  onSearchChange,
  onSelect,
  onMoveUp,
  onMoveDown,
  onTag,
  onRetry,
  canManageClasses = false,
  onGoToClasses,
}: GroupListPaneProps) {
  const term = search.trim().toLowerCase();
  const visible = groups.filter((group) => {
    if (filter !== 'all' && communityGroupFilterOf(group.kind) !== filter) return false;
    if (!term) return true;
    const sticky = group.prefs?.stickyNoteText ?? '';
    return (
      group.name.toLowerCase().includes(term) || sticky.toLowerCase().includes(term)
    );
  });

  return (
    <aside aria-label="群組清單" className="flex min-w-0 flex-col gap-3">
      <label className="sr-only" htmlFor="community-group-search">
        搜尋群組
      </label>
      <input
        id="community-group-search"
        type="search"
        aria-label="搜尋群組"
        placeholder="搜尋班級、小組或個人標籤"
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
        className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
      />

      <div role="group" aria-label="篩選群組類型" className="flex flex-wrap gap-2">
        {COMMUNITY_GROUP_FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={filter === item.key}
            onClick={() => onFilterChange(item.key)}
            className={cx(
              'inline-flex min-h-12 items-center gap-1.5 rounded-full border px-4 text-body font-semibold',
              'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
              filter === item.key
                ? 'border-role-teacher bg-surface-elevated text-role-teacher-strong'
                : 'border-border-subtle bg-surface-panel text-text-secondary',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? <Skeleton rows={4} label="載入群組清單" /> : null}

      {error ? <ErrorState title="無法載入交流群組" message={error} onRetry={onRetry} /> : null}

      {!loading && !error && visible.length === 0 ? (
        groups.length === 0 ? (
          <EmptyState
            title="還沒有交流群組"
            description="上完課後會自動建立該課的交流群組。"
            icon={<AppIcon icon={Search} className="h-7 w-7" />}
            action={
              canManageClasses && onGoToClasses ? (
                <button
                  type="button"
                  onClick={onGoToClasses}
                  className="inline-flex min-h-12 items-center gap-2 rounded-control border border-border-control px-5 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  前往課堂管理
                </button>
              ) : null
            }
          />
        ) : (
          <EmptyState
            title="沒有符合條件的群組"
            description="調整搜尋字詞或篩選條件後再試一次。"
            icon={<AppIcon icon={Search} className="h-7 w-7" />}
            action={
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  onFilterChange('all');
                }}
                className="inline-flex min-h-12 items-center gap-2 rounded-control border border-border-control px-5 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                清除篩選
              </button>
            }
          />
        )
      ) : null}

      <ul className="grid gap-2">
        {visible.map((group, index) => {
          const countdown = closeCountdownOf(group.autoCloseAt, group.isClosed);
          const stickyText = group.prefs?.stickyNoteText ?? '';
          const stickyColor = isPaletteKey(group.prefs?.stickyNoteColor)
            ? group.prefs.stickyNoteColor
            : null;
          const isActive = group.id === activeGroupId;
          const preview =
            group.lastMessage?.content ??
            (group.lastMessage ? COMMUNITY_DELETED_PREVIEW_TEXT : '還沒有訊息');
          return (
            <li
              key={group.id}
              className={cx(
                'min-w-0 rounded-tile border p-3',
                isActive
                  ? 'border-role-teacher bg-role-teacher-soft'
                  : 'border-border-subtle bg-surface-canvas',
              )}
            >
              <button
                type="button"
                aria-current={isActive ? 'true' : undefined}
                onClick={() => onSelect(group)}
                className="flex min-h-12 w-full min-w-0 flex-col gap-1.5 rounded-control text-left focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-name font-bold text-text-primary">
                    {group.name}
                  </span>
                  <CountBadge count={group.unreadCount} />
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusPill tone={countdown.tone}>{countdown.text}</StatusPill>
                  {group.mode === 'announcement' ? (
                    <StatusPill tone="lock">{COMMUNITY_GROUP_MODE_LABELS.announcement}</StatusPill>
                  ) : null}
                  {stickyText ? (
                    <span
                      className={cx(
                        'inline-flex max-w-[12rem] items-center truncate rounded-full border px-2.5 py-1 text-meta font-semibold',
                        stickyColor ? PALETTE_CLASSES[stickyColor] : 'bg-surface-panel text-text-secondary',
                      )}
                      title={stickyText}
                    >
                      {stickyText}
                    </span>
                  ) : null}
                </span>
                <span className="truncate text-body text-text-secondary" title={preview}>
                  {preview}
                </span>
              </button>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-border-subtle pt-2">
                <span className="text-meta text-text-secondary">我的排序與標籤</span>
                <span className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onMoveUp(group)}
                    disabled={index === 0}
                    aria-label={`將 ${group.name} 上移`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-control border border-border-control bg-surface-canvas text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <AppIcon icon={ArrowUp} className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveDown(group)}
                    disabled={index === visible.length - 1}
                    aria-label={`將 ${group.name} 下移`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-control border border-border-control bg-surface-canvas text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <AppIcon icon={ArrowDown} className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onTag(group)}
                    aria-label={`設定 ${group.name} 個人標籤`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-control border border-border-control bg-surface-canvas px-3 text-meta font-bold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    <AppIcon icon={StickyNote} className="h-4 w-4" />
                    標籤
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="text-meta text-text-secondary">
        個人排序與彩色標籤僅自己可見；不提供已讀名單。
      </p>
    </aside>
  );
}
