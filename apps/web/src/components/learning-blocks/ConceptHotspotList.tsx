import type { TeacherCourseConceptStats } from '@comclass/contracts';
import { StatusPill } from '../ui/Chip.js';
import { ErrorState, Skeleton } from '../ui/StateViews.js';

export function ConceptHotspotList({
  stats,
  loading,
  error,
  onRetry,
}: {
  stats: TeacherCourseConceptStats | null;
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
}) {
  if (loading) return <Skeleton rows={2} label="概念熱點載入中" />;
  if (error) return <ErrorState title="載入概念熱點失敗" message={error} onRetry={onRetry} />;
  if (!stats) return null;

  if (!stats.privacyThresholdMet) {
    return (
      <div role="status" className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusPill tone="lock">作答人數未滿 5 人：暫不顯示班級概念分布</StatusPill>
        </div>
        <p className="break-words text-body text-text-secondary">
          人數達 5 人以上才會呈現，避免從統計猜到個人。
        </p>
      </div>
    );
  }

  const maxRate = 100;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <StatusPill tone="live">已練習 {stats.totalParticipants} 人（達匿名門檻 ✓）</StatusPill>
        <span className="text-meta text-text-secondary">可作為講解參考</span>
      </div>
      {stats.stats.length === 0 ? (
        <p className="text-body text-text-secondary">這份評測尚無概念統計。</p>
      ) : (
        <ul className="grid min-w-0 gap-2">
          {stats.stats.map((stat) => {
            const wrongPct = Math.round(stat.wrongRate * 100);
            return (
              <li
                key={stat.conceptTag}
                className="grid min-w-0 gap-1 rounded-tile border border-border-subtle bg-surface-panel p-3"
              >
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                  <p className="break-words text-title font-bold text-text-primary">
                    {stat.conceptTag}
                  </p>
                  <p className="text-title font-bold tabular-nums text-text-primary">
                    {wrongPct}%
                  </p>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${stat.conceptTag} 錯誤率`}
                  aria-valuemin={0}
                  aria-valuemax={maxRate}
                  aria-valuenow={wrongPct}
                  aria-valuetext={`錯誤率 ${wrongPct}%`}
                  className="h-2 w-full rounded-full border border-border-subtle bg-surface-elevated"
                >
                  <div className="h-full rounded-full bg-role-teacher" style={{ width: `${wrongPct}%` }} />
                </div>
                {stat.causes.length > 0 ? (
                  <p className="break-words text-body text-text-secondary">
                    錯因集中：
                    {stat.causes
                      .map((item) =>
                        stat.totalCount > 0
                          ? `${item.cause} ${Math.round((item.count / stat.totalCount) * 100)}%`
                          : item.cause,
                      )
                      .join('、')}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
