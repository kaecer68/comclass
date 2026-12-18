import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Library, MessagesSquare, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PublicLiveSession } from '@comclass/contracts';
import { useAuth, roleHomePath } from '../lib/auth-context.js';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { hubApi, type HubResourceRecord } from '../lib/hub-api-client.js';
import { setupInstallPrompt, type InstallPromptState } from '../lib/install-prompt.js';
import { AppIcon } from '../components/AppIcon.js';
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
  solid: string;
  frame: string;
  strong: string;
  soft: string;
}

const ADVANTAGE_TABS: AdvantageTab[] = [
  {
    id: 'open',
    label: '開放',
    title: '開放 Open：資料自主・工具互通・教案共創',
    description:
      'AGPL-3.0-only 開源核心，支援縣市自架與標準 OIDC；現有 PPTX／DOCX／PDF 與 YouTube、Canva、Google 簡報、PhET 都能安全整合，Learn Hub 讓好教案跨校流動。',
    icon: Library,
    solid: 'bg-role-teacher',
    frame: 'border-role-teacher',
    strong: 'text-role-teacher-strong',
    soft: 'bg-role-teacher-soft',
  },
  {
    id: 'collaborative',
    label: '協同',
    title: '協同 Collaborative：班班相聯・雙師巡堂・無干擾觀課',
    description:
      '單班開課可原地納入 2–6 班跨校共學，內建排他控麥、TURN/TLS 穿透與弱網保底；主講、大屏與協同教師三屏解耦，支援無干擾觀課與全畫面小組共筆。',
    icon: MessagesSquare,
    solid: 'bg-role-student',
    frame: 'border-role-student',
    strong: 'text-role-student-strong',
    soft: 'bg-role-student-soft',
  },
  {
    id: 'ai-guided',
    label: 'AI 智學',
    title: 'AI 智學 AI-Guided：AI 幫老師減負、給學生個別引導、課堂自動變歷程',
    description:
      'AI 依 108 課綱草擬任務與評分規準，教師確認才計分；蘇格拉底式伴學只給思考線索不洩答；課堂、白板、外景與自主學習打卡自動沉澱為學習歷程與家長摘要。',
    icon: Sparkles,
    solid: 'bg-accent-live',
    frame: 'border-accent-live',
    strong: 'text-accent-live',
    soft: 'bg-accent-live-soft',
  },
];

const WHY_CARDS: Array<{
  id: string;
  heading: string;
  subtitle: string;
  tone: string;
  soft: string;
  items: Array<{ title: string; body: string }>;
}> = [
  {
    id: 'open',
    heading: '開放 Open',
    subtitle: '資料自主・工具互通・教案共創',
    tone: 'text-role-teacher-strong',
    soft: 'bg-role-teacher-soft',
    items: [
      {
        title: '開源架構・資料自主',
        body: 'AGPL-3.0-only 開源核心，純瀏覽器相容現有平板與大屏；支援縣市自架與標準 OIDC（Google／Microsoft／校務單一登入），資料與權限留在自己手上。',
      },
      {
        title: '跨工具整合・舊檔無痛活化',
        body: '現有 PPTX／DOCX／PDF 快速轉為互動積木，直接安全嵌入 YouTube、Canva、Google 簡報與 PhET，搭配 NotebookLM 匯入閃卡與語音導覽。',
      },
      {
        title: '開放策展生態・跨版本共享',
        body: 'Learn Hub 社群共編康軒／翰林／南一／龍騰多版本標籤，15 秒把影片變互動微課，合法改編（Fork）並累積跨校採用與公開授課佐證。',
      },
    ],
  },
  {
    id: 'collaborative',
    heading: '協同 Collaborative',
    subtitle: '班班相聯・雙師巡堂・無干擾觀課',
    tone: 'text-role-student-strong',
    soft: 'bg-role-student-soft',
    items: [
      {
        title: '單班原地「班班相聯」',
        body: '從單班開課一鍵納入 2–6 班跨校共學（並容納遠距生與外景實景採集），內建排他控麥、支援 TURN/TLS 防火牆穿透架構與弱網保底語音簡報。',
      },
      {
        title: '三屏解耦・雙師分工與無干擾觀課',
        body: '主講端掌控教案節奏、大屏純淨公播不洩漏個資、協同教師專注本班巡堂與初篩，內建時間軸隱形觀課筆記。',
      },
      {
        title: '全畫面小組共筆・真正的翻轉互動',
        body: '學生平板直接開啟小組白板與雙盲同儕互評，教師九宮格一眼看見進度並一鍵匿名投射大屏引導思辨。',
      },
    ],
  },
  {
    id: 'ai-guided',
    heading: 'AI 智學 AI-Guided',
    subtitle: 'AI 幫老師減負、給學生個別引導、課堂自動變歷程',
    tone: 'text-text-primary',
    soft: 'bg-accent-live-soft',
    items: [
      {
        title: 'AI 協作減負・教師最後把關',
        body: 'AI 依 108 課綱草擬任務與 4 級制評分規準；支援跨班派發、分組批改、拍照旋轉標記與「AI 初評草稿（教師確認才計分）」，一鍵統一發布並匯出成績。',
      },
      {
        title: '蘇格拉底式 AI 伴學・只引導不洩答',
        body: '課中與居家預習內建防抄襲護欄，只給思考線索；搭配 5 秒快拍個人錯題本與連對斬除機制。',
      },
      {
        title: '課堂即歷程・親師生透明共好',
        body: '課堂白板、討論、外景與 30 秒自主學習打卡自動沉澱，一鍵轉學習歷程草稿；家長端同步看懂白話成長摘要與 AI 協作透明度。',
      },
    ],
  },
];

const ROLE_LINKS = [
  { to: '/login?role=teacher', label: '教師登入' },
  { to: '/login?role=student', label: '學生登入' },
  { to: '/login?role=parent', label: '家長登入' },
  { to: '/login?role=school', label: '學校行政' },
];

const TRUST_STRIP = [
  'AGPL-3.0-only 開源核心・無廠商鎖定',
  '純瀏覽器免安裝・相容生生用平板',
  '符合台灣個資最小化與著作權避風港規範',
  '支援標準 OIDC 與開放架構',
];

const TRUST_LABELS: Record<string, string> = {
  peer_verified: '同儕檢核認證',
  classroom_tested: '教師實戰採用',
  ai_draft: 'AI 輔助草稿',
};

const PREVIEW_STEP_MS = 3200;

export function LandingPage() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const installRef = useRef<InstallPromptState | null>(null);
  const [installable, setInstallable] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [sessions, setSessions] = useState<PublicLiveSession[]>([]);
  const [hubResources, setHubResources] = useState<HubResourceRecord[]>([]);
  const [auditTarget, setAuditTarget] = useState<PublicLiveSession | null>(null);
  const [auditCode, setAuditCode] = useState('');
  const [auditError, setAuditError] = useState('');
  const [auditBusy, setAuditBusy] = useState(false);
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
    setShowcaseError('');
    void Promise.allSettled([
      apiClient.listPublicLiveSessions(null),
      hubApi.listResources({ limit: 4 }),
    ]).then(([liveResult, hubResult]) => {
      let failures = 0;
      if (liveResult.status === 'fulfilled') {
        setSessions(Array.isArray(liveResult.value) ? liveResult.value : []);
      } else {
        setSessions([]);
        failures += 1;
      }
      if (hubResult.status === 'fulfilled') {
        const value = hubResult.value as unknown;
        const items = Array.isArray(value)
          ? []
          : Array.isArray((value as { items?: unknown }).items)
            ? (value as { items: HubResourceRecord[] }).items
            : [];
        setHubResources(items);
      } else {
        setHubResources([]);
        failures += 1;
      }
      if (failures === 2) {
        setShowcaseError(
          getErrorMessage(
            liveResult.status === 'rejected'
              ? liveResult.reason
              : hubResult.status === 'rejected'
                ? hubResult.reason
                : new Error('無法載入精選內容'),
          ),
        );
        setShowcase('error');
      } else {
        setShowcase('ready');
      }
    });
  }, []);

  useEffect(() => {
    loadShowcase();
  }, [loadShowcase]);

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
  }

  function enterAuditRoom(sessionId: string, wsToken: string, anonAlias: string) {
    sessionStorage.setItem(
      `comclass.audit.${sessionId}`,
      JSON.stringify({ sessionId, token: wsToken, anonAlias }),
    );
    setAuditTarget(null);
    navigate(`/sessions/${sessionId}/audit`);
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
      enterAuditRoom(auditTarget.sessionId, joined.wsToken, joined.anonAlias);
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
    try {
      const joined = await apiClient.joinAuditSession(session.sessionId, {}, null);
      enterAuditRoom(session.sessionId, joined.wsToken, joined.anonAlias);
    } catch {
      setAuditTarget(session);
      setAuditError('目前無法進入這堂課，請稍後再試');
    } finally {
      setAuditBusy(false);
    }
  }

  const hasShowcaseContent = hubResources.length > 0 || sessions.length > 0;

  return (
    <div className="min-h-screen bg-surface-canvas text-text-primary">
      <TopBar />

      <main className="mx-auto w-full max-w-landing px-4 py-6 sm:px-5 md:py-10">
        <section className="grid gap-6 lg:grid-cols-2 lg:gap-8">
          <div className="min-w-0">
            <Chip>ComClass 班聯網｜OMO 開放智慧互動教室</Chip>
            <h1 className="mt-3 text-display-sm font-bold text-text-primary md:text-display">
              One World, One Classroom
            </h1>
            <p className="mt-3 text-title font-semibold text-text-primary">
              打破教室圍牆，為 AI 時代與 108 課綱打造的開源共學平台
            </p>
            <p className="mt-2 text-body text-text-secondary">
              不用買新硬體、不綁定單一出版社。整合你習慣的影片與簡報，從單班翻轉到 2–6 班跨校聯網、從 AI 輔助備課批改到學習歷程自動沉澱，讓老師真正減負、讓每個孩子的思考軌跡被看見。
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                to="/hub"
                className="inline-flex min-h-14 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                逛 Learn Hub 找下週教案
              </Link>
              <Link
                to="/hub/alliance"
                className="inline-flex min-h-14 items-center justify-center rounded-control border border-border-control bg-surface-panel px-5 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                了解縣市自架與共創聯盟
              </Link>
            </div>
          </div>

          <div
            ref={previewRef}
            tabIndex={-1}
            aria-label="三大特色體驗"
            className={cx(
              'min-w-0 rounded-card border-2 bg-surface-elevated p-4 shadow-card md:p-5',
              currentTab?.frame,
            )}
          >
            <div role="tablist" aria-label="三大特色" className="flex flex-wrap gap-2">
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
                    icon={currentTab?.icon ?? Library}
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
            <button
              type="button"
              onClick={startPreview}
              aria-pressed={previewing}
              className="mt-4 inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-surface-panel px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              <AppIcon icon={Sparkles} className="h-5 w-5" />
              免登入 10 秒體驗三大特色
            </button>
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

        <section aria-labelledby="why-heading" className="mt-12">
          <h2 id="why-heading" className="text-h2 font-bold text-text-primary">
            為什麼現在需要班聯網？
          </h2>
          <p className="mt-2 max-w-3xl text-body text-text-secondary">
            從資料自主、跨班協同到 AI 輔助備課，班聯網把老師真正需要的功能做成開放且可自架的教室基礎設施。
          </p>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            {WHY_CARDS.map((card) => (
              <Card key={card.id} className="grid gap-3">
                <div className={cx('inline-flex w-fit items-center rounded-full px-3 py-1 text-meta font-bold', card.soft, card.tone)}>
                  {card.heading}
                </div>
                <p className="text-title font-bold text-text-primary">{card.subtitle}</p>
                <div className="grid gap-3">
                  {card.items.map((item) => (
                    <div key={item.title}>
                      <h3 className="text-body font-bold text-text-primary">{item.title}</h3>
                      <p className="mt-1 text-meta leading-relaxed text-text-secondary">{item.body}</p>
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </section>

        <section aria-labelledby="showcase-heading" className="mt-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="showcase-heading" className="text-h2 font-bold text-text-primary">
              公開即時教學與 Learn Hub 活教案精選
            </h2>
            <Link
              to="/hub"
              className="inline-flex min-h-12 items-center rounded-control px-2 text-body font-semibold text-accent-primary underline underline-offset-4 hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              查看全部教案
            </Link>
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
            {showcase === 'ready' && hubResources.length > 0 ? (
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-title font-bold text-text-primary">Learn Hub 活教案精選</h3>
                  <span className="text-meta text-text-secondary">免費共備資源・免登入即可試看</span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {hubResources.slice(0, 4).map((resource) => (
                    <Card key={resource.id} flush className="overflow-hidden">
                      <div className="flex h-[68px] items-center justify-between gap-2 bg-role-teacher-soft px-4">
                        <span className="text-meta font-bold text-role-teacher-strong">
                          {resource.subject || '跨科'}
                        </span>
                        <Chip surface="elevated">{resource.gradeBand || '全年段'}</Chip>
                      </div>
                      <div className="grid gap-2 p-4">
                        <p className="text-title font-bold text-text-primary">{resource.title}</p>
                        <div className="flex flex-wrap gap-2">
                          <Chip>{TRUST_LABELS[resource.trustTier] ?? '教師實戰採用'}</Chip>
                          <Chip>{resource.durationBucket || '15 分鐘'}</Chip>
                        </div>
                        <div className="mt-1">
                          <Link
                            to={`/hub/resources/${resource.id}`}
                            className="inline-flex min-h-12 items-center rounded-control border border-border-control px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                          >
                            試看這堂課
                          </Link>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            ) : null}
            {showcase === 'ready' && sessions.length > 0 ? (
              <div className="mt-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-title font-bold text-text-primary">公開即時教學</h3>
                  <span className="text-meta text-text-secondary">
                    旁聽僅限線上即時教學（選課後才依條件輸入旁聽碼）
                  </span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {sessions.slice(0, 6).map((session) => (
                    <Card key={session.sessionId} flush className="overflow-hidden">
                      <div className="relative flex h-[68px] items-center justify-between gap-2 bg-role-student-soft px-4">
                        <span className="text-meta font-bold text-role-student-strong">
                          {session.subject ?? '綜合'}
                        </span>
                        <StatusPill tone={session.auditRequired ? 'lock' : 'live'} surface="elevated">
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
              </div>
            ) : null}
            {showcase === 'ready' && hubResources.length > 0 && sessions.length === 0 ? (
              <p className="mt-4 rounded-tile bg-surface-panel px-4 py-3 text-meta text-text-secondary">
                目前沒有公開即時教學，先看看上方 Learn Hub 活教案。
              </p>
            ) : null}
            {showcase === 'ready' && !hasShowcaseContent ? (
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
          </div>
        </section>

        <section aria-labelledby="roles-heading" className="mt-12">
          <h2 id="roles-heading" className="text-h2 font-bold text-text-primary">
            角色對號入座
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <Card className="grid gap-2">
              <h3 className="text-title font-bold text-text-primary">給老師</h3>
              <p className="text-body text-text-secondary">
                把備課、課堂與評分收進同一個工作台；AI 草擬任務與初評，教師最後把關，真正減負。
              </p>
            </Card>
            <Card className="grid gap-2">
              <h3 className="text-title font-bold text-text-primary">給學生與家長</h3>
              <p className="text-body text-text-secondary">
                學生用白板與蘇格拉底式 AI 引導思考；家長用白話成長摘要看見孩子的學習軌跡。
              </p>
            </Card>
            <Card className="grid gap-2">
              <h3 className="text-title font-bold text-text-primary">給教網中心與學校</h3>
              <p className="text-body text-text-secondary">
                支援縣市自架、標準 OIDC 與開放資料；資料自主、工具互通，不被單一廠商鎖定。
              </p>
            </Card>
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

        <footer className="mt-10 border-t border-border-subtle py-6 text-body text-text-secondary">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {TRUST_STRIP.map((item, index) => (
              <span key={item} className="inline-flex items-center gap-2">
                {index > 0 ? <span aria-hidden="true">｜</span> : null}
                <span>{item}</span>
              </span>
            ))}
          </div>
          <p className="mt-3">班聯網 ComClass・開源 AGPL-3.0</p>
        </footer>
      </main>

      <Modal
        open={auditTarget !== null}
        onClose={() => setAuditTarget(null)}
        title="輸入旁聽碼"
        description="這堂線上即時課需要 6 位數旁聽碼才能進入旁聽教室。"
      >
        <div className="grid gap-3">
          {auditError ? (
            <p id="audit-code-error" role="alert" className="text-meta text-accent-warn">
              {auditError}
            </p>
          ) : null}
          <CodeInput
            value={auditCode}
            onChange={setAuditCode}
            invalid={auditError !== ''}
            describedBy={auditError ? 'audit-code-error' : undefined}
          />
          <button
            type="button"
            disabled={auditBusy || auditCode.length !== 6}
            onClick={() => void submitAudit()}
            className="inline-flex min-h-12 items-center justify-center rounded-control bg-role-student px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {auditBusy ? '驗證中…' : '驗證並進入旁聽'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
