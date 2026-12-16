import { useEffect, useState } from 'react';
import type { ParentLearningBlocksDigest } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { Card, Stat } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';

/**
 * 家長端正向自主學習與複習進度摘要。
 *
 * 隱私紅線：只呈現四個正向數字；不顯示單題錯題、錯因、自我評測分數、
 * 班級比較或任何下載入口。
 */
export function ParentLearningBlocksPanel({ studentId }: { studentId: string }) {
  const [digest, setDigest] = useState<ParentLearningBlocksDigest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!studentId) {
      setDigest(null);
      setLoading(false);
      return;
    }
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .getParentLearningBlocksDigest(studentId, token)
      .then((response) => {
        if (active) setDigest(response);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId, reloadToken]);

  if (loading) return <Skeleton rows={2} label="自主學習進度載入中" />;
  if (error) {
    return (
      <ErrorState
        title="載入自主學習進度失敗"
        message={error}
        onRetry={() => setReloadToken((value) => value + 1)}
      />
    );
  }
  if (!digest || (digest.targetHours <= 0 && digest.selfDirectedHours <= 0)) {
    return (
      <EmptyState
        title="還沒有自主學習紀錄"
        description="孩子開始每週紀錄後，這裡會顯示投入進度。"
      />
    );
  }

  const target = digest.targetHours;
  const hours = digest.selfDirectedHours;
  const pct = target > 0 ? Math.min(100, (hours / target) * 100) : 0;

  return (
    <section aria-label="孩子自主學習與複習進度" className="grid min-w-0 gap-3">
      <Card className="grid min-w-0 gap-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h2 className="text-h2 font-bold text-text-primary">孩子自主學習與複習進度</h2>
          <StatusPill tone="lock" className="shrink-0">
            已核准親子綁定 ✓
          </StatusPill>
        </div>
        <p className="break-words text-body text-text-secondary">
          只呈現投入與正向進度；不顯示每一題對錯、成績或班級比較。
        </p>
      </Card>

      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <div className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3">
          <Stat value={`${hours} / ${target} 小時`} label="自主學習累計時數" />
          <div
            role="progressbar"
            aria-label="自主學習時數"
            aria-valuemin={0}
            aria-valuemax={target}
            aria-valuenow={hours}
            aria-valuetext={`累計 ${hours} 小時，目標 ${target} 小時`}
            className="h-3 w-full rounded-full border border-border-subtle bg-surface-elevated"
          >
            <div className="h-full rounded-full bg-role-parent" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <StatusPill tone={digest.loggedThisWeek ? 'live' : 'neutral'}>
              {digest.loggedThisWeek ? '本週已有紀錄' : '本週尚未紀錄'}
            </StatusPill>
          </div>
        </div>

        <div className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3">
          <div className="flex min-w-0 flex-wrap gap-4">
            <Stat value={`${digest.weeklyReviewedErrors} 題`} label="本週自主複習題數" />
            <Stat value={`${digest.weeklyMasteredErrors} 題`} label="本週已克服題數" />
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            <StatusPill tone="neutral">複習紀錄只呈現題數，不顯示題目內容。</StatusPill>
          </div>
        </div>
      </div>
    </section>
  );
}
