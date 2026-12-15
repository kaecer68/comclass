import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SchoolPortfolioOverview } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard, SectionHeader, Stat } from '../../components/ui/Card.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';

function formatDateTime(value: string | null): string {
  if (!value) return '尚未結束';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-TW', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function SchoolPortfoliosPage() {
  const [overview, setOverview] = useState<SchoolPortfolioOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .getSchoolPortfolioOverview(token)
      .then((data) => {
        if (active) setOverview(data);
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
  }, [reloadToken]);

  return (
    <RoleShell>
      <div className="grid min-w-0 gap-4">
        <PageTitleCard
          role="school"
          badge="學校工作台"
          title="學習歷程治理"
          description="全校課堂學習歷程的審核狀態統計與待審課堂清單。"
          action={
            <Link
              to="/teacher/portfolios"
              className="inline-flex min-h-12 min-w-12 items-center rounded-control border border-border-control bg-surface-elevated px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              前往學習歷程審核
            </Link>
          }
        />

        {loading ? (
          <Skeleton rows={3} label="學習歷程總覽載入中" />
        ) : error ? (
          <ErrorState
            title="載入學習歷程總覽失敗"
            message={error}
            onRetry={() => setReloadToken((value) => value + 1)}
          />
        ) : !overview ? (
          <EmptyState
            title="尚未取得學習歷程總覽"
            description="請稍後再試，或重新整理本頁。"
          />
        ) : (
          <>
            <Card>
              <SectionHeader title="歷程狀態統計" />
              <div role="group" aria-label="歷程狀態統計" className="mt-4 grid min-w-0 gap-4 sm:grid-cols-3">
                <div className="min-w-0 rounded-tile bg-surface-panel p-4">
                  <Stat value={overview.totals.draft} label="草稿" />
                </div>
                <div className="min-w-0 rounded-tile bg-accent-lock-soft p-4">
                  <Stat value={overview.totals.teacherApproved} label="已核准待發布" />
                </div>
                <div className="min-w-0 rounded-tile bg-accent-live-soft p-4">
                  <Stat value={overview.totals.published} label="已發布" />
                </div>
              </div>
            </Card>

            <section className="grid min-w-0 gap-3" aria-label="課堂清單">
              <SectionHeader title="課堂清單" />
              {overview.sessions.length === 0 ? (
                <EmptyState
                  title="尚無課堂學習歷程"
                  description="課堂結束並產生歷程草稿後，會在此列出各狀態數量與待審件數。"
                />
              ) : (
                <div className="grid min-w-0 gap-3">
                  {overview.sessions.map((session) => (
                    <Card key={session.sessionId}>
                      <div className="grid min-w-0 gap-3 lg:grid-cols-[1fr_auto] lg:items-center">
                        <div className="min-w-0">
                          <h3 className="break-words text-title font-bold text-text-primary">
                            {session.lessonTitle}
                          </h3>
                          <p className="break-words text-body text-text-secondary">
                            {session.courseName ?? '未綁定班級'}・結束時間：{formatDateTime(session.endedAt)}
                          </p>
                        </div>
                        <dl className="flex min-w-0 flex-wrap gap-2 text-meta text-text-primary lg:justify-end">
                          <div className="rounded-full bg-surface-panel px-3 py-1 whitespace-nowrap">
                            <dt className="inline">草稿</dt>
                            <dd className="ml-1 inline font-bold tabular-nums">{session.draftCount}</dd>
                          </div>
                          <div className="rounded-full bg-accent-lock-soft px-3 py-1 whitespace-nowrap">
                            <dt className="inline">已核准待發布</dt>
                            <dd className="ml-1 inline font-bold tabular-nums">{session.teacherApprovedCount}</dd>
                          </div>
                          <div className="rounded-full bg-accent-live-soft px-3 py-1 whitespace-nowrap">
                            <dt className="inline">已發布</dt>
                            <dd className="ml-1 inline font-bold tabular-nums">{session.publishedCount}</dd>
                          </div>
                          <div className="rounded-full border border-border-subtle px-3 py-1 whitespace-nowrap">
                            <dt className="inline">待審</dt>
                            <dd className="ml-1 inline font-bold tabular-nums">{session.pendingReviewCount} 件</dd>
                          </div>
                        </dl>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </RoleShell>
  );
}
