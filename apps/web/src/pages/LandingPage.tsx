import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Library, MessagesSquare, MonitorPlay, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PublicLesson, PublicLiveSession } from '@comclass/contracts';
import { useAuth, roleHomePath } from '../lib/auth-context.js';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { setupInstallPrompt, type InstallPromptState } from '../lib/install-prompt.js';
import { AppIcon } from '../components/AppIcon.js';
import { LICENSE_LABELS } from '../lib/license-labels.js';
import { TopBar } from '../components/shell/TopBar.js';
import { Card } from '../components/ui/Card.js';
import { Chip, StatusPill } from '../components/ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../components/ui/StateViews.js';
import { CodeInput } from '../components/ui/CodeInput.js';
import { Modal } from '../components/ui/Modal.js';
import { cx } from '../components/ui/cx.js';

interface AdvantageTab {
  id: string;
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
  /** 分頁選取色：填色、框線與標題文字 */
  solid: string;
  frame: string;
  strong: string;
  /** 圖示底框淡底 */
  soft: string;
}

const ADVANTAGE_TABS: AdvantageTab[] = [
  {
    id: 'broadcast',
    label: '軟體廣播',
    title: '軟體廣播，取代硬體廣播系統',
    description:
      '一部普通投影機就能廣播、測驗、鎖定學生畫面與收集作業，跨校班班相聯也不需要校園廣播。',
    icon: MonitorPlay,
    solid: 'bg-role-teacher',
    frame: 'border-role-teacher',
    strong: 'text-role-teacher-strong',
    soft: 'bg-role-teacher-soft',
  },
  {
    id: 'link',
    label: '班班相聯',
    title: '班班相聯，兩個班一起上課',
    description: '兩班跨校對聯共學；其中一班連線中斷時，另一班繼續上課，課堂不中斷。',
    icon: MessagesSquare,
    solid: 'bg-role-student',
    frame: 'border-role-student',
    strong: 'text-role-student-strong',
    soft: 'bg-role-student-soft',
  },
  {
    id: 'ecosystem',
    label: '內容生態',
    title: '內容生態，教案互相交換',
    description: '公開教案、108 課綱微課與跨校實驗包，複製並改編後帶回自己的班級。',
    icon: Library,
    solid: 'bg-accent-live',
    frame: 'border-accent-live',
    strong: 'text-accent-live',
    soft: 'bg-accent-live-soft',
  },
];

/**
 * 角色入口連結列（次要導覽）。
 *
 * 未登入首頁只保留一組明顯的登入動作（Top Bar 的「免費註冊 / 登入」），
 * 底下這列只補上各角色自己的入口，不再做成四張大卡片跟 Hero 搶版面。
 */
const ROLE_LINKS = [
  { to: '/login?role=teacher', label: '教師登入' },
  { to: '/login?role=student', label: '學生登入' },
  { to: '/login?role=parent', label: '家長登入' },
  { to: '/login?role=school', label: '學校行政' },
];

const PREVIEW_STEP_MS = 3200;

export function LandingPage() {
  const { user, loading } = useAuth();
  const installRef = useRef<InstallPromptState | null>(null);
  const [installable, setInstallable] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [sessions, setSessions] = useState<PublicLiveSession[]>([]);
  const [publicLessons, setPublicLessons] = useState<PublicLesson[]>([]);
  const [auditTarget, setAuditTarget] = useState<PublicLiveSession | null>(null);
  const [auditCode, setAuditCode] = useState('');
  const [auditError, setAuditError] = useState('');
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditDone, setAuditDone] = useState(false);
  const [showcase, setShowcase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showcaseError, setShowcaseError] = useState('');

  useEffect(() => {
    const prompt = setupInstallPrompt();
    installRef.current = prompt;
    setIsIos(prompt.isIos);
    const onPrompt = () => setInstallable(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const loadShowcase = useCallback(() => {
    setShowcase('loading');
    void Promise.all([
      apiClient.listPublicLiveSessions(null),
      apiClient.listPublicLessonShelf({ limit: 6 }, null),
    ])
      .then(([liveRows, lessonRows]) => {
        setSessions(Array.isArray(liveRows) ? liveRows : []);
        setPublicLessons(Array.isArray(lessonRows) ? lessonRows : []);
        setShowcase('ready');
      })
      .catch((cause) => {
        setShowcaseError(getErrorMessage(cause));
        setShowcase('error');
      });
  }, []);

  useEffect(() => {
    loadShowcase();
  }, [loadShowcase]);

  // 10 秒試玩：依序切換三個分頁各約 3 秒；使用者手動切換即停止
  useEffect(() => {
    if (!previewing) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setPreviewing(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (activeTab >= ADVANTAGE_TABS.length - 1) {
        setPreviewing(false);
      } else {
        setActiveTab(activeTab + 1);
      }
    }, PREVIEW_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [previewing, activeTab]);

  if (!loading && user) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  const currentTab = ADVANTAGE_TABS[activeTab] ?? ADVANTAGE_TABS[0];

  function selectTab(index: number) {
    setPreviewing(false);
    setActiveTab(index);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % ADVANTAGE_TABS.length
        : (index - 1 + ADVANTAGE_TABS.length) % ADVANTAGE_TABS.length;
    selectTab(next);
    tabRefs.current[next]?.focus();
  }

  function openAudit(session: PublicLiveSession) {
    setAuditTarget(session);
    setAuditCode('');
    setAuditError('');
    setAuditDone(false);
  }

  async function submitAudit() {
    if (!auditTarget) return;
    setAuditBusy(true);
    setAuditError('');
    try {
      const joined = await apiClient.joinAuditSession(
        auditTarget.sessionId,
        { code: auditCode },
        null,
      );
      sessionStorage.setItem(
        `comclass.audit.${auditTarget.sessionId}`,
        JSON.stringify({ wsToken: joined.wsToken, anonAlias: joined.anonAlias }),
      );
      setAuditDone(true);
    } catch (cause) {
      setAuditError(
        getErrorMessage(cause).includes('旁聽碼')
          ? '旁聽碼不正確，請確認後再試'
          : '目前無法旁聽這堂課，請稍後再試',
      );
    } finally {
      setAuditBusy(false);
    }
  }

  function startPreview() {
    setActiveTab(0);
    setPreviewing(true);
    window.setTimeout(() => previewRef.current?.focus(), 0);
  }

  async function startDirectAudit(session: PublicLiveSession) {
    setAuditBusy(true);
    setAuditCode('');
    setAuditError('');
    setAuditDone(false);
    try {
      const joined = await apiClient.joinAuditSession(session.sessionId, {}, null);
      sessionStorage.setItem(
        `comclass.audit.${session.sessionId}`,
        JSON.stringify({ wsToken: joined.wsToken, anonAlias: joined.anonAlias }),
      );
      setAuditTarget(session);
      setAuditDone(true);
    } catch {
      setAuditTarget(session);
      setAuditError('目前無法進入這堂課，請稍後再試');
    } finally {
      setAuditBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface-canvas text-text-primary">
      <TopBar />

      <main className="mx-auto w-full max-w-landing px-4 py-6 sm:px-5 md:py-10">
        <section className="grid gap-6 lg:grid-cols-2 lg:gap-6">
          <div className="min-w-0">
            <Chip>開源 AGPL-3.0・One World, One Classroom</Chip>
            <h1 className="mt-3 text-display-sm font-bold text-text-primary md:text-display">
              智慧互動教室與線上學習平台
            </h1>
            <p className="mt-3 text-body text-text-secondary">
              把教學從封閉管理解放為開放共享：一般教室、線上教室與內容生態都在同一個平台。
            </p>
            <p className="mt-1 text-body text-text-secondary">
              教師、學生、學校行政與家長各有專屬工作台，資料與權限分開。
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={startPreview}
                className="inline-flex min-h-14 items-center justify-center gap-2 rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                <AppIcon icon={Sparkles} className="h-5 w-5" />
                免登入 10 秒試玩一般教室
              </button>
            </div>
          </div>

          <div
            ref={previewRef}
            tabIndex={-1}
            aria-label="介面優勢即時切換"
            className={cx(
              'min-w-0 rounded-card border-2 bg-surface-elevated p-4 shadow-card md:p-5',
              currentTab?.frame,
            )}
          >
            <div role="tablist" aria-label="介面優勢" className="flex flex-wrap gap-2">
              {ADVANTAGE_TABS.map((tab, index) => {
                const selected = index === activeTab;
                return (
                  <button
                    key={tab.id}
                    ref={(node) => {
                      tabRefs.current[index] = node;
                    }}
                    type="button"
                    role="tab"
                    id={`advantage-tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`advantage-panel-${tab.id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectTab(index)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={cx(
                      'inline-flex min-h-12 items-center rounded-control px-4 text-title font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                      selected
                        ? cx(tab.solid, 'text-on-accent')
                        : 'bg-surface-panel text-text-secondary',
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <div
              role="tabpanel"
              id={`advantage-panel-${currentTab?.id}`}
              aria-labelledby={`advantage-tab-${currentTab?.id}`}
              className="mt-4 min-h-[150px]"
            >
              <div className="flex items-start gap-3">
                <span
                  className={cx(
                    'flex h-14 w-14 shrink-0 items-center justify-center rounded-tile',
                    currentTab?.soft,
                  )}
                >
                  <AppIcon
                    icon={currentTab?.icon ?? MonitorPlay}
                    className={cx('h-8 w-8', currentTab?.strong)}
                  />
                </span>
                <div className="min-w-0">
                  <p className={cx('text-title font-bold', currentTab?.strong)}>
                    {currentTab?.title}
                  </p>
                  <p className="mt-1 text-body text-text-secondary">{currentTab?.description}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <nav aria-label="角色入口" className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-1">
          {ROLE_LINKS.map((entry) => (
            <Link
              key={entry.to}
              to={entry.to}
              className="inline-flex min-h-12 items-center rounded-control px-1 text-body font-semibold text-accent-primary underline underline-offset-4 hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              {entry.label}
            </Link>
          ))}
          <span aria-hidden="true" className="text-text-secondary">
            ・
          </span>
          <Link
            to="/join"
            className="inline-flex min-h-12 items-center rounded-control px-1 text-body font-semibold text-text-secondary underline underline-offset-4 hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            免登入進班（課堂代碼）
          </Link>
        </nav>

        <section aria-labelledby="showcase-heading" className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="showcase-heading" className="text-h2 font-bold text-text-primary">
              公開即時教學與教案生態精選
            </h2>
            <span className="text-meta text-text-secondary">
              旁聽僅限線上即時教學（選課後才依條件輸入旁聽碼）
            </span>
          </div>
          <div className="mt-4">
            {showcase === 'loading' ? <Skeleton rows={3} label="載入精選內容" /> : null}
            {showcase === 'error' ? (
              <ErrorState
                title="無法載入精選內容"
                message={showcaseError}
                onRetry={loadShowcase}
              />
            ) : null}
            {showcase === 'ready' && sessions.length === 0 && publicLessons.length === 0 ? (
              <EmptyState
                title="精選內容即將推出"
                description="先免費註冊，建立你的第一份公開教案"
                icon={<AppIcon icon={Library} className="h-7 w-7" />}
                action={
                  <Link
                    to="/login"
                    className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    免費註冊 / 登入
                  </Link>
                }
              />
            ) : null}
            {showcase === 'ready' && sessions.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {sessions.slice(0, 6).map((session) => (
                  <Card key={session.sessionId} flush className="overflow-hidden">
                    <div className="relative flex h-[68px] items-center justify-between gap-2 bg-role-student-soft px-4">
                      <span className="text-meta font-bold text-role-student-strong">
                        {session.subject ?? '綜合'}
                      </span>
                      <StatusPill
                        tone={session.auditRequired ? 'lock' : 'live'}
                        className="bg-surface-elevated"
                      >
                        {session.auditRequired ? '需旁聽碼' : '公開直入'}
                      </StatusPill>
                    </div>
                    <div className="p-4">
                      <p className="text-title font-bold text-text-primary">
                        {session.lessonTitle}
                      </p>
                      <p className="mt-1 text-meta text-text-secondary">
                        {session.teacherDisplayName}
                        {session.gradeBand ? `・${session.gradeBand}` : ''}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {session.auditRequired ? (
                          <button
                            type="button"
                            onClick={() => openAudit(session)}
                            className="inline-flex min-h-12 items-center rounded-control border border-border-control px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                          >
                            申請旁聽
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void startDirectAudit(session)}
                            disabled={auditBusy}
                            className="inline-flex min-h-12 items-center rounded-control bg-role-student px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            直接進入
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : null}
            {showcase === 'ready' && publicLessons.length > 0 ? (
              <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {publicLessons.slice(0, 6).map((lesson) => (
                  <Card key={lesson.id} flush className="overflow-hidden">
                    <div className="flex h-[68px] items-center justify-between gap-2 bg-role-teacher-soft px-4">
                      <span className="text-meta font-bold text-role-teacher-strong">
                        {lesson.subject}
                      </span>
                      <Chip className="bg-surface-elevated">{lesson.gradeBand}</Chip>
                    </div>
                    <div className="p-4">
                      <p className="text-title font-bold text-text-primary">{lesson.title}</p>
                      <p className="mt-1 text-meta text-text-secondary">
                        {LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}
                      </p>
                      <div className="mt-3">
                        <Link
                          to="/login"
                          className="inline-flex min-h-12 items-center rounded-control border border-border-control px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                        >
                          免費註冊後開啟
                        </Link>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        {installable || isIos ? (
          <section className="mt-8">
            <Card className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
              <p className="text-body text-text-secondary">
                {isIos && !installable
                  ? 'iOS：以 Safari 分享選單「加入主畫面」，即可像 App 一樣開啟課堂。'
                  : '安裝主畫面後可全螢幕開啟課堂，外景採集亦更順暢。'}
              </p>
              {installable ? (
                <button
                  type="button"
                  onClick={() => void installRef.current?.prompt()}
                  className="inline-flex min-h-12 items-center justify-center rounded-control bg-surface-panel px-5 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  安裝主畫面
                </button>
              ) : null}
            </Card>
          </section>
        ) : null}

        <footer className="mt-10 border-t border-border-subtle py-6 text-meta text-text-secondary">
          班聯網 ComClass・開源 AGPL-3.0
        </footer>
      </main>

      <Modal
        open={auditTarget !== null}
        onClose={() => setAuditTarget(null)}
        title={auditDone ? '旁聽資格已就緒' : '輸入旁聽課堂代碼'}
        description={
          auditDone
            ? '你已取得這堂課的旁聽資格。'
            : '旁聽僅限線上即時教學，需要課堂提供旁聽碼。'
        }
      >
        <div className="grid gap-3">
          {auditDone ? (
            <>
              <p role="status" className="text-body text-text-primary">
                旁聽憑證已就緒，完整線上旁聽教室將於下一階段開放。
              </p>
              <p className="text-meta text-text-secondary">
                想先建立班級、準備教案或查看公開學習資源，可以先登入。
              </p>
              <div className="flex flex-wrap gap-3">
                <Link
                  to="/login"
                  className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  登入
                </Link>
                <button
                  type="button"
                  onClick={() => setAuditTarget(null)}
                  className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control px-5 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  關閉
                </button>
              </div>
            </>
          ) : (
            <>
              {auditTarget?.auditRequired ? (
                <CodeInput
                  value={auditCode}
                  onChange={setAuditCode}
                  invalid={auditError !== ''}
                  describedBy={auditError ? 'audit-code-error' : undefined}
                />
              ) : null}
              {auditError ? (
                <p id="audit-code-error" role="alert" className="text-meta text-accent-warn">
                  {auditError}
                </p>
              ) : null}
              {auditTarget?.auditRequired ? (
                <button
                  type="button"
                  disabled={auditBusy || auditCode.length !== 6}
                  onClick={() => void submitAudit()}
                  className="inline-flex min-h-12 items-center justify-center rounded-control bg-role-student px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {auditBusy ? '驗證中…' : '驗證並進入旁聽'}
                </button>
              ) : null}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
