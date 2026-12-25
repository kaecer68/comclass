import { useCallback, useEffect, useState } from 'react';
import type { TeacherPeerReviewSummary } from '@comclass/contracts';
import { Users } from 'lucide-react';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { formatDateTime } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { Card, SectionHeader } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { Modal } from '../ui/Modal.js';

export interface PeerReviewGovernancePanelProps {
  distributionId: string;
  assignmentTitle: string;
  peerReviewCount: number;
}

/**
 * 雙盲同儕互評監控（僅教師端）。
 * - 匿名代號（作品 #A1）＋評閱者實名對照只出現在教師端。
 * - 有效繳交少於 5 份時提示學生端只顯示匿名質性建議。
 */
export function PeerReviewGovernancePanel({
  distributionId,
  assignmentTitle,
  peerReviewCount,
}: PeerReviewGovernancePanelProps) {
  const [data, setData] = useState<TeacherPeerReviewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const [excluding, setExcluding] = useState<{ reviewId: string; label: string } | null>(null);
  const [reason, setReason] = useState('');

  const load = useCallback(() => {
    const token = getToken();
    if (!token || !distributionId) return;
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .getPeerReviewSummary(distributionId, token)
      .then((response) => {
        if (active) setData(response);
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
  }, [distributionId, reloadToken]);

  useEffect(() => load(), [load]);

  async function handleAllocate() {
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      await apiClient.allocatePeerReviews(distributionId, token);
      setReloadToken((value) => value + 1);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleExclude(reviewId: string, isExcluded: boolean, excludedReason?: string) {
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      await apiClient.excludePeerReview(
        reviewId,
        isExcluded ? { isExcluded: true, ...(excludedReason ? { excludedReason } : {}) } : { isExcluded: false },
        token,
      );
      setExcluding(null);
      setReason('');
      setReloadToken((value) => value + 1);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Skeleton rows={3} label="互評監控載入中" />;
  if (error && !data) {
    return <ErrorState title="載入互評監控失敗" message={error} onRetry={() => setReloadToken((v) => v + 1)} />;
  }
  if (!data) return null;

  const outliers = data.assignments.filter((item) => item.review?.isOutlierFlagged);

  return (
    <div className="grid min-w-0 gap-4">
      <Card>
        <SectionHeader
          title={`雙盲同儕互評監控｜${assignmentTitle}`}
          action={
            <AppButton
              variant="outline"
              icon={<AppIcon icon={Users} />}
              loading={busy}
              onClick={handleAllocate}
            >
              開始配對互評
            </AppButton>
          }
        />
        <p className="mt-1 break-words text-body text-text-secondary">
          學生之間雙盲匿名（僅見作品 #A1）；教師端可看實名對照並介入異常。預設不直接計入總分。
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusPill tone="live">
            已配對 {data.validSubmissionCount} 份・每人 {peerReviewCount} 份
          </StatusPill>
          {data.anonymousScoreHidden ? (
            <StatusPill tone="lock">
              有效作品少於 5 份：學生端只顯示匿名質性建議，不顯示單一分數
            </StatusPill>
          ) : null}
        </div>
      </Card>

      <Card>
        <SectionHeader
          title={`系統偵測之異常互評警示（${outliers.length} 筆）`}
          action={<StatusPill tone="lock">防止人情全滿或惡意低分</StatusPill>}
        />
        {outliers.length === 0 ? (
          <p className="mt-2 text-body text-text-secondary">目前沒有需要處理的異常互評。</p>
        ) : (
          <ul className="mt-2 grid min-w-0 gap-2">
            {outliers.map((item) => (
              <li
                key={item.id}
                className="flex min-h-16 min-w-0 flex-wrap items-center justify-between gap-3 rounded-tile bg-surface-panel px-4 py-3"
              >
                <span className="min-w-0 break-words text-body text-text-primary">
                  {item.blindLabel}・評閱者 {item.reviewerName}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <StatusPill tone={item.review?.isExcluded ? 'neutral' : 'warn'}>
                    {item.review?.isExcluded ? '已排除' : '離群警示'}
                  </StatusPill>
                  {item.review?.isExcluded ? (
                    <AppButton
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleExclude(item.review!.id, false)}
                    >
                      已排除（點此恢復）
                    </AppButton>
                  ) : (
                    <AppButton
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        setExcluding({ reviewId: item.review!.id, label: item.blindLabel })
                      }
                    >
                      排除此筆不計參考
                    </AppButton>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionHeader title="互評明細" />
        {data.assignments.length === 0 ? (
          <div className="mt-2">
            <EmptyState
              title="尚未配對互評"
              description="按「開始配對互評」後，系統會自動配對並讓學生進行匿名互評。"
            />
          </div>
        ) : (
          <ul className="mt-2 grid min-w-0 gap-2">
            {data.assignments.map((item) => (
              <li
                key={item.id}
                className="grid min-w-0 gap-1 rounded-tile bg-surface-panel px-4 py-3"
              >
                <p className="min-w-0 break-words text-body text-text-primary">
                  {item.blindLabel}・評閱者 {item.reviewerName}
                </p>
                {item.review ? (
                  <>
                    <p className="min-w-0 break-words text-meta text-text-secondary">
                      {item.review.comment}
                    </p>
                    <p className="text-meta text-text-secondary">
                      {formatDateTime(item.review.submittedAt)}
                    </p>
                  </>
                ) : (
                  <StatusPill tone="neutral">尚未回饋</StatusPill>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={excluding !== null}
        onClose={() => setExcluding(null)}
        title="排除此筆不計參考"
        description="排除後這筆互評不會列入參考，之後可以再恢復。"
        footer={
          <>
            <AppButton
              variant="primary"
              loading={busy}
              onClick={() => {
                if (excluding) void handleExclude(excluding.reviewId, true, reason.trim() || undefined);
              }}
            >
              確認排除
            </AppButton>
            <AppButton variant="ghost" onClick={() => setExcluding(null)}>
              取消
            </AppButton>
          </>
        }
      >
        <div className="grid min-w-0 gap-2">
          <p className="break-words text-body text-text-primary">{excluding?.label}</p>
          <label className="text-title font-bold text-text-primary" htmlFor="exclude-reason">
            排除原因（選填）
          </label>
          <textarea
            id="exclude-reason"
            rows={3}
            value={reason}
            maxLength={200}
            onChange={(event) => setReason(event.target.value)}
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          />
        </div>
      </Modal>
    </div>
  );
}
