import type { TeacherAssignmentListItem } from '@comclass/contracts';
import { ClipboardList, Plus } from 'lucide-react';
import { formatDueAt } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { cx } from '../ui/cx.js';

export interface AssignmentListViewProps {
  items: TeacherAssignmentListItem[];
  selectedId: string | null;
  onSelect: (assignmentId: string) => void;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onCreate: () => void;
}

/**
 * 教師端作業列表：跨班作業卡片、各班進度、待批改 N、缺交 M。
 * 數字一律來自 API（filterCounts），前端不自算。
 */
export function AssignmentListView({
  items,
  selectedId,
  onSelect,
  loading,
  error,
  onRetry,
  onCreate,
}: AssignmentListViewProps) {
  if (loading) return <Skeleton rows={3} label="作業列表載入中" />;
  if (error) return <ErrorState title="載入作業列表失敗" message={error} onRetry={onRetry} />;
  if (items.length === 0) {
    return (
      <EmptyState
        title="尚未指派任何作業"
        description="點右上角「＋ 指派新作業」開始。"
        action={
          <AppButton variant="primary" icon={<AppIcon icon={Plus} />} onClick={onCreate}>
            ＋ 指派新作業
          </AppButton>
        }
      />
    );
  }

  return (
    <ul className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const selected = item.id === selectedId;
        const pending = item.distributions.reduce((sum, dist) => sum + dist.filterCounts.pending, 0);
        const missing = item.distributions.reduce((sum, dist) => sum + dist.filterCounts.missing, 0);
        const classNames = item.distributions
          .map((dist) => dist.distribution.courseName)
          .filter((name): name is string => Boolean(name));
        const dueAt = item.distributions[0]?.distribution.dueAt ?? null;
        const allowLate = item.distributions.some((dist) => dist.distribution.allowLate);
        return (
          <li key={item.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(item.id)}
              className={cx(
                'flex min-h-12 w-full min-w-0 flex-col gap-2 rounded-tile border p-3 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                selected
                  ? 'border-role-teacher bg-role-teacher-soft'
                  : 'border-border-subtle bg-surface-elevated',
              )}
            >
              <span className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 truncate text-meta text-text-secondary">
                  {item.unitName ?? '未設定單元'}
                </span>
                <StatusPill tone="neutral">
                  {item.submissionMode === 'group' ? '分組作業' : '個人作業'}
                </StatusPill>
              </span>
              <span className="min-w-0 break-words text-title font-bold text-text-primary" title={item.title}>
                {item.title}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                {classNames.length > 0 ? (
                  <span className="min-w-0 max-w-full truncate" title={classNames.join('、')}>
                    <Chip>{classNames.join('、')}</Chip>
                  </span>
                ) : null}
                {item.distributions.length > 1 ? (
                  <Chip>已派發 {item.distributions.length} 班</Chip>
                ) : null}
              </span>
              <span className="min-w-0 text-meta text-text-secondary">
                {dueAt ? `${formatDueAt(dueAt)} 截止` : '尚未設定截止時間'}
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <StatusPill tone={allowLate ? 'live' : 'lock'}>
                  {allowLate ? '允許遲交' : '截止鎖定'}
                </StatusPill>
                <span className="inline-flex items-center gap-1 text-meta font-semibold text-text-primary">
                  <AppIcon icon={ClipboardList} className="h-4 w-4" />
                  待批改 <span className="tabular-nums">{pending}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-meta font-semibold text-text-primary">
                  缺交 <span className="tabular-nums">{missing}</span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
