import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Camera, Printer, Zap } from 'lucide-react';
import type { ErrorCause, ErrorNotebookEntry } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { ERROR_CAUSES } from '../../lib/learning-blocks-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { AppIcon } from '../../components/AppIcon.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { ModuleGate, useModuleFlags, useModuleFlagsLoading } from '../../components/ui/ModuleGate.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { CauseChips } from '../../components/learning-blocks/CauseChips.js';
import { ErrorEntryCard } from '../../components/learning-blocks/ErrorEntryCard.js';
import { StepHintPanel } from '../../components/learning-blocks/StepHintPanel.js';
import { CaptureErrorModal } from '../../components/learning-blocks/CaptureErrorModal.js';
import { PrintExportModal } from '../../components/learning-blocks/PrintExportModal.js';
import { SelfAssessmentSection } from '../../components/learning-blocks/SelfAssessmentSection.js';
import type { AssessmentPreset } from '../../components/learning-blocks/SelfAssessmentSection.js';
import { cx } from '../../components/ui/cx.js';

const POLL_INTERVAL_MS = 3000;
const POLL_MAX_ATTEMPTS = 20;

const FILTER_CHIP =
  'inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary';
const FILTER_CHIP_ACTIVE =
  'border-role-student bg-surface-elevated font-bold text-role-student-strong';

type NotebookTab = 'notebook' | 'assessment';

export function StudentErrorNotebookPage() {
  return (
    <RoleShell>
      <StudentErrorNotebookGate />
    </RoleShell>
  );
}

function StudentErrorNotebookGate() {
  const flags = useModuleFlags();
  const flagsLoading = useModuleFlagsLoading();
  if (flagsLoading) return <Skeleton rows={2} label="模組設定載入中" />;
  if (!flags.selfAssessmentErrorlog) {
    return (
      <Card>
        <p className="text-title font-bold text-text-primary">錯題本與自測功能尚未開啟</p>
        <p className="mt-1 text-body text-text-secondary">
          請向學校確認學習模組設定，開啟後就能使用個人錯題本與自我評測。
        </p>
      </Card>
    );
  }
  return (
    <ModuleGate flag="selfAssessmentErrorlog">
      <StudentErrorNotebookContent />
    </ModuleGate>
  );
}

function isDue(entry: ErrorNotebookEntry, now: number): boolean {
  if (!entry.nextReviewAt) return true;
  const due = new Date(entry.nextReviewAt).getTime();
  return Number.isNaN(due) || due <= now;
}

function StudentErrorNotebookContent() {
  const [tab, setTab] = useState<NotebookTab>('notebook');
  const [entries, setEntries] = useState<ErrorNotebookEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [subjectFilter, setSubjectFilter] = useState('全部科目');
  const [unitFilter, setUnitFilter] = useState('');
  const [causeFilter, setCauseFilter] = useState<ErrorCause | ''>('');
  const [dueOnly, setDueOnly] = useState(false);
  const [hintEntryId, setHintEntryId] = useState<string | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [preset, setPreset] = useState<AssessmentPreset | null>(null);
  const [pollTick, setPollTick] = useState(0);
  const tabRefs = useRef<Record<NotebookTab, HTMLButtonElement | null>>({
    notebook: null,
    assessment: null,
  });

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
      .listErrorNotebookEntries({}, token)
      .then((response) => {
        if (!active) return;
        setEntries(response.items);
        setHintEntryId((current) => current ?? response.items[0]?.id ?? null);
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

  const list = entries ?? [];

  const subjects = useMemo(
    () => Array.from(new Set(list.map((entry) => entry.subject))),
    [list],
  );
  const units = useMemo(
    () =>
      Array.from(
        new Set(
          list
            .filter((entry) => subjectFilter === '全部科目' || entry.subject === subjectFilter)
            .map((entry) => entry.unitName),
        ),
      ),
    [list, subjectFilter],
  );

  const now = Date.now();
  const baseFiltered = list.filter((entry) => {
    if (subjectFilter !== '全部科目' && entry.subject !== subjectFilter) return false;
    if (unitFilter && entry.unitName !== unitFilter) return false;
    if (causeFilter && !entry.causes.includes(causeFilter)) return false;
    return true;
  });
  const dueCount = baseFiltered.filter((entry) => isDue(entry, now)).length;
  const filteredEntries = dueOnly ? baseFiltered.filter((entry) => isDue(entry, now)) : baseFiltered;

  const hasPendingPhoto = list.some(
    (entry) => entry.hasPhoto && (entry.scanStatus === 'pending' || entry.scanStatus === 'scanning'),
  );

  useEffect(() => {
    if (!hasPendingPhoto || pollTick >= POLL_MAX_ATTEMPTS) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await apiClient.listErrorNotebookEntries({});
        if (!cancelled) setEntries(response.items);
      } catch {
        // 下一輪再試
      } finally {
        if (!cancelled) setPollTick((value) => value + 1);
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasPendingPhoto, pollTick]);

  function updateEntry(next: ErrorNotebookEntry) {
    setEntries((current) =>
      current ? current.map((item) => (item.id === next.id ? next : item)) : current,
    );
  }

  function resetFilters() {
    setSubjectFilter('全部科目');
    setUnitFilter('');
    setCauseFilter('');
    setDueOnly(false);
  }

  const hintEntry = filteredEntries.find((entry) => entry.id === hintEntryId) ?? null;

  function switchTab(next: NotebookTab) {
    setTab(next);
    if (next === 'notebook') setPreset(null);
  }

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next: NotebookTab = tab === 'notebook' ? 'assessment' : 'notebook';
    switchTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="grid min-w-0 gap-4">
      <PageTitleCard
        role="student"
        badge="我的學習"
        title="錯題本與自測"
        description="依段考範圍自主篩選；預設遮蔽詳解，先自己重算再核對。"
      />

      <div
        role="tablist"
        aria-label="錯題本與自測分區"
        className="grid min-w-0 grid-cols-2 gap-2"
      >
        <button
          ref={(node) => {
            tabRefs.current.notebook = node;
          }}
          type="button"
          role="tab"
          id="notebook-tab"
          aria-selected={tab === 'notebook'}
          aria-controls="notebook-panel"
          tabIndex={tab === 'notebook' ? 0 : -1}
          onClick={() => switchTab('notebook')}
          onKeyDown={onTabKeyDown}
          className={cx(
            'min-h-12 rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
            tab === 'notebook' && FILTER_CHIP_ACTIVE,
          )}
        >
          我的錯題本
        </button>
        <button
          ref={(node) => {
            tabRefs.current.assessment = node;
          }}
          type="button"
          role="tab"
          id="assessment-tab"
          aria-selected={tab === 'assessment'}
          aria-controls="assessment-panel"
          tabIndex={tab === 'assessment' ? 0 : -1}
          onClick={() => switchTab('assessment')}
          onKeyDown={onTabKeyDown}
          className={cx(
            'min-h-12 rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
            tab === 'assessment' && FILTER_CHIP_ACTIVE,
          )}
        >
          單元自我評測
        </button>
      </div>

      {tab === 'notebook' ? (
        <div
          role="tabpanel"
          id="notebook-panel"
          aria-labelledby="notebook-tab"
          className="grid min-w-0 gap-4"
        >
          {loading ? (
            <Skeleton rows={3} label="錯題資料載入中" />
          ) : error ? (
            <ErrorState
              title="載入錯題資料失敗"
              message={error}
              onRetry={() => setReloadToken((value) => value + 1)}
            />
          ) : (
            <>
              <div className="grid min-w-0 gap-3">
                <div role="group" aria-label="科目篩選" className="flex min-w-0 flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={subjectFilter === '全部科目'}
                    onClick={() => {
                      setSubjectFilter('全部科目');
                      setUnitFilter('');
                    }}
                    className={cx(FILTER_CHIP, subjectFilter === '全部科目' && FILTER_CHIP_ACTIVE)}
                  >
                    全部科目
                  </button>
                  {subjects.map((subject) => (
                    <button
                      key={subject}
                      type="button"
                      aria-pressed={subjectFilter === subject}
                      onClick={() => {
                        setSubjectFilter(subject);
                        setUnitFilter('');
                      }}
                      className={cx(FILTER_CHIP, subjectFilter === subject && FILTER_CHIP_ACTIVE)}
                    >
                      {subject}
                    </button>
                  ))}
                </div>

                <label className="grid max-w-md min-w-0 gap-1 text-title font-semibold text-text-primary">
                  單元
                  <select
                    aria-label="選擇單元"
                    className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
                    value={unitFilter}
                    onChange={(event) => setUnitFilter(event.target.value)}
                  >
                    <option value="">全部單元</option>
                    {units.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </label>

                <div role="group" aria-label="錯因篩選" className="flex min-w-0 flex-wrap gap-2">
                  <button
                    type="button"
                    aria-pressed={causeFilter === ''}
                    onClick={() => setCauseFilter('')}
                    className={cx(FILTER_CHIP, causeFilter === '' && FILTER_CHIP_ACTIVE)}
                  >
                    全部錯因
                  </button>
                  <CauseChips
                    causes={ERROR_CAUSES}
                    selected={causeFilter ? [causeFilter] : []}
                    ariaLabel="錯因篩選晶片"
                    onToggle={(cause) => setCauseFilter((current) => (current === cause ? '' : cause))}
                  />
                </div>

                <div className="grid min-w-0 gap-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={dueOnly}
                      onClick={() => setDueOnly((value) => !value)}
                      className={cx(FILTER_CHIP, "gap-2", dueOnly && FILTER_CHIP_ACTIVE)}
                    >
                      <AppIcon icon={CalendarClock} />
                      建議今日回顧 {dueCount} 題
                    </button>
                    <AppButton
                      variant="secondary"
                      icon={<AppIcon icon={Zap} />}
                      onClick={() => {
                        setPreset({
                          subject: subjectFilter === '全部科目' ? null : subjectFilter,
                          unitName: unitFilter || null,
                        });
                        setTab('assessment');
                      }}
                    >
                      依目前範圍組卷抽考
                    </AppButton>
                  </div>
                  <p className="break-words text-meta text-text-secondary">
                    建議僅供參考；段考範圍請用上方科目與單元篩選。
                  </p>
                  {dueOnly ? (
                    <p className="break-words text-meta text-text-secondary">
                      包含還沒複習過的題目，以及今天該複習的題目。
                    </p>
                  ) : null}
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <AppButton
                    variant="secondary"
                    icon={<AppIcon icon={Printer} />}
                    onClick={() => {
                      if (filteredEntries.length === 0) {
                        setExportNotice('目前範圍沒有可匯出的錯題');
                        return;
                      }
                      setExportNotice(null);
                      setPrintOpen(true);
                    }}
                  >
                    匯出紙本複習卷（題解分離）
                  </AppButton>
                  {list.length > 0 ? (
                    <AppButton
                      variant="primary"
                      role="student"
                      icon={<AppIcon icon={Camera} />}
                      onClick={() => setCaptureOpen(true)}
                    >
                      10 秒拍題收錄錯題
                    </AppButton>
                  ) : null}
                </div>
                <p aria-live="polite" className="text-meta tabular-nums text-text-secondary">
                  符合條件 {filteredEntries.length} 題
                </p>
                {exportNotice ? (
                  <p role="status" className="text-body text-text-secondary">
                    {exportNotice}
                  </p>
                ) : null}
              </div>

              {list.length === 0 ? (
                <EmptyState
                  title="還沒有錯題"
                  description="按「10 秒拍題收錄錯題」，拍一張考卷照片就能開始。"
                  action={
                    <AppButton
                      variant="primary"
                      role="student"
                      icon={<AppIcon icon={Camera} />}
                      onClick={() => setCaptureOpen(true)}
                    >
                      10 秒拍題收錄錯題
                    </AppButton>
                  }
                />
              ) : filteredEntries.length === 0 ? (
                <EmptyState
                  title="沒有符合篩選條件的錯題"
                  description="放寬科目、單元或錯因篩選即可看到更多題目。"
                  action={
                    <AppButton variant="secondary" onClick={resetFilters}>
                      清除篩選
                    </AppButton>
                  }
                />
              ) : (
                <div className="grid min-w-0 items-start gap-4 min-[900px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                  <ul className="grid min-w-0 gap-4">
                    {filteredEntries.map((entry) => (
                      <li key={entry.id} className="min-w-0">
                        <ErrorEntryCard
                          entry={entry}
                          onUpdated={updateEntry}
                          onSelectHint={(next) => setHintEntryId(next.id)}
                          hintSelected={hintEntry?.id === entry.id}
                        />
                      </li>
                    ))}
                  </ul>
                  <ModuleGate flag="aiTutor">
                    <StepHintPanel entry={hintEntry} />
                  </ModuleGate>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="assessment-panel"
          aria-labelledby="assessment-tab"
          className="grid min-w-0 gap-4"
        >
          <SelfAssessmentSection preset={preset} />
        </div>
      )}

      <CaptureErrorModal
        open={captureOpen}
        onClose={() => setCaptureOpen(false)}
        subjects={subjects}
        onCreated={(entry) => {
          setEntries((current) => [entry, ...(current ?? [])]);
          setHintEntryId(entry.id);
        }}
      />
      <PrintExportModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        entries={filteredEntries}
        subjectFilter={subjectFilter}
        unitFilter={unitFilter}
      />
    </div>
  );
}
