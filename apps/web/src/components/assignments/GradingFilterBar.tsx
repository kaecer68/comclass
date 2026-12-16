import type { AssignmentFilterCounts } from '@comclass/contracts';
import { Send } from 'lucide-react';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { StatusPill } from '../ui/Chip.js';
import { cx } from '../ui/cx.js';

export type GradingFilterKey = 'all' | 'pending' | 'graded' | 'returned' | 'missing';

export const GRADING_FILTER_ORDER: readonly GradingFilterKey[] = [
  'all',
  'pending',
  'graded',
  'returned',
  'missing',
];

const FILTER_LABELS: Record<GradingFilterKey, string> = {
  all: '全部',
  pending: '待批改',
  graded: '已批改',
  returned: '已退回',
  missing: '缺交',
};

export interface GradingFilterBarProps {
  counts: AssignmentFilterCounts;
  active: GradingFilterKey;
  onChange: (key: GradingFilterKey) => void;
  published: boolean;
  /** 草稿未曝光的份數 */
  draftCount: number;
  onPublish: () => void;
}

/**
 * 批改狀態篩選列（5 顆膠囊）。
 * - 數字來自 API filterCounts，前端不自算。
 * - 放在畫布層（bg-surface-canvas）以沿用既有膠囊選中樣式。
 */
export function GradingFilterBar({
  counts,
  active,
  onChange,
  published,
  draftCount,
  onPublish,
}: GradingFilterBarProps) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-tile bg-surface-canvas p-2">
      <div
        role="group"
        aria-label="批改狀態篩選"
        className="flex min-w-0 flex-wrap items-center gap-2"
      >
        {GRADING_FILTER_ORDER.map((key) => {
          const isActive = key === active;
          const count = counts[key];
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChange(key)}
              className={cx(
                'inline-flex min-h-12 items-center rounded-full border px-4 text-body font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                isActive
                  ? 'border-role-teacher bg-surface-elevated text-role-teacher-strong'
                  : 'border-border-control bg-surface-elevated text-text-primary',
              )}
            >
              {FILTER_LABELS[key]}（<span className="tabular-nums">{count}</span>）
            </button>
          );
        })}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <StatusPill tone={published ? 'live' : 'lock'}>
          {published
            ? '已統一發布至學生與家長端 ✓'
            : `草稿未曝光（${draftCount} 份待發布）`}
        </StatusPill>
        <AppButton
          variant="primary"
          icon={<AppIcon icon={Send} />}
          onClick={onPublish}
          disabled={published}
        >
          {published ? '已發布' : `統一發布已批改成績（${draftCount} 份）`}
        </AppButton>
      </div>
      <p className="sr-only" aria-live="polite">
        待批改 {counts.pending} 份、已批改 {counts.graded} 份、已退回 {counts.returned} 份、缺交{' '}
        {counts.missing} 份
      </p>
    </div>
  );
}
