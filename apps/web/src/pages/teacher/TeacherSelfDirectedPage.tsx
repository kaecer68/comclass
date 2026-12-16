import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { SelfDirectedLog, TeacherSelfDirectedCounts, TeacherSelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { formatDateTime } from '../../lib/assignment-labels.js';
import {
  APPROVE_PHRASE,
  CATEGORY_LABELS,
  GUIDANCE_PHRASES,
  MOOD_LABELS,
} from '../../lib/learning-blocks-labels.js';
import { openDownloadUrl } from '../../lib/learning-blocks-utils.js';
import { RoleShell } from '../../components/RoleShell.js';
import { AppIcon } from '../../components/AppIcon.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { Chip, StatusPill } from '../../components/ui/Chip.js';
import type { StatusTone } from '../../components/ui/Chip.js';
import { ModuleGate, useModuleFlags, useModuleFlagsLoading } from '../../components/ui/ModuleGate.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { MilestoneList } from '../../components/learning-blocks/MilestoneList.js';
import { RevisionHistory } from '../../components/learning-blocks/RevisionHistory.js';
import { ApprovePlanModal } from '../../components/learning-blocks/ApprovePlanModal.js';
import { TeacherSelfAssessmentPanel } from '../../components/learning-blocks/TeacherSelfAssessmentPanel.js';
import { cx } from '../../components/ui/cx.js';

type RadarFilter = 'all' | 'needs_approval' | 'stuck' | 'smooth';
type TeacherTab = 'radar' | 'assessment';

const INITIAL_COUNTS: TeacherSelfDirectedCounts = { all: 0, needs_approval: 0, stuck: 0, smooth: 0 };

const FILTER_CHIP =
  'inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';
const FILTER_CHIP_ACTIVE = 'border-role-teacher bg-surface-elevated font-bold text-role-teacher-strong';

function attentionLabel(plan: TeacherSelfDirectedPlan): { label: string; tone: StatusTone } {
  if (plan.status === 'pending_approval') return { label: '待審核計畫書', tone: 'lock' };
  if (plan.status === 'draft') return { label: '草稿（尚未送出）', tone: 'neutral' };
  if (plan.status === 'completed') return { label: '已完成', tone: 'neutral' };
  if (plan.status === 'archived') return { label: '已封存', tone: 'neutral' };
  if (!plan.latestLogAt) return { label: '兩週未紀錄', tone: 'lock' };
  if (plan.latestMood === 'stuck') return { label: '卡關求助', tone: 'lock' };
  const days = (Date.now() - new Date(plan.latestLogAt).getTime()) / (24 * 60 * 60 * 1000);
  if (Number.isNaN(days) || days > 14) return { label: '兩週未紀錄', tone: 'lock' };
  return { label: '進行順利', tone: 'live' };
}

export function TeacherSelfDirectedPage() {
  return (
    <RoleShell>
      <TeacherSelfDirectedGate />
    </RoleShell>
  );
}

function TeacherSelfDirectedGate() {
  const flags = useModuleFlags();
  const flagsLoading = useModuleFlagsLoading();
  if (flagsLoading) return <Skeleton rows={2} label="模組設定載入中" />;
  if (!flags.selfDirectedPlan) {
    return (
      <Card>
        <p className="text-title font-bold text-text-primary">自主學習指導功能尚未開啟</p>
        <p className="mt-1 text-body text-text-secondary">
          請向學校確認學習模組設定，開啟後就能查看學生的自主學習進度。
        </p>
      </Card>
    );
  }
  return (
    <ModuleGate flag="selfDirectedPlan">
      <TeacherSelfDirectedContent />
    </ModuleGate>
  );
}

function TeacherSelfDirectedContent() {
  const toast = useToast();
  const [tab, setTab] = useState<TeacherTab>('radar');
  const [filter, setFilter] = useState<RadarFilter>('all');
  const [items, setItems] = useState<TeacherSelfDirectedPlan[] | null>(null);
  const [counts, setCounts] = useState<TeacherSelfDirectedCounts>(INITIAL_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const [phraseBusy, setPhraseBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [logBusyId, setLogBusyId] = useState<string | null>(null);
  const detailTitleRef = useRef<HTMLHeadingElement | null>(null);
  const shouldFocusDetailRef = useRef(false);
  const tabRefs = useRef<Record<TeacherTab, HTMLButtonElement | null>>({ radar: null, assessment: null });

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .listTeacherSelfDirectedPlans(filter, token)
      .then((response) => {
        if (!active) return;
        setItems(response.items);
        setCounts(response.counts);
        setSelectedId((current) => {
          if (current && response.items.some((item) => item.id === current)) return current;
          return response.items[0]?.id ?? null;
        });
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
  }, [filter, reloadToken]);

  const selected = (items ?? []).find((item) => item.id === selectedId) ?? null;
  const filterCounts: Array<{ key: RadarFilter; label: string }> = [
    { key: 'all', label: `全部（${counts.all}）` },
    { key: 'needs_approval', label: `待審核計畫書（${counts.needs_approval}）` },
    { key: 'stuck', label: `卡關／兩週未紀錄（${counts.stuck}）` },
    { key: 'smooth', label: `進行順利（${counts.smooth}）` },
  ];

  useEffect(() => {
    if (!shouldFocusDetailRef.current) return;
    shouldFocusDetailRef.current = false;
    detailTitleRef.current?.focus();
  }, [selectedId]);

  function selectPlan(planId: string) {
    shouldFocusDetailRef.current = true;
    setSelectedId(planId);
    setFeedback('');
    setFeedbackError(null);
  }

  function applyPlan(updated: TeacherSelfDirectedPlan, refetchList: boolean) {
    setItems((current) =>
      current ? current.map((item) => (item.id === updated.id ? updated : item)) : current,
    );
    if (refetchList) setReloadToken((value) => value + 1);
  }

  async function sendFeedback(message: string, fromPhrase: boolean, phraseKey?: string) {
    if (!selected) return;
    setFeedbackError(null);
    if (!fromPhrase && !message.trim()) {
      setFeedbackError('請填寫回饋內容');
      return;
    }
    if (fromPhrase) setPhraseBusy(phraseKey ?? message);
    else setFeedbackBusy(true);
    try {
      const updated = await apiClient.feedbackTeacherSelfDirectedPlan(selected.id, {
        message: message.trim(),
      });
      applyPlan(updated, false);
      if (fromPhrase) {
        toast.show({ title: `已點撥 ${selected.studentName}：${message}`, variant: 'success' });
      } else {
        toast.show({ title: `已送出回饋給 ${selected.studentName}`, variant: 'success' });
        setFeedback('');
      }
    } catch (caught) {
      setFeedbackError(getErrorMessage(caught));
    } finally {
      setPhraseBusy(null);
      setFeedbackBusy(false);
    }
  }

  async function downloadLogPhoto(log: SelfDirectedLog) {
    const token = getToken();
    setLogBusyId(log.id);
    try {
      const result = await apiClient.getSelfDirectedLogDownload(log.id, token);
      openDownloadUrl(result.url);
    } catch (caught) {
      toast.show({ title: '照片下載失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setLogBusyId(null);
    }
  }

  function switchTab(next: TeacherTab) {
    setTab(next);
  }

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next: TeacherTab = tab === 'radar' ? 'assessment' : 'radar';
    switchTab(next);
    tabRefs.current[next]?.focus();
  }

  const guidanceList = selected
    ? selected.revisions
        .filter((revision) => revision.revisionType === 'teacher_feedback')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    : [];
  const logs = selected
    ? [...selected.logs].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
    : [];

  return (
    <div className="grid min-w-0 gap-4">
      <PageTitleCard
        role="teacher"
        badge="班級管理"
        title="自主學習指導"
        description="先看卡關求助與待審核計畫書，用一鍵短語精準點撥，不當催繳機器。"
      />

      <div role="tablist" aria-label="自主學習指導分區" className="grid min-w-0 grid-cols-2 gap-2">
        <button
          ref={(node) => {
            tabRefs.current.radar = node;
          }}
          type="button"
          role="tab"
          id="radar-tab"
          aria-selected={tab === 'radar'}
          aria-controls="radar-panel"
          tabIndex={tab === 'radar' ? 0 : -1}
          onClick={() => switchTab('radar')}
          onKeyDown={onTabKeyDown}
          className={cx(
            'min-h-12 rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
            tab === 'radar' && FILTER_CHIP_ACTIVE,
          )}
        >
          指導雷達
        </button>
        <button
          ref={(node) => {
            tabRefs.current.assessment = node;
          }}
          type="button"
          role="tab"
          id="concept-assessment-tab"
          aria-selected={tab === 'assessment'}
          aria-controls="concept-assessment-panel"
          tabIndex={tab === 'assessment' ? 0 : -1}
          onClick={() => switchTab('assessment')}
          onKeyDown={onTabKeyDown}
          className={cx(
            'min-h-12 rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
            tab === 'assessment' && FILTER_CHIP_ACTIVE,
          )}
        >
          概念自我評測
        </button>
      </div>

      {tab === 'radar' ? (
        <div
          role="tabpanel"
          id="radar-panel"
          aria-labelledby="radar-tab"
          className="grid min-w-0 gap-4"
        >
          <div className="grid min-w-0 gap-2">
            <div role="group" aria-label="學生狀態篩選" className="flex min-w-0 flex-wrap gap-2">
              {filterCounts.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={filter === item.key}
                  onClick={() => setFilter(item.key)}
                  className={cx(FILTER_CHIP, 'tabular-nums', filter === item.key && FILTER_CHIP_ACTIVE)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="break-words text-meta text-text-secondary">
              超過 14 天沒有新紀錄的學生也會出現在「卡關／兩週未紀錄」。
            </p>
          </div>

          {loading ? (
            <div className="grid min-w-0 gap-4 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              <Skeleton rows={3} label="學生名單載入中" />
              <Skeleton rows={3} label="學生詳情載入中" />
            </div>
          ) : error ? (
            <ErrorState
              title="載入自主學習指導資料失敗"
              message={error}
              onRetry={() => setReloadToken((value) => value + 1)}
            />
          ) : !items || items.length === 0 ? (
            <EmptyState
              title={filter === 'all' ? '目前沒有需要指導的學生' : '目前沒有符合此狀態的學生'}
              description={
                filter === 'all'
                  ? '學生送出計畫書後會出現在這裡。'
                  : '切換其他狀態膠囊即可檢視名單。'
              }
            />
          ) : (
            <div className="grid min-w-0 items-start gap-4 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
              <Card className="grid min-w-0 content-start gap-3">
                <h2 className="text-h2 font-bold text-text-primary">班級學生進度名單</h2>
                <ul className="grid min-w-0 gap-2">
                  {items.map((plan) => {
                    const active = plan.id === selectedId;
                    const state = attentionLabel(plan);
                    return (
                      <li key={plan.id} className="min-w-0">
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => selectPlan(plan.id)}
                          className={cx(
                            'grid min-h-16 w-full min-w-0 gap-1 rounded-tile border p-3 text-left focus-ring',
                            active
                              ? 'border-role-teacher bg-role-teacher-soft'
                              : 'border-border-subtle bg-surface-elevated',
                          )}
                        >
                          <span className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="min-w-0 break-words text-title font-bold text-text-primary">
                                {plan.studentName}
                              </span>
                              {active ? <AppIcon icon={Check} className="h-5 w-5 shrink-0" /> : null}
                            </span>
                            <StatusPill tone={state.tone} className="shrink-0">
                              {state.label}
                            </StatusPill>
                          </span>
                          <span className="block min-w-0 break-words text-body text-text-secondary">
                            <span className="block truncate" title={plan.title}>
                              {plan.title}
                            </span>
                            （累計 {plan.totalHours} / {plan.targetHours} 小時）
                          </span>
                          <span
                            className="block min-w-0 line-clamp-2 break-words text-meta text-text-secondary"
                            title={plan.latestLogSummary ?? ''}
                          >
                            {plan.latestLogSummary ?? '尚無每週紀錄'}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>

              {selected ? (
                <Card className="grid min-w-0 content-start gap-4">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Chip>{CATEGORY_LABELS[selected.category]}</Chip>
                      <h2
                        ref={detailTitleRef}
                        tabIndex={-1}
                        className="min-w-0 break-words text-h2 font-bold text-text-primary"
                      >
                        {selected.studentName}：{selected.title}
                      </h2>
                    </div>
                    <StatusPill tone="neutral" className="shrink-0">
                      累計 {selected.totalHours} / {selected.targetHours} 小時
                    </StatusPill>
                  </div>

                  <section className="grid min-w-0 gap-1 rounded-tile border border-border-subtle bg-surface-panel p-3">
                    <h3 className="text-title font-bold text-text-primary">最新學生動態</h3>
                    <p className="break-words text-body text-text-secondary">
                      {selected.latestLogSummary
                        ? `${formatDateTime(selected.latestLogAt)}：${selected.latestLogSummary}`
                        : '已提交計畫書，尚無每週紀錄。'}
                    </p>
                    {selected.latestMood ? (
                      <div className="flex min-w-0 flex-wrap gap-2">
                        <StatusPill tone={MOOD_LABELS[selected.latestMood].tone}>
                          {MOOD_LABELS[selected.latestMood].label}
                        </StatusPill>
                      </div>
                    ) : null}
                  </section>

                  <section className="grid min-w-0 gap-2">
                    <h3 className="text-title font-bold text-text-primary">計畫書摘要</h3>
                    {selected.motivation ? (
                      <p className="break-words text-body text-text-primary">{selected.motivation}</p>
                    ) : null}
                    <MilestoneList
                      milestones={selected.milestones}
                      totalHours={selected.totalHours}
                      showProgress={false}
                    />
                  </section>

                  {selected.status === 'pending_approval' ? (
                    <div className="flex min-w-0 flex-wrap">
                      <AppButton
                        variant="primary"
                        role="teacher"
                        onClick={() => setApproveOpen(true)}
                      >
                        核准計畫書（進入執行階段）
                      </AppButton>
                    </div>
                  ) : selected.approvedAt ? (
                    <div className="grid min-w-0 gap-1">
                      <AppButton variant="secondary" disabled aria-describedby="already-approved-hint">
                        已核准計畫書 ✓
                      </AppButton>
                      <p id="already-approved-hint" className="text-meta text-text-secondary">
                        這份計畫書已經核准
                      </p>
                    </div>
                  ) : null}

                  <section className="grid min-w-0 gap-2">
                    <h3 className="text-title font-bold text-text-primary">
                      一鍵點撥片語（點擊直接送出回覆）
                    </h3>
                    <div className="flex min-w-0 flex-wrap gap-2">
                      {GUIDANCE_PHRASES.map((phrase) => {
                        const isApprove = phrase === APPROVE_PHRASE;
                        const disabledApprove =
                          isApprove && selected.status !== 'pending_approval';
                        const busy = phraseBusy === phrase;
                        return (
                          <AppButton
                            key={phrase}
                            variant="secondary"
                            loading={busy}
                            disabled={disabledApprove || (!!phraseBusy && !busy) || feedbackBusy}
                            aria-describedby={
                              disabledApprove ? 'approve-phrase-hint' : undefined
                            }
                            onClick={() => {
                              if (isApprove) {
                                setApproveOpen(true);
                              } else {
                                void sendFeedback(phrase, true, phrase);
                              }
                            }}
                          >
                            {phrase}
                          </AppButton>
                        );
                      })}
                    </div>
                    {selected.status !== 'pending_approval' ? (
                      <p id="approve-phrase-hint" className="text-meta text-text-secondary">
                        僅待審核的計畫書可以核准
                      </p>
                    ) : null}
                  </section>

                  <section className="grid min-w-0 gap-2">
                    <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
                      給學生的具體回饋
                      <textarea
                        rows={3}
                        className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
                        placeholder="寫下你看到的亮點或下一步建議…"
                        value={feedback}
                        maxLength={500}
                        onChange={(event) => setFeedback(event.target.value)}
                      />
                    </label>
                    {feedbackError ? (
                      <p role="alert" className="break-words text-body font-semibold text-text-primary">
                        {feedbackError}
                      </p>
                    ) : null}
                    <div className="flex min-w-0 flex-wrap">
                      <AppButton
                        variant="outline"
                        loading={feedbackBusy}
                        disabled={!!phraseBusy}
                        onClick={() => void sendFeedback(feedback, false)}
                      >
                        送出回饋
                      </AppButton>
                    </div>
                  </section>

                  <section className="grid min-w-0 gap-2">
                    <h3 className="text-title font-bold text-text-primary">
                      已送出指導回饋（{guidanceList.length}）
                    </h3>
                    {guidanceList.length === 0 ? (
                      <p className="text-body text-text-secondary">尚未送出指導意見。</p>
                    ) : (
                      <ul className="grid min-w-0 gap-1">
                        {guidanceList.map((revision) => (
                          <li key={revision.id} className="min-w-0 break-words text-body text-text-primary">
                            • {revision.reason}{' '}
                            <span className="text-meta tabular-nums text-text-secondary">
                              {formatDateTime(revision.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="grid min-w-0 gap-2 border-t border-border-subtle pt-3">
                    <h3 className="text-title font-bold text-text-primary">每週紀錄</h3>
                    {logs.length === 0 ? (
                      <p className="text-body text-text-secondary">學生還沒有每週紀錄。</p>
                    ) : (
                      <ul className="grid min-w-0 gap-2">
                        {logs.map((log) => {
                          const mood = MOOD_LABELS[log.moodStatus];
                          return (
                            <li
                              key={log.id}
                              className="grid min-w-0 gap-1 rounded-tile border border-border-subtle bg-surface-panel p-3"
                            >
                              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                <p className="text-title font-bold tabular-nums text-text-primary">
                                  第 {log.weekNo} 週・{log.hoursSpent} 小時
                                </p>
                                <StatusPill tone={mood.tone}>{mood.label}</StatusPill>
                              </div>
                              <p className="break-words text-body text-text-secondary">
                                {log.summary}
                              </p>
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                {log.hasPhoto && log.photoReady ? (
                                  <>
                                    <StatusPill tone="live">附實作照片 ✓</StatusPill>
                                    <AppButton
                                      variant="ghost"
                                      loading={logBusyId === log.id}
                                      onClick={() => void downloadLogPhoto(log)}
                                    >
                                      下載照片
                                    </AppButton>
                                  </>
                                ) : null}
                                {log.hasPhoto &&
                                (log.scanStatus === 'pending' || log.scanStatus === 'scanning') ? (
                                  <StatusPill tone="neutral">安全檢查中…</StatusPill>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>

                  <RevisionHistory revisions={selected.revisions} />

                  {approveOpen ? (
                    <ApprovePlanModal
                      open={approveOpen}
                      onClose={() => setApproveOpen(false)}
                      plan={selected}
                      onApproved={(updated) => {
                        applyPlan(updated, true);
                      }}
                    />
                  ) : null}
                </Card>
              ) : (
                <Card>
                  <EmptyState
                    title="請選擇一位學生"
                    description="從左側名單選擇學生後，就能查看里程碑與送出指導回饋。"
                  />
                </Card>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="concept-assessment-panel"
          aria-labelledby="concept-assessment-tab"
          className="grid min-w-0 gap-4"
        >
          <ModuleGate flag="selfAssessmentErrorlog">
            <TeacherSelfAssessmentPanel />
          </ModuleGate>
        </div>
      )}
    </div>
  );
}
