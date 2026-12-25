import { useEffect, useState } from 'react';
import type { ArtifactExport, StudentPortfolioResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { ModuleGate, useModuleFlags } from '../../components/ui/ModuleGate.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';

const LEVEL_LABELS: Record<string, string> = {
  emerging: '初探',
  developing: '發展中',
  proficient: '精熟',
};

const MAKEUP_STATUS_LABELS: Record<string, string> = {
  assigned: '已指派',
  watched: '已觀看',
  completed: '已完成',
};

const EXPORT_FORMAT_LABELS: Record<string, string> = {
  pdf: 'PDF',
  markdown: 'Markdown',
  image_pack: '圖片包',
  moe_summary: '教育部摘要',
};

const EXPORT_STATUS_LABELS: Record<string, string> = {
  queued: '排隊中',
  processing: '處理中',
  ready: '可下載',
  failed: '失敗',
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-TW', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).format(date);
}

export function StudentPortfolioPage() {
  return (
    <RoleShell>
      <StudentPortfolioContent />
    </RoleShell>
  );
}

function StudentPortfolioContent() {
  const flags = useModuleFlags();
  const enabled = flags.portfolioDraft;
  const [portfolio, setPortfolio] = useState<StudentPortfolioResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [exportsByItem, setExportsByItem] = useState<Record<string, ArtifactExport[]>>({});
  const [exportsLoadingId, setExportsLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    const token = getToken();
    if (!token) return;
    let active = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const response = await apiClient.getMyPortfolio(token);
        if (!active) return;
        setPortfolio(response);
        const entries = await Promise.all(
          response.items.map(async (item) => {
            try {
              const exportsResponse = await apiClient.listArtifactExports(item.id, token);
              return [item.id, exportsResponse.exports] as const;
            } catch {
              return [item.id, [] as ArtifactExport[]] as const;
            }
          }),
        );
        if (active) {
          setExportsByItem(Object.fromEntries(entries));
        }
      } catch (caught) {
        if (active) setError(getErrorMessage(caught));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [enabled, reloadToken]);

  async function loadItemExports(artifactId: string) {
    const token = getToken();
    if (!token) return;
    setExportsLoadingId(artifactId);
    try {
      const response = await apiClient.listArtifactExports(artifactId, token);
      setExportsByItem((current) => ({ ...current, [artifactId]: response.exports }));
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setExportsLoadingId(null);
    }
  }

  async function downloadExport(exportId: string) {
    const token = getToken();
    if (!token) return;
    try {
      const result = await apiClient.downloadArtifactExport(exportId, token);
      if (result.url && typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(result.url, '_blank', 'noopener,noreferrer');
      }
    } catch (caught) {
      setError(getErrorMessage(caught));
    }
  }

  if (!enabled) {
    return (
      <div className="grid min-w-0 gap-4">
        <PageTitleCard
          role="student"
          badge="學生專屬空間"
          title="個人學習歷程"
          description="教師核准並發布的學習歷程會在這裡彙整。"
        />
        <Card>
          <p className="text-title font-bold text-text-primary">個人學習歷程尚未開啟</p>
          <p className="mt-1 text-body text-text-secondary">
            此校目前未開啟學習歷程模組，請向教師確認模組設定。
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-4">
      <PageTitleCard
        role="student"
        badge="學生專屬空間"
        title="個人學習歷程"
        description="教師核准並發布的學習歷程會在這裡彙整。"
      />

      {loading ? (
        <Skeleton rows={3} label="個人學習歷程載入中" />
      ) : error ? (
        <ErrorState
          title="載入個人學習歷程失敗"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : !portfolio || portfolio.items.length === 0 ? (
        <EmptyState
          title="尚無已發布的學習歷程"
          description="教師完成核准並發布後，你的課堂學習歷程會出現在這裡。"
        />
      ) : (
        <ModuleGate flag="portfolioDraft">
          <div className="grid min-w-0 gap-4">
            {portfolio.items.map((item) => {
            const content = item.content;
            const itemExports = exportsByItem[item.id] ?? [];
            return (
              <Card key={item.id}>
                <article aria-label={`${content.title} 學習歷程`} className="grid min-w-0 gap-4">
                  <header className="min-w-0">
                    <h2 className="break-words text-h2 font-bold text-text-primary">{content.title}</h2>
                    <p className="break-words text-body text-text-secondary">
                      {item.lessonTitle}
                      {content.subject ? `・${content.subject}` : ''}
                      {`・發布日期：${formatDate(item.publishedAt)}`}
                    </p>
                  </header>

                  {content.summary ? (
                    <p className="break-words text-body text-text-primary">{content.summary}</p>
                  ) : null}

                  {content.inquiryTopics.length > 0 ? (
                    <section aria-label="探究主題" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">探究主題</h3>
                      <ul className="grid min-w-0 list-disc gap-1 pl-5 text-body text-text-primary">
                        {content.inquiryTopics.map((topic, index) => (
                          <li key={`${item.id}-topic-${index}`} className="break-words">
                            {topic}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  <section aria-label="代表作品" className="grid min-w-0 gap-2">
                    <h3 className="text-title font-bold text-text-primary">代表作品</h3>
                    {content.representativeWorks.length === 0 ? (
                      <p className="text-body text-text-secondary">本堂尚未有代表作品。</p>
                    ) : (
                      <ul className="grid min-w-0 gap-2">
                        {content.representativeWorks.map((work, index) => (
                          <li
                            key={`${item.id}-work-${index}`}
                            className="min-w-0 rounded-tile bg-surface-panel p-3"
                          >
                            <p className="break-words text-title font-bold text-text-primary">{work.title}</p>
                            <p className="mt-1 break-words text-body text-text-secondary">{work.excerpt}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  {content.sharedClassWorks.length > 0 ? (
                    <section aria-label="課堂共用作品" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">課堂共用作品</h3>
                      <ul className="grid min-w-0 gap-2">
                        {content.sharedClassWorks.map((work) => (
                          <li key={work.assetId} className="min-w-0 rounded-tile bg-surface-panel p-3">
                            <p className="break-words text-title font-bold text-text-primary">{work.title}</p>
                            {work.caption ? (
                              <p className="mt-1 break-words text-body text-text-secondary">{work.caption}</p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  {content.reflectionExcerpts.length > 0 ? (
                    <section aria-label="反思摘錄" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">反思摘錄</h3>
                      <ul className="grid min-w-0 list-disc gap-1 pl-5 text-body text-text-primary">
                        {content.reflectionExcerpts.map((excerpt, index) => (
                          <li key={`${item.id}-reflection-${index}`} className="break-words">
                            {excerpt}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  {content.makeupCompletion.length > 0 ? (
                    <section aria-label="補課完成度" className="grid min-w-0 gap-2">
                      <h3 className="text-title font-bold text-text-primary">補課完成度</h3>
                      <ul className="grid min-w-0 gap-2">
                        {content.makeupCompletion.map((makeup) => (
                          <li key={makeup.recordingId} className="min-w-0 rounded-tile bg-surface-panel p-3">
                            <p className="break-words text-title font-bold text-text-primary">{makeup.title}</p>
                            <p className="text-body text-text-secondary">
                              {MAKEUP_STATUS_LABELS[makeup.status] ?? makeup.status}・已觀看{' '}
                              {makeup.watchedSeconds}／{makeup.requiredSeconds} 秒
                            </p>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  {item.rubric ? (
                    <section
                      aria-label="規準評量"
                      className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-canvas p-3"
                    >
                      <h3 className="text-title font-bold text-text-primary">規準評量</h3>
                      {item.rubric.summary ? (
                        <p className="break-words text-body text-text-primary">{item.rubric.summary}</p>
                      ) : null}
                      <ul className="grid min-w-0 gap-2">
                        {item.rubric.criteria.map((criterion, index) => (
                          <li key={`${item.id}-criterion-${index}`} className="min-w-0 rounded-control bg-surface-panel p-3">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <p className="break-words text-title font-bold text-text-primary">{criterion.label}</p>
                              <span className="rounded-full bg-surface-elevated px-2.5 py-1 text-meta font-semibold text-text-secondary">
                                {LEVEL_LABELS[criterion.descriptiveLevel] ?? criterion.descriptiveLevel}
                              </span>
                            </div>
                            <p className="mt-1 break-words text-body text-text-secondary">{criterion.evidence}</p>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  <section aria-label="匯出下載" className="grid min-w-0 gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-title font-bold text-text-primary">匯出下載</h3>
                      <AppButton
                        variant="outline"
                        loading={exportsLoadingId === item.id}
                        onClick={() => void loadItemExports(item.id)}
                      >
                        重新整理匯出檔
                      </AppButton>
                    </div>
                    {itemExports.length === 0 ? (
                      <p className="text-body text-text-secondary">尚無可下載的匯出檔。</p>
                    ) : (
                      <ul className="grid min-w-0 gap-2">
                        {itemExports.map((exportItem) => (
                          <li
                            key={exportItem.id}
                            className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-control bg-surface-panel p-3 text-body text-text-primary"
                          >
                            <span className="min-w-0 break-words">
                              {EXPORT_FORMAT_LABELS[exportItem.format] ?? exportItem.format}：
                              {EXPORT_STATUS_LABELS[exportItem.status] ?? exportItem.status}
                            </span>
                            {exportItem.status === 'ready' ? (
                              <AppButton variant="outline" onClick={() => void downloadExport(exportItem.id)}>
                                下載
                              </AppButton>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </article>
              </Card>
              );
            })}
          </div>
        </ModuleGate>
      )}
    </div>
  );
}
