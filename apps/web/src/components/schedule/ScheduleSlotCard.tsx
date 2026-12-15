import type { WeekScheduleItem } from '@comclass/contracts';
import { PALETTE_CLASSES, PALETTE_TINT_CLASS, isPaletteKey } from '../../lib/palette.js';
import { cx } from '../ui/cx.js';
import { sessionTypeLabelOf, sessionTypeTextOf } from '../../lib/schedule-labels.js';
import { AppIcon } from '../AppIcon.js';

/**
 * 課表課程卡（M7.8 R3 視覺規格 §4.3）。
 *
 * - 顏色來自個人偏好（courseColorKey），不代表上課類型。
 * - 上課類型一律「圖示 ＋ 文字」。
 * - compact（單日清單）模式下不重複顯示班級名稱：外層卡片已經有班級名稱。
 */
export function ScheduleSlotCard({
  item,
  onClick,
  compact = false,
}: {
  item: WeekScheduleItem;
  onClick?: (item: WeekScheduleItem) => void;
  compact?: boolean;
}) {
  const colorKey = isPaletteKey(item.courseColorKey) ? item.courseColorKey : 'emerald';
  const typeDef = sessionTypeLabelOf(item.sessionType);
  const typeText = sessionTypeTextOf(item.sessionType, item.sessionTypeLabel);
  const memo = item.courseMemoLabel;

  return (
    <button
      type="button"
      onClick={() => onClick?.(item)}
      aria-label={`${item.courseName}，${typeText}，第 ${item.periodNo} 節`}
      className={cx(
        'w-full min-w-0 min-h-[76px] rounded-code-cell border border-border-subtle border-l-4 p-2 text-left shadow-card',
        PALETTE_TINT_CLASS[colorKey],
        'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
      )}
    >
      {compact ? null : (
        <span className="block truncate text-body font-bold text-text-primary">{item.courseName}</span>
      )}
      <span
        className={cx(
          'mt-1 inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2 py-0.5 text-meta font-semibold',
          PALETTE_CLASSES[colorKey],
        )}
      >
        <AppIcon icon={typeDef.icon} className="h-3 w-3" />
        {typeText}
      </span>
      {!compact ? (
        <span className="mt-1 block truncate text-meta text-text-secondary">
          {item.teacherDisplayName}
          {item.roomLabel ? `・${item.roomLabel}` : ''}
        </span>
      ) : null}
      {memo ? (
        <span className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded-full bg-accent-lock-soft px-2 py-0.5 text-meta font-semibold text-text-primary">
          {memo}
        </span>
      ) : null}
    </button>
  );
}
