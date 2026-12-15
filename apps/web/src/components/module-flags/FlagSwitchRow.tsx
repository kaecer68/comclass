import { useId } from 'react';
import type { ModuleFlagKey } from '../../lib/module-flags.js';
import {
  MODULE_FLAG_DESCRIPTIONS,
  MODULE_FLAG_LABELS,
  moduleFlagGroup,
} from '../../lib/module-flags.js';
import { Chip, StatusPill } from '../ui/Chip.js';

export type FlagSource = 'inherit' | 'override';

/**
 * 模組開關列（M7.8 R3 視覺規格 §6.3）。
 *
 * - role="switch" + aria-checked + aria-labelledby。
 * - 顏色不是唯一線索：開關有「已開啟／已關閉」文字。
 */
export function FlagSwitchRow({
  flagKey,
  checked,
  source,
  onToggle,
  onReset,
  disabled = false,
  hideInheritLabel = false,
}: {
  flagKey: ModuleFlagKey;
  checked: boolean;
  source: FlagSource;
  onToggle: (flagKey: ModuleFlagKey, next: boolean) => void;
  onReset?: (flagKey: ModuleFlagKey) => void;
  disabled?: boolean;
  /**
   * 學校端頁面本身就是「全校預設」，再對每張卡標「繼承全校預設」是多餘的噪音；
   * 只有班級微調頁才需要顯示繼承來源。
   */
  hideInheritLabel?: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const title = MODULE_FLAG_LABELS[flagKey];
  const description = MODULE_FLAG_DESCRIPTIONS[flagKey];

  return (
    <div className="flex min-h-[68px] min-w-0 items-center justify-between gap-3 rounded-tile border border-border-subtle bg-surface-elevated p-3.5">
      <div className="min-w-0">
        <p className="text-meta text-text-secondary">{moduleFlagGroupLabel(moduleFlagGroup(flagKey))}</p>
        <p id={titleId} className="text-title font-bold text-text-primary">
          {title}
        </p>
        <p id={descriptionId} className="text-body text-text-secondary">
          {description}
        </p>
        {source === 'override' ? (
          <p className="mt-1 flex flex-wrap items-center gap-2">
            <StatusPill tone="live">本班覆寫</StatusPill>
            {onReset ? (
              <button
                type="button"
                onClick={() => onReset(flagKey)}
                className="inline-flex min-h-12 items-center rounded-control border border-border-control bg-surface-panel px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                恢復繼承學校預設
              </button>
            ) : null}
          </p>
        ) : hideInheritLabel ? null : (
          <p className="mt-1">
            <Chip>繼承全校預設</Chip>
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={() => onToggle(flagKey, !checked)}
        className={
          checked
            ? 'inline-flex min-h-12 min-w-[68px] shrink-0 items-center justify-center rounded-full border border-border-control bg-role-school px-3 text-body font-bold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50'
            : 'inline-flex min-h-12 min-w-[68px] shrink-0 items-center justify-center rounded-full border border-border-control bg-surface-panel px-3 text-body font-bold text-text-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50'
        }
      >
        {checked ? '已開啟' : '已關閉'}
      </button>
    </div>
  );
}

/** 分類小標的中文名稱 */
function moduleFlagGroupLabel(groupKey: string): string {
  switch (groupKey) {
    case 'exchange':
      return '交流與協作';
    case 'classroom':
      return '課堂與同步';
    case 'content':
      return '內容生態';
    case 'learning':
      return 'AI 與學習歷程';
    default:
      return '可插拔擴充功能';
  }
}
