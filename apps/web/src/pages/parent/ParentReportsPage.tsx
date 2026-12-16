import { useEffect, useState } from 'react';
import type { ParentChildSummary, ParentReportsResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { ParentAssignmentProgressPanel } from '../../components/assignments/ParentAssignmentProgressPanel.js';
import { ParentLearningBlocksPanel } from '../../components/learning-blocks/ParentLearningBlocksPanel.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { ModuleGate, useModuleFlags } from '../../components/ui/ModuleGate.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-TW', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).format(date);
}

export function ParentReportsPage() {
  return (
    <RoleShell>
      <ParentReportsContent />
    </RoleShell>
  );
}

function ParentReportsContent() {
  const flags = useModuleFlags();
  const enabled = flags.parentDigest;
  const [children, setChildren] = useState<ParentChildSummary[]>([]);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [reports, setReports] = useState<ParentReportsResponse | null>(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const token = getToken();
    if (!token) return;
    let active = true;
    setOverviewLoading(true);
    setOverviewError(null);
    void apiClient
      .getParentOverview(token)
      .then((overview) => {
        if (!active) return;
        setChildren(overview.children);
        setSelectedStudentId((current) => {
          if (current && overview.children.some((child) => child.studentUserId === current)) {
            return current;
          }
          return overview.children[0]?.studentUserId ?? '';
        });
      })
      .catch((caught) => {
        if (active) setOverviewError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setOverviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enabled, reloadToken]);

  useEffect(() => {
    if (!enabled || !selectedStudentId) {
      setReports(null);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    setReportsLoading(true);
    setReportsError(null);
    void apiClient
      .listParentReports(selectedStudentId, token)
      .then((response) => {
        if (active) setReports(response);
      })
      .catch((caught) => {
        if (active) setReportsError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setReportsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enabled, selectedStudentId, reloadToken]);

  const selectedChild = children.find((child) => child.studentUserId === selectedStudentId) ?? null;

  return (
    <div className="grid min-w-0 gap-4">
      <PageTitleCard
        role="parent"
        badge="家長關懷端"
        title="學習報告"
        description="教師核准並發布後，孩子的課堂報告會在這裡顯示。"
      />

      {!enabled ? (
        <Card>
          <p className="text-title font-bold text-text-primary">家長報告尚未開啟</p>
          <p className="mt-1 text-body text-text-secondary">
            此校目前未開啟家長報告功能，請向學校確認模組設定。
          </p>
        </Card>
      ) : overviewLoading ? (
        <Skeleton rows={2} label="孩子資料載入中" />
      ) : overviewError ? (
        <ErrorState
          title="載入孩子資料失敗"
          message={overviewError}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : children.length === 0 ? (
        <EmptyState
          title="尚無已核准的親子綁定"
          description="請先完成親子綁定並由學校核准，才能查看孩子的學習報告。"
        />
      ) : (
        <>
          <Card>
            <div className="grid min-w-0 gap-2">
              <p className="text-title font-bold text-text-primary">孩子</p>
              <div role="group" aria-label="選擇孩子" className="flex flex-wrap gap-2">
                {children.map((child) => {
                  const active = child.studentUserId === selectedStudentId;
                  return (
                    <button
                      key={child.studentUserId}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedStudentId(child.studentUserId)}
                      className={
                        active
                          ? 'inline-flex min-h-12 min-w-12 items-center rounded-full border-2 border-role-parent bg-role-parent-soft px-4 text-body font-bold text-role-parent-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary'
                          : 'inline-flex min-h-12 min-w-12 items-center rounded-full border-2 border-border-subtle bg-surface-elevated px-4 text-body font-bold text-text-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary'
                      }
                    >
                      {child.displayName}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          {reportsLoading ? (
            <Skeleton rows={3} label="學習報告載入中" />
          ) : reportsError ? (
            <ErrorState
              title="載入學習報告失敗"
              message={reportsError}
              onRetry={() => setReloadToken((value) => value + 1)}
            />
          ) : !reports || reports.items.length === 0 ? (
            <EmptyState
              title="尚無教師已發布的報告"
              description="教師完成審核並發布後，孩子的課堂報告會出現在這裡。"
            />
          ) : (
            <div className="grid min-w-0 max-w-3xl gap-4">
              {selectedChild ? (
                <h2 className="text-h2 font-bold text-text-primary">{selectedChild.displayName} 的報告</h2>
              ) : null}
              {reports.items.map((report) => (
                <Card key={report.id}>
                  <article
                    aria-label={`${report.childDisplayName} 的 ${report.lessonTitle} 報告`}
                    className="grid min-w-0 gap-4"
                  >
                    <header className="min-w-0">
                      <p className="break-words text-meta font-semibold text-role-parent-strong">
                        {report.lessonTitle}
                      </p>
                      <p className="text-meta text-text-secondary">
                        發布日期：{formatDate(report.publishedAt)}
                      </p>
                    </header>

                    <section aria-label="本週探究主題" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">本週探究主題</h3>
                      <p className="break-words text-body text-text-primary">{report.weekTheme}</p>
                      {report.inquiryTopics.length > 0 ? (
                        <ul className="grid min-w-0 list-disc gap-1 pl-5 text-body text-text-secondary">
                          {report.inquiryTopics.map((topic, index) => (
                            <li key={`${report.id}-topic-${index}`} className="break-words">
                              {topic}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </section>

                    <section aria-label="代表作品" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">代表作品</h3>
                      {report.representativeWorks.length === 0 ? (
                        <p className="text-body text-text-secondary">本堂尚未有代表作品。</p>
                      ) : (
                        <ul className="grid min-w-0 gap-2">
                          {report.representativeWorks.map((work, index) => (
                            <li
                              key={`${report.id}-work-${index}`}
                              className="min-w-0 rounded-tile bg-surface-panel p-3"
                            >
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <p className="min-w-0 break-words text-title font-bold text-text-primary">
                                  {work.title}
                                </p>
                                {work.kind === 'whiteboard_export' ? (
                                  <span className="rounded-full bg-surface-elevated px-2.5 py-1 text-meta font-semibold text-text-secondary">
                                    課堂共用作品
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 break-words text-body text-text-secondary">{work.excerpt}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section aria-label="進步亮點" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">進步亮點</h3>
                      {report.growthHighlights.length === 0 ? (
                        <p className="text-body text-text-secondary">本堂尚未記錄亮點。</p>
                      ) : (
                        <ul className="grid min-w-0 list-disc gap-1 pl-5 text-body text-text-primary">
                          {report.growthHighlights.map((highlight, index) => (
                            <li key={`${report.id}-highlight-${index}`} className="break-words">
                              {highlight}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    {report.transparency ? (
                      <section
                        aria-label="AI 協作透明度"
                        className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-canvas p-3"
                      >
                        <h3 className="text-title font-bold text-text-primary">AI 協作透明度</h3>
                        <div className="grid min-w-0 gap-2 sm:grid-cols-3">
                          <div className="min-w-0 rounded-control bg-surface-panel p-3">
                            <p className="text-num font-bold tabular-nums text-text-primary">
                              {report.transparency.aiDialogueCount}
                            </p>
                            <p className="text-body text-text-secondary">對話次數</p>
                          </div>
                          <div className="min-w-0 rounded-control bg-surface-panel p-3">
                            <p className="text-num font-bold tabular-nums text-text-primary">
                              {report.transparency.guidedCount}
                            </p>
                            <p className="text-body text-text-secondary">被引導次數</p>
                          </div>
                          <div className="min-w-0 rounded-control bg-surface-panel p-3">
                            <p className="text-num font-bold tabular-nums text-text-primary">
                              {report.transparency.selfRevisionCount}
                            </p>
                            <p className="text-body text-text-secondary">自主修改次數</p>
                          </div>
                        </div>
                        <p className="break-words text-body text-text-primary">
                          {report.transparency.explanations.dialogue}
                        </p>
                        <p className="break-words text-body text-text-primary">
                          {report.transparency.explanations.guided}
                        </p>
                        <p className="break-words text-body text-text-primary">
                          {report.transparency.explanations.revision}
                        </p>
                      </section>
                    ) : null}
                  </article>
                </Card>
              ))}
            </div>
          )}

          {enabled && children.length > 0 && selectedStudentId ? (
            <ParentAssignmentProgressPanel
              studentId={selectedStudentId}
              studentName={selectedChild?.displayName}
            />
          ) : null}
          {enabled && children.length > 0 && selectedStudentId ? (
            <ModuleGate flag="parentDigest">
              <ParentLearningBlocksPanel studentId={selectedStudentId} />
            </ModuleGate>
          ) : null}
        </>
      )}
    </div>
  );
}
