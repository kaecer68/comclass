import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Images, Lock, LockOpen, Map as MapIcon, Presentation, Share2 } from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import type {
  AiTutorSettings,
  FieldAssetItem,
  ProjectedRoomState,
  PreClassSummary,
  ProjectedLessonBlock,
  ProjectedSubmission,
  WhiteboardDocumentsResponse,
} from '@comclass/contracts';
import { SessionWsClient } from '../lib/ws-client.js';
import { getToken } from '../lib/api-client.js';
import { readStoredSessionToken } from '../lib/stored-session.js';
import { useWhiteboardDocuments } from '../lib/use-whiteboards.js';
import { WhiteboardGrid } from '../components/WhiteboardGrid.js';
import { RemoteParticipationPanel } from '../components/RemoteParticipationPanel.js';
import { RecordingPanel } from '../components/RecordingPanel.js';
import {
  LazyMediaRoomPanel as MediaRoomPanel,
  type MediaRoomStatus,
  type MediaStage,
} from '../components/LazyMediaRoomPanel.js';
import {
  MEDIA_LAYOUT_HINTS,
  MEDIA_LAYOUT_LABELS,
  MEDIA_LAYOUT_ORDER,
  type MediaLayout,
} from '../components/media/media-layout.js';
import { SessionShell, type SessionConnectionStatus } from '../components/session/SessionShell.js';
import { SessionTabs, type SessionTabPanel } from '../components/session/SessionTabs.js';
import { ProjectorStatusPanel } from '../components/ProjectorStatusPanel.js';
import { AppIcon } from '../components/AppIcon.js';

const WhiteboardPanel = lazy(() =>
  import('../components/WhiteboardPanel.js').then((module) => ({
    default: module.WhiteboardPanel,
  })),
);
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { useCountdown } from '../lib/use-countdown.js';
import { SESSION_STATUS_LABELS } from '../lib/status-labels.js';

export interface LeadConsoleViewProps {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
  onEndSession?: () => void;
  whiteboardToken?: string;
  sessionToken?: string;
  whiteboards?: WhiteboardDocumentsResponse | null;
  onReloadWhiteboards?: () => void;
  preClassSummary?: PreClassSummary | null;
  onBackToWorkspace?: () => void;
  /** 即時連線狀態，顯示在課堂外殼頁首 */
  connectionStatus?: SessionConnectionStatus;
}

function orderedBlocks(state: ProjectedRoomState) {
  return [...state.blocksSummary].sort((left, right) => left.order - right.order);
}

/**
 * 課堂狀態標籤：全站共用 status-labels 的同一份對照，
 * 只有「已下課」多一個唯讀註記，避免各頁各寫一套。
 */
function statusLabel(status: ProjectedRoomState['status']): string {
  const base = SESSION_STATUS_LABELS[status];
  return status === 'ended' ? `${base} · 唯讀` : base;
}

/** 授課畫面分區 */
const LEAD_TAB_IDS = ['teaching', 'students', 'media', 'recording', 'field'] as const;
type LeadTabId = (typeof LEAD_TAB_IDS)[number];

function isLeadTabId(id: string): id is LeadTabId {
  return (LEAD_TAB_IDS as readonly string[]).includes(id);
}

type ProjectedQuizBlock = Extract<ProjectedLessonBlock, { type: 'quiz' }>;

function QuizStatistics({
  block,
  submissions,
}: {
  block: ProjectedQuizBlock;
  submissions: ProjectedSubmission[];
}) {
  const blockSubmissions = submissions.filter(
    (submission) => submission.blockId === block.id,
  );
  const total = blockSubmissions.length;

  return (
    <section aria-label="測驗統計" className="mt-4 rounded-2xl bg-surface-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">測驗統計</h3>
        <span className="text-sm text-text-secondary">{total} 份作答</span>
      </div>
      <div className="mt-3 grid gap-4">
        {block.payload.questions.map((question) => {
          if (question.kind === 'short_text') {
            const answers = blockSubmissions
              .map((submission) => submission.answers[question.id])
              .filter((value): value is string => typeof value === 'string' && value.length > 0);
            return (
              <div key={question.id}>
                <p className="font-semibold">{question.prompt}</p>
                <p className="mt-1 text-sm text-text-secondary">
                  {answers.length} 份簡答
                </p>
                {answers.slice(0, 3).map((answer, index) => (
                  <p key={`${question.id}-${index}`} className="mt-1 rounded-lg bg-surface-elevated px-3 py-2 text-sm">
                    {answer}
                  </p>
                ))}
              </div>
            );
          }

          return (
            <div key={question.id}>
              <p className="font-semibold">{question.prompt}</p>
              <div className="mt-2 grid gap-2">
                {question.options.map((option, index) => {
                  const count = blockSubmissions.filter((submission) => {
                    const value = submission.answers[question.id];
                    return question.kind === 'multi_choice'
                      ? Array.isArray(value) && value.includes(index)
                      : value === index;
                  }).length;
                  const percentage = total === 0 ? 0 : Math.round((count / total) * 100);
                  return (
                    <div
                      key={`${question.id}-${index}`}
                      aria-label={`${option} ${count} 票`}
                      className="grid grid-cols-[minmax(6rem,1fr)_2fr_auto] items-center gap-2 text-sm"
                    >
                      <span className="truncate">{option}</span>
                      <div className="h-3 overflow-hidden rounded-full bg-surface-canvas">
                        <div
                          className="h-3 rounded-full bg-accent-primary"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                      <span className="tabular-nums">{count} 票</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function PreClassRadar({ summary }: { summary: PreClassSummary }) {
  if (summary.blocks.length === 0) return null;
  return (
    <GlassPanel className="mt-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">課前學情雷達</h2>
        <span className="text-sm text-text-secondary">
          {summary.submittedStudentCount}/{summary.studentCount} 位學生已作答
        </span>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {summary.blocks.map((block) => (
          <div key={block.blockId} className="rounded-2xl bg-surface-panel p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold">{block.title}</h3>
              <span className="text-sm text-text-secondary">{block.submittedCount} 份</span>
            </div>
            <div className="mt-2 grid gap-3">
              {block.questions.map((question) => (
                <div key={question.questionId}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{question.prompt}</p>
                    <span className="text-xs text-text-secondary">
                      正確 {question.correctCount}/{question.responseCount}
                    </span>
                  </div>
                  {question.optionCounts ? (
                    <div className="mt-2 grid gap-1">
                      {question.optionCounts.map((option) => {
                        const percentage =
                          question.responseCount === 0
                            ? 0
                            : Math.round((option.count / question.responseCount) * 100);
                        return (
                          <div
                            key={`${question.questionId}-${option.index}`}
                            className="grid grid-cols-[minmax(5rem,1fr)_2fr_auto] items-center gap-2 text-sm"
                          >
                            <span className="truncate">{option.label}</span>
                            <div className="h-2 overflow-hidden rounded-full bg-surface-canvas">
                              <div
                                className="h-2 rounded-full bg-accent-primary"
                                style={{ width: `${percentage}%` }}
                              />
                            </div>
                            <span className="tabular-nums">{option.count}</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </GlassPanel>
  );
}

export function LeadConsoleView({
  state,
  onSendCommand,
  onEndSession,
  whiteboardToken,
  sessionToken,
  whiteboards = null,
  onReloadWhiteboards,
  preClassSummary = null,
  onBackToWorkspace,
  connectionStatus = 'connected',
}: LeadConsoleViewProps) {
  const countdown = useCountdown(state.timer);
  const [aiSettings, setAiSettings] = useState<AiTutorSettings | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  /** 目前所在的授課畫面分區；預設停在授課，不會自動跳到課堂視訊。 */
  const [activeTab, setActiveTab] = useState<LeadTabId>('teaching');
  /** 課堂視訊目前是否已加入；切到其他分區時仍需顯示進行中提示。 */
  const [mediaStage, setMediaStage] = useState<MediaStage>('idle');
  /** 課堂視訊的版面模式；切換只換畫面位置，不會重連視訊房間。 */
  const [mediaLayout, setMediaLayout] = useState<MediaLayout>('side-by-side');
  /** 視訊狀態由 MediaRoomPanel 回報，讓分區控制與錄影快捷看得到真實狀態。 */
  const [mediaStatus, setMediaStatus] = useState<MediaRoomStatus | null>(null);
  /** 錄影狀態由錄影面板回報（不自行猜測後端狀態）。 */
  const [recordingStatus, setRecordingStatus] = useState<{
    active: boolean;
    startedAt: number | null;
  }>({ active: false, startedAt: null });

  function changeTab(id: string) {
    if (isLeadTabId(id)) setActiveTab(id);
  }

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    void apiClient
      .getAiTutorSettings(state.sessionId, token)
      .then((next) => {
        if (!cancelled) setAiSettings(next);
      })
      .catch(() => {
        if (!cancelled) setAiSettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [state.sessionId]);

  async function updateAiSettings(patch: { enabled?: boolean; maxHintLevel?: number }) {
    const token = getToken();
    if (!token || aiBusy) return;
    setAiBusy(true);
    try {
      const next = await apiClient.updateAiTutorSettings(state.sessionId, patch, token);
      setAiSettings(next);
    } finally {
      setAiBusy(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      // 分頁列用左右方向鍵切換分區，不要同時切換教學活動。
      if (target instanceof HTMLElement && target.closest('[role="tablist"]')) return;
      const blocks = orderedBlocks(state);
      const index = blocks.findIndex((block) => block.id === state.activeBlockId);
      if (event.key === 'ArrowRight' && index >= 0 && index < blocks.length - 1) {
        onSendCommand('control.goto_block', { blockId: blocks[index + 1]?.id });
      }
      if (event.key === 'ArrowLeft' && index > 0) {
        onSendCommand('control.goto_block', { blockId: blocks[index - 1]?.id });
      }
      if (event.key === 'l') {
        onSendCommand('control.set_lock', { locked: !state.screenLocked });
      }
      if (event.key === 'a') {
        onSendCommand('control.set_anonymous', { anonymous: !state.projectorAnonymous });
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, onSendCommand]);

  const blocks = orderedBlocks(state);
  const activeIndex = blocks.findIndex((block) => block.id === state.activeBlockId);
  const raisedHands = state.participants.filter((participant) => participant.handRaised);
  const submissions = state.submissions ?? [];
  const readOnly = state.status === 'ended';
  /**
   * 頁首標題優先顯示「班級・教案」名稱；取不到名稱才退回課堂代碼，
   * 讓教師一眼看出自己在哪一堂課而不是只看到一串代碼。
   */
  const [sessionLabel, setSessionLabel] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    void apiClient
      .listSessions({}, token)
      .then((rows) => {
        if (cancelled) return;
        const row = rows.find((item) => item.id === state.sessionId);
        const parts = [row?.courseName, row?.lessonTitle].filter(
          (value): value is string => Boolean(value && value.trim()),
        );
        setSessionLabel(parts.length > 0 ? parts.join('・') : null);
      })
      .catch(() => {
        if (!cancelled) setSessionLabel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [state.sessionId]);

  const sessionTitle =
    sessionLabel ?? (state.joinCode ? `課堂代碼 ${state.joinCode}` : '課堂');
  const students = state.participants.filter((participant) => participant.role === 'student');
  const studentCount = students.length;

  const panels: SessionTabPanel[] = [
    {
      id: 'teaching',
      label: '授課',
      hint: '授課控制：目前內容、白板、鎖定學生畫面、匿名與計時。',
      content: (
        <div className="grid gap-3">
          <GlassPanel className="rounded-2xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={state.screenLocked ? 'lock' : 'primary'}
                  disabled={readOnly}
                  onClick={() => onSendCommand('control.set_lock', { locked: !state.screenLocked })}
                >
                  <AppIcon icon={state.screenLocked ? LockOpen : Lock} />
                  {state.screenLocked ? '解除鎖定' : '鎖定學生畫面'}
                </Button>
                <Button
                  variant="secondary"
                  disabled={readOnly}
                  onClick={() =>
                    onSendCommand('control.set_anonymous', {
                      anonymous: !state.projectorAnonymous,
                    })
                  }
                >
                  {state.projectorAnonymous ? '匿名開關：開' : '匿名開關：關'}
                </Button>
                {[1, 3, 5].map((minutes) => (
                  <Button
                    key={minutes}
                    variant="ghost"
                    disabled={readOnly}
                    onClick={() =>
                      onSendCommand('control.set_timer', {
                        durationSeconds: minutes * 60,
                        running: true,
                      })
                    }
                  >
                    {minutes} 分
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  disabled={readOnly}
                  onClick={() => onSendCommand('control.set_timer', { endsAtMs: null, running: false })}
                >
                  停止計時
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
                {countdown ? <span>倒數 {countdown}</span> : null}
                <span>{statusLabel(state.status)}</span>
                <span>投影配對碼 {state.pairingCode}</span>
                <span>課堂代碼 {state.joinCode}</span>
                {aiSettings ? (
                  <>
                    <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-panel px-3">
                      <input
                        type="checkbox"
                        checked={aiSettings.enabled}
                        disabled={readOnly || aiBusy}
                        onChange={(event) => void updateAiSettings({ enabled: event.target.checked })}
                      />
                      AI 助教
                    </label>
                    <label className="flex min-h-12 items-center gap-2 rounded-xl bg-surface-panel px-3">
                      提示上限
                      <select
                        className="min-h-12 rounded-lg border border-border-subtle bg-surface-canvas px-2"
                        value={aiSettings.maxHintLevel}
                        disabled={readOnly || aiBusy}
                        onChange={(event) =>
                          void updateAiSettings({ maxHintLevel: Number(event.target.value) })
                        }
                      >
                        {[0, 1, 2, 3].map((level) => (
                          <option key={level} value={level}>
                            {level}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : null}
                {state.status === 'scheduled' ? (
                  <Button
                    variant="secondary"
                    onClick={() => onSendCommand('control.open_pre_class', {})}
                  >
                    開放課前預習
                  </Button>
                ) : null}
                {state.status === 'scheduled' || state.status === 'pre_class' ? (
                  <Button onClick={() => onSendCommand('control.start_session', {})}>
                    開始上課
                  </Button>
                ) : null}
              </div>
            </div>
          </GlassPanel>

          {preClassSummary ? <PreClassRadar summary={preClassSummary} /> : null}

          <div className="grid gap-3 lg:grid-cols-[minmax(0,20fr)_minmax(0,55fr)]">
            <GlassPanel className="rounded-2xl p-3">
              <h2 className="text-lg font-bold">教學時間軸</h2>
              {readOnly ? (
                <p className="mt-1 text-sm text-text-secondary">
                  課後回放：可切換教學活動，作答與其他控制已停用。
                </p>
              ) : null}
              <div className="mt-2 grid gap-2">
                {blocks.map((block, index) => (
                  <Button
                    key={block.id}
                    variant={index === activeIndex ? 'primary' : 'secondary'}
                    className="justify-start text-left"
                    onClick={() => onSendCommand('control.goto_block', { blockId: block.id })}
                  >
                    <span className="mr-2 rounded-full bg-surface-panel px-2 text-sm text-text-primary">
                      {index + 1}
                    </span>
                    {block.title}
                  </Button>
                ))}
              </div>
            </GlassPanel>

            <GlassPanel className="rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xl font-bold">目前內容</h2>
                <span className="rounded-full bg-accent-live px-3 py-1 text-sm font-bold text-on-accent">
                  {state.observerCount > 0
                    ? `觀課 ${state.observerCount} 人`
                    : statusLabel(state.status)}
                </span>
              </div>

              {state.activeBlock ? (
                <div className="mt-3 rounded-2xl bg-surface-panel p-4">
                  <h3 className="text-2xl font-bold">{state.activeBlock.title}</h3>
                  {state.activeBlock.type === 'presentation' ? (
                    <div className="mt-3 grid gap-2">
                      {state.activeBlock.payload.slides.map((slide, index) => (
                        <div key={slide.id ?? index} className="rounded-xl bg-surface-elevated p-3">
                          <p className="text-lg font-semibold">{slide.title}</p>
                          <p className="whitespace-pre-wrap text-text-secondary">{slide.markdown}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {state.activeBlock.type === 'whiteboard' ? (
                    <div className="mt-4 rounded-2xl bg-surface-elevated p-3">
                      {whiteboardToken ? (
                        <LeadWhiteboard
                          state={state}
                          token={whiteboardToken}
                          whiteboards={whiteboards}
                          onSendCommand={onSendCommand}
                          onReload={onReloadWhiteboards}
                        />
                      ) : (
                        <p className="p-4 text-text-secondary">白板連線資訊遺失，請重新開課。</p>
                      )}
                    </div>
                  ) : null}
                  {state.activeBlock.type === 'quiz' ? (
                    <div className="mt-3 grid gap-2">
                      {state.activeBlock.payload.questions.map((question) => (
                        <p key={question.id} className="rounded-xl bg-surface-elevated p-3">
                          {question.prompt}
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="mt-4 text-text-secondary">尚未選擇教學活動</p>
              )}

              {state.activeBlock?.type === 'quiz' ? (
                <QuizStatistics block={state.activeBlock} submissions={submissions} />
              ) : null}

              <div className="mt-4">
                <h3 className="font-bold">作答與作品</h3>
                <div className="mt-2 grid gap-2">
                  {submissions.length === 0 ? (
                    <p className="text-text-secondary">尚未收到作答</p>
                  ) : null}
                  {submissions.map((submission) => (
                    <div
                      key={submission.submissionId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-elevated p-3"
                    >
                      <span className="font-semibold">{submission.authorLabel}</span>
                      <code className="text-sm text-text-secondary">{JSON.stringify(submission.answers)}</code>
                      <Button
                        variant="secondary"
                        disabled={readOnly}
                        onClick={() =>
                          onSendCommand('control.spotlight', {
                            submissionId: submission.submissionId,
                          })
                        }
                      >
                        <AppIcon icon={Share2} />
                        匿名投影分享
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
              <h2 className="mt-5 text-lg font-bold">教師備註</h2>
              <p className="mt-2 whitespace-pre-wrap rounded-xl bg-surface-panel p-3 text-text-secondary">
                {state.activeBlock?.teacherOnlyNotes ?? '此教學活動沒有教師備註'}
              </p>
            </GlassPanel>
          </div>
        </div>
      ),
    },
    {
      id: 'students',
      label: '學生',
      hint: '進班學生、遠距參與、等候室、發言權、出席與待協助學生。',
      badge: raisedHands.length > 0 ? `${raisedHands.length} 人舉手` : undefined,
      content: (
        <div className="grid gap-3">
          <GlassPanel className="rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">進班學生</h2>
              <span className="text-sm text-text-secondary">{students.length} 人</span>
            </div>
            {students.length === 0 ? (
              <p className="mt-2 text-text-secondary">目前沒有學生進班。</p>
            ) : null}
            <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {students.map((participant) => (
                <div
                  key={participant.participantId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-panel px-3 py-2"
                >
                  <span className="font-semibold">{participant.displayName}</span>
                  <span className="text-sm text-text-secondary">{participant.anonAlias}</span>
                  <span className="flex flex-wrap items-center gap-1 text-xs">
                    {!participant.connected ? (
                      <span className="rounded-full bg-surface-elevated px-2 py-1">已離線</span>
                    ) : null}
                    {participant.speakingAllowed ? (
                      <span className="rounded-full bg-accent-live px-2 py-1 text-on-accent">可發言</span>
                    ) : null}
                    {participant.speakingRequested ? (
                      <span className="rounded-full bg-surface-elevated px-2 py-1">申請發言</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          </GlassPanel>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,20fr)_minmax(0,55fr)]">
            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-lg font-bold">待協助學生</h2>
              <div className="mt-2 grid gap-2">
                {raisedHands.length === 0 ? <p className="text-text-secondary">目前無人舉手</p> : null}
                {raisedHands.map((participant) => (
                  <div
                    key={participant.participantId}
                    className="rounded-xl bg-accent-warn p-3 text-on-accent"
                  >
                    <p className="font-bold">{participant.displayName}</p>
                    <p className="text-sm">{participant.anonAlias}</p>
                  </div>
                ))}
              </div>
            </GlassPanel>
            <div className="min-w-0">
              <RemoteParticipationPanel
                sessionId={state.sessionId}
                sessionStatus={state.status}
              />
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'media',
      label: '課堂視訊',
      hint: '視訊版面與狀態控制；視訊畫面固定顯示在右側（手機在上方），切換版面不會中斷連線。',
      badge: mediaStage === 'idle' ? undefined : '進行中',
      content: (
        <div className="grid gap-3">
          <GlassPanel className="rounded-2xl p-4">
            <h2 className="text-lg font-bold">課堂視訊控制</h2>
            <p className="mt-1 text-sm text-text-secondary" role="status" aria-live="polite">
              {mediaStatus?.statusText ?? '尚未加入視訊。'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {MEDIA_LAYOUT_ORDER.map((option) => (
                <Button
                  key={option}
                  variant={mediaLayout === option ? 'primary' : 'secondary'}
                  className="min-h-12"
                  aria-pressed={mediaLayout === option}
                  onClick={() => setMediaLayout(option)}
                >
                  {MEDIA_LAYOUT_LABELS[option]}
                </Button>
              ))}
            </div>
            <p className="mt-2 text-sm text-text-secondary">{MEDIA_LAYOUT_HINTS[mediaLayout]}</p>
            {mediaStatus && mediaStatus.stage === 'joined' ? (
              <p className="mt-1 text-sm text-text-secondary">
                視訊房間已有 {mediaStatus.participantCount} 人參與。
              </p>
            ) : null}
          </GlassPanel>
        </div>
      ),
    },
    {
      id: 'recording',
      label: '錄影',
      hint: '開始或停止錄影，處理字幕與發布。',
      content: (
        <div className="grid gap-3">
          <RecordingPanel
            sessionId={state.sessionId}
            sessionStatus={state.status}
            onStatusChange={setRecordingStatus}
          />
        </div>
      ),
    },
    {
      id: 'field',
      label: '外景',
      hint: '指派外景任務並查看回傳素材。',
      badge: '即將推出',
      content: (
        <div className="grid gap-3">
          <FieldPanel state={state} onSendCommand={onSendCommand} />
          <p className="rounded-2xl bg-surface-panel px-3 py-2 text-sm text-text-secondary">
            外景任務指揮與素材照片牆已可用；觀課者管理與公開觀課即將推出，目前只顯示觀課人數。
          </p>
        </div>
      ),
    },
  ];

  return (
    <SessionShell
      courseName={sessionTitle}
      roleLabel="教師"
      connectionStatus={connectionStatus}
      studentCount={studentCount}
      onBackToWorkspace={onBackToWorkspace}
      backLabel="返回教師工作台"
      onLeaveSession={onEndSession ? () => onEndSession() : undefined}
      leaveLabel={readOnly ? '已下課' : '下課'}
      leaveHint="下課後學生端會進入唯讀回放，之後仍可從課堂管理重新進入。"
      leaveDisabled={readOnly}
      mediaLayout="split"
      media={
        <div className="grid gap-2">
          {mediaStage !== 'idle' && activeTab !== 'media' ? (
            <GlassPanel className="rounded-2xl p-3">
              <div
                className="flex flex-wrap items-center justify-between gap-2"
                role="status"
                aria-live="polite"
              >
                <p className="font-semibold">視訊進行中</p>
                <Button
                  variant="secondary"
                  className="min-h-12"
                  onClick={() => setMediaLayout('side-by-side')}
                >
                  回到視訊
                </Button>
              </div>
            </GlassPanel>
          ) : null}
          <MediaRoomPanel
            sessionId={state.sessionId}
            sessionStatus={state.status}
            sessionToken={sessionToken}
            layout={mediaLayout}
            onLayoutChange={setMediaLayout}
            onStageChange={setMediaStage}
            onStatusChange={setMediaStatus}
            recording={recordingStatus}
            onOpenRecording={() => setActiveTab('recording')}
          />
        </div>
      }
      primary={
        <div className="grid gap-3">
          <ProjectorStatusPanel
            state={state}
            disabled={readOnly}
            whiteboardToken={whiteboardToken}
            whiteboards={whiteboards}
            onSetView={(view) => onSendCommand('control.set_view', { view })}
          />
          <SessionTabs
            panels={panels}
            activeTabId={activeTab}
            onTabChange={changeTab}
            label="授課畫面分區"
          />
        </div>
      }
    />
  );
}

function LeadWhiteboard({
  state,
  token,
  whiteboards,
  onSendCommand,
  onReload,
}: {
  state: ProjectedRoomState;
  token: string;
  whiteboards: WhiteboardDocumentsResponse | null;
  onSendCommand: (type: string, payload: unknown) => void;
  onReload?: () => void;
}) {
  const block = state.activeBlock;
  if (!block || block.type !== 'whiteboard') return null;
  const mode = block.payload.mode;

  if (!whiteboards) {
    return <p className="p-4 text-text-secondary">白板資訊載入中…</p>;
  }

  if (mode === 'group') {
    return (
      <GroupMonitor
        state={state}
        token={token}
        whiteboards={whiteboards}
        onSendCommand={onSendCommand}
        onReload={onReload}
      />
    );
  }

  const documents = whiteboards.documents.filter(
    (document) => document.blockId === block.id,
  );
  if (mode === 'individual') {
    return (
      <WhiteboardGrid
        documents={documents.filter((document) => document.scope === 'individual')}
        token={token}
        userName="教師監看"
      />
    );
  }

  const document = documents.find((candidate) => candidate.scope === 'class');
  if (!document) return <p className="p-4 text-text-secondary">找不到班級白板。</p>;
  return (
    <Suspense fallback={<p className="p-4 text-text-secondary">白板載入中…</p>}>
      <WhiteboardPanel documentName={document.documentName} token={token} compact />
    </Suspense>
  );
}

function GroupMonitor({
  state,
  token,
  whiteboards,
  onSendCommand,
  onReload,
}: {
  state: ProjectedRoomState;
  token: string;
  whiteboards: WhiteboardDocumentsResponse;
  onSendCommand: (type: string, payload: unknown) => void;
  onReload?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const block = state.activeBlock;
  const blockId = block?.id ?? '';
  const documents = whiteboards.documents.filter(
    (document) => document.blockId === blockId && document.scope === 'group',
  );
  const students = state.participants.filter((participant) => participant.role === 'student');

  async function autoGroup() {
    if (students.length === 0) return;
    const groupSize = 4;
    const groups = [];
    for (let index = 0; index < students.length; index += groupSize) {
      const members = students.slice(index, index + groupSize);
      groups.push({
        name: `第 ${groups.length + 1} 組`,
        participantIds: members.map((member) => member.participantId),
      });
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await apiClient.replaceSessionGroups(state.sessionId, groups, token);
      for (const group of saved.groups) {
        for (const participantId of group.participantIds) {
          onSendCommand('control.assign_group', { participantId, groupId: group.id });
        }
      }
      onReload?.();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold">分組白板監看</h3>
          <p className="text-sm text-text-secondary">
            {whiteboards.groups.length > 0
              ? `${whiteboards.groups.length} 組 · 唯讀監看`
              : '尚未建立分組'}
          </p>
        </div>
        <Button variant="secondary" disabled={busy || students.length === 0} onClick={() => void autoGroup()}>
          {whiteboards.groups.length > 0 ? '重新分成 4 人組' : '建立 4 人分組'}
        </Button>
      </div>
      {error ? <p className="text-sm text-accent-danger">{error}</p> : null}
      {whiteboards.groups.length > 0 ? (
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {whiteboards.groups.map((group) => (
            <div key={group.id} className="rounded-xl bg-surface-panel p-2 text-sm">
              <p className="font-bold">{group.name}</p>
              <p className="mt-1 text-text-secondary">
                {group.participantIds
                  .map((participantId) =>
                    state.participants.find((participant) => participant.participantId === participantId)
                      ?.displayName,
                  )
                  .filter(Boolean)
                  .join('、') || '尚未指派學生'}
              </p>
            </div>
          ))}
        </div>
      ) : null}
      <WhiteboardGrid documents={documents} token={token} userName="教師監看" />
    </div>
  );
}

interface StoredLeadSession {
  sessionId: string;
  token: string;
  joinCode: string;
  pairingCode: string;
}

export function LeadConsolePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<ProjectedRoomState | null>(null);
  const [client, setClient] = useState<SessionWsClient | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const whiteboardToken = readStoredSessionToken(`comclass.lead.${id}`);
  const [preClassSummary, setPreClassSummary] = useState<PreClassSummary | null>(null);
  const whiteboards = useWhiteboardDocuments(
    id,
    whiteboardToken,
    state ? `${state.activeBlockId}:${state.myGroupId ?? ''}` : null,
  );

  useEffect(() => {
    if (!whiteboardToken || !state) return;
    if (state.status !== 'pre_class' && state.status !== 'ended') {
      setPreClassSummary(null);
      return;
    }
    let cancelled = false;
    void apiClient
      .getPreClassSummary(id, whiteboardToken)
      .then((summary) => {
        if (!cancelled) setPreClassSummary(summary);
      })
      .catch(() => {
        if (!cancelled) setPreClassSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, whiteboardToken, state?.status, state?.version]);

  useEffect(() => {
    const raw = sessionStorage.getItem(`comclass.lead.${id}`);
    if (!raw) return;
    const stored = JSON.parse(raw) as StoredLeadSession;
    const ws = new SessionWsClient({
      sessionId: id,
      token: stored.token,
      onState: setState,
      onConnectionChange: setWsConnected,
    });
    setClient(ws);
    ws.connect();
    return () => ws.close();
  }, [id]);

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6">正在連線課堂…</GlassPanel>
      </main>
    );
  }

  return (
    <LeadConsoleView
      state={state}
      connectionStatus={wsConnected ? 'connected' : 'connecting'}
      whiteboardToken={whiteboardToken}
      sessionToken={whiteboardToken}
      whiteboards={whiteboards.data}
      onReloadWhiteboards={whiteboards.reload}
      preClassSummary={preClassSummary}
      onBackToWorkspace={() => navigate('/teacher')}
      onSendCommand={(type, payload) => client?.send(type, payload)}
      onEndSession={() => {
        const token = getToken();
        if (!token) return;
        void apiClient.endSession(id, token).catch(() => {
          client?.send('control.end_session', {});
        });
      }}
    />
  );
}

function FieldPanel({
  state,
  onSendCommand,
}: {
  state: ProjectedRoomState;
  onSendCommand: (type: string, payload: unknown) => void;
}) {
  const [taskText, setTaskText] = useState('');
  const [assets, setAssets] = useState<FieldAssetItem[]>([]);
  const sessionId = state.sessionId;

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    const load = () =>
      void apiClient
        .listFieldAssets(sessionId, token)
        .then((rows) => {
          if (!cancelled) setAssets(rows);
        })
        .catch(() => undefined);
    load();
    const timer = window.setInterval(load, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionId, state.version]);

  return (
    <GlassPanel className="rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">外景指揮</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => onSendCommand('control.set_view', { view: 'field_stream' })}
          >
            <AppIcon icon={Images} />
            投影切換：照片牆
          </Button>
          <Button
            variant="secondary"
            onClick={() => onSendCommand('control.set_view', { view: 'field_map' })}
          >
            <AppIcon icon={MapIcon} />
            投影切換：地圖
          </Button>
          <Button
            variant="ghost"
            onClick={() => onSendCommand('control.set_view', { view: 'block' })}
          >
            <AppIcon icon={Presentation} />
            投影切換：簡報
          </Button>
          <a href={`/field/${sessionId}`} target="_blank" rel="noreferrer">
            <Button variant="ghost">開啟外景端</Button>
          </a>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          className="min-h-12 min-w-64 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3"
          value={taskText}
          onChange={(event) => setTaskText(event.target.value)}
          placeholder="指派外景任務（例如：拍下水生植物與棲地）"
        />
        <Button
          disabled={!taskText.trim()}
          onClick={() => {
            onSendCommand('control.assign_task', { text: taskText.trim() });
            setTaskText('');
          }}
        >
          指派任務
        </Button>
        <Button variant="ghost" onClick={() => onSendCommand('control.clear_task', {})}>
          清除任務
        </Button>
      </div>
      {state.fieldTask ? (
        <p className="mt-2 rounded-xl bg-surface-panel px-3 py-2 text-sm font-semibold">
          目前任務：{state.fieldTask.text}
        </p>
      ) : null}
      <h3 className="mt-4 text-lg font-bold">外景照片牆（{assets.length} 筆就緒）</h3>
      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        {assets.map((asset) => (
          <figure key={asset.assetId} className="rounded-xl bg-surface-panel p-2">
            {asset.downloadUrl && asset.mimeType.startsWith('image/') ? (
              <img
                src={asset.downloadUrl}
                alt={asset.caption ?? '外景素材'}
                className="h-32 w-full rounded-lg object-cover"
              />
            ) : asset.downloadUrl && asset.mimeType.startsWith('audio/') ? (
              <audio src={asset.downloadUrl} controls className="w-full rounded-lg" />
            ) : (
              <video src={asset.downloadUrl ?? undefined} controls className="h-32 w-full rounded-lg" />
            )}
            <figcaption className="mt-1 text-sm text-text-secondary">
              {asset.caption ?? asset.mimeType}
              {asset.lat !== null && asset.lng !== null
                ? ` · ${asset.lat.toFixed(3)}, ${asset.lng.toFixed(3)}`
                : ''}
            </figcaption>
          </figure>
        ))}
      </div>
    </GlassPanel>
  );
}
