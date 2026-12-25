import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { PublicLiveSession } from '@comclass/contracts';
import { useAuth, roleHomePath } from '../lib/auth-context.js';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { hubApi, type HubResourceRecord } from '../lib/hub-api-client.js';
import { setupInstallPrompt, type InstallPromptState } from '../lib/install-prompt.js';
import { TopBar } from '../components/shell/TopBar.js';
import { Card } from '../components/ui/Card.js';
import { Chip, StatusPill } from '../components/ui/Chip.js';
import { ErrorState, Skeleton } from '../components/ui/StateViews.js';
import { CodeInput } from '../components/ui/CodeInput.js';
import { Modal } from '../components/ui/Modal.js';
import { cx } from '../components/ui/cx.js';

const CORE_PILLARS = [
  {
    id: 'open',
    badge: '開放 Open',
    title: '資料自主・工具互通・教案共創',
    body: '資料留在自己手上，與既有簡報、影片及工具無縫互通；免費改編全台好教案，師生共同編修。',
    badgeClass: 'bg-role-teacher-soft text-role-teacher-strong',
  },
  {
    id: 'collaborative',
    badge: '協同 Collaborative',
    title: '班班相聯・雙師巡堂・無干擾翻轉',
    body: '單班一鍵跨校共學，校園防火牆與弱網也流暢；小組共筆白板與九宮格進度一目了然，課後自動延續班級交流社群。',
    badgeClass: 'bg-role-student-soft text-role-student-strong',
  },
  {
    id: 'ai-guided',
    badge: 'AI 智學 AI-Guided',
    title: 'AI 減負・個別引導・課堂即歷程',
    body: 'AI 協助草擬任務與初評、老師最後把關；只給線索不代寫，課堂紀錄自動沉澱為學習歷程。',
    badgeClass: 'bg-brand-amber-soft text-role-parent-strong',
  },
];

const SCENARIO_CARDS = [
  {
    id: 'flipped',
    badge: '翻轉教育・108 課綱',
    badgeClass: 'bg-brand-amber-soft text-role-parent-strong',
    title: '學生站上講台，跨地域雙向共學',
    body: '遠距專家直連教室大屏，學生手持平板上台發表，在地老師轉身成為引導導師。',
    image: '/landing/v3/card-flipped-remote-expert.webp',
    alt: '學生手持平板站上教室講台發表，前方大屏連線遠距戶外生態專家，在地老師在側邊微笑引導',
  },
  {
    id: 'ai-scaffold',
    badge: 'AI 隨堂鷹架',
    badgeClass: 'bg-role-teacher-soft text-role-teacher-strong',
    title: '只給線索不代寫，課堂自動變歷程',
    body: 'AI 協助隨堂引導與學情掌握，把時間還給每個孩子，學習過程自然累積為歷程。',
    image: '/landing/v3/card-ai-scaffold.webp',
    alt: '老師彎身在課桌旁引導兩位學生思考，平板散發柔和微光，後方教室大屏呈現隨堂學情看板',
  },
  {
    id: 'co-prep',
    badge: '課後遠距共備・二創減壓',
    badgeClass: 'bg-brand-amber-soft text-role-parent-strong',
    title: '下班在家也能輕鬆共創活教案',
    body: '跨校夥伴線上共備二創，15 秒把影片與簡報變互動課；「學習版 LINE」讓課後討論、傳檔與公告不必再另外加群組。',
    image: '/landing/v3/card-after-hours-co-prep.webp',
    alt: '教師夜晚在溫暖書房操作筆電，右側兩個視訊視窗連通遠端共備夥伴一起編輯活教案',
  },
];

const ROLE_LINKS = [
  { to: '/login?role=teacher', label: '教師登入' },
  { to: '/login?role=student', label: '學生登入' },
  { to: '/login?role=parent', label: '家長登入' },
  { to: '/login?role=school', label: '學校行政' },
];

const ROLE_CARDS: Array<{
  id: string;
  title: string;
  body: string;
  buttonClass: string;
  primary: { to: string; label: string };
  secondary?: { to: string; label: string };
}> = [
  {
    id: 'teacher',
    title: '給老師',
    body: '把備課、課堂與評分收進同一個工作台；AI 草擬任務與初評，老師最後把關，真正減負。課後用「學習版 LINE」自動延續班級交流，討論、傳檔與公告集中一處。',
    buttonClass: 'bg-role-teacher hover:bg-accent-primary-hover text-on-accent',
    primary: { to: '/hub/create', label: '免費試做 1 堂互動微課 →' },
    secondary: { to: '/login?role=teacher', label: '已有帳號？進入工作台' },
  },
  {
    id: 'student-parent',
    title: '給學生與家長',
    body: '學生用白板與蘇格拉底式 AI 引導思考；家長用白話成長摘要，看見孩子的學習軌跡。課後在「學習版 LINE」班級社群提問、收公告與檔案，不用另外加群組。',
    buttonClass: 'bg-role-student text-on-accent',
    primary: { to: '/join', label: '輸入 6 碼代碼進班 →' },
    secondary: { to: '/hub', label: '試看公開互動課程' },
  },
  {
    id: 'school',
    title: '給教網中心與學校',
    body: '支援縣市自架與開放資料；資料自主、工具互通，不被單一廠商鎖定。',
    buttonClass: 'bg-accent-primary hover:bg-accent-primary-hover text-on-accent',
    primary: { to: '/hub/alliance', label: '了解免費自架與縣市專區 →' },
  },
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

function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

/**
 * ComClass 班聯網 未登入公開首頁 v3（實景劇院 6 段完整骨架）。
 *
 * 結構嚴格對齊 docs/design/2026-12-15-ui-ux-ssot.md §4 與 img/首頁參考圖.jpeg：
 * 1. 置中劇院 Hero ＋ 破框實景主舞台（含浮動快速登入＋學生 6 碼進班條）
 * 2. ComClass 三大核心特色（開放・協同・AI 智學）
 * 3. 單欄橫屏「班班相聯」全景帶（透明背景橢圓圖）
 * 4. 為 108 課綱與 AI 時代重塑教與學（3 張實景情境卡並排）
 * 5. 條件式公開課＆Learn Hub 精選 ＋ 角色分流開始區
 * 6. 底部生態橫幅 ＋ 頁尾低調信任條（技術合規字樣僅留頁尾）
 */
export function LandingPage() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const installRef = useRef<InstallPromptState | null>(null);
  const [installable, setInstallable] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [joinCode, setJoinCode] = useState('');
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

  if (!loading && user) {
    return <Navigate to={roleHomePath(user.role)} replace />;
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

  function submitJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(joinCode ? `/join?code=${joinCode}` : '/join');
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

      <main className="mx-auto w-full max-w-content px-4 pb-8 pt-8 sm:px-6 md:pt-12">
        {/* Section 1：置中劇院 Hero ＋ 破框實景主舞台 */}
        <section aria-labelledby="hero-heading" className="text-center">
          <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border border-border-subtle bg-surface-elevated px-4 py-1.5 text-landing-label font-semibold text-text-primary shadow-card">
            <span className="h-2 w-2 shrink-0 rounded-full bg-brand-amber-decor" aria-hidden="true" />
            <span>One World, One Classroom｜OMO 無界互動教學平台</span>
          </div>

          <h1
            id="hero-heading"
            className="mx-auto mt-5 max-w-4xl text-balance text-landing-hero font-bold tracking-tight text-brand-indigo"
          >
            打破教室圍牆，把世界搬進課堂
          </h1>

          <p className="mx-auto mt-4 max-w-3xl text-landing-lead text-text-secondary">
            線上線下、教室內外、教學生態三層融合，騰出精力讓老師成為教導師。
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/hub"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-accent-primary px-7 text-title font-semibold text-on-accent shadow-card transition-colors hover:bg-accent-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
            >
              免費逛活教案
            </Link>
            <Link
              to="/hub/alliance"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-border-control bg-surface-elevated px-7 text-title font-semibold text-text-primary shadow-card transition-colors hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
            >
              縣市自架共創
            </Link>
          </div>

          {/* 破框實景主舞台（浮動快速分流條＋主圖） */}
          <div className="mx-auto mt-8 max-w-[1160px] text-left">
            <div className="relative z-10 mx-auto flex max-w-[1120px] flex-col gap-3 rounded-card border border-border-subtle bg-surface-glass-strong p-3 shadow-raised backdrop-blur-[20px] lg:-mb-6 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-4 lg:py-2.5">
              <nav
                aria-label="角色入口"
                className="flex flex-wrap items-center gap-1.5 sm:gap-2"
              >
                <span className="px-1 text-landing-label font-bold text-text-primary sm:text-landing-body">
                  快速登入：
                </span>
                {ROLE_LINKS.map((entry) => (
                  <Link
                    key={entry.to}
                    to={entry.to}
                    className="inline-flex min-h-12 items-center rounded-full border border-border-subtle bg-surface-elevated px-3.5 text-landing-label font-semibold text-text-primary transition-colors hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text sm:text-landing-body"
                  >
                    {entry.label}
                  </Link>
                ))}
              </nav>

              <form
                aria-label="免登入進班"
                onSubmit={submitJoin}
                className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2.5 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0"
              >
                <label
                  htmlFor="landing-join-code"
                  className="whitespace-nowrap px-1 text-landing-label font-bold text-role-student-strong sm:text-landing-body"
                >
                  學生進班
                </label>
                <input
                  id="landing-join-code"
                  name="code"
                  value={joinCode}
                  onChange={(event) => setJoinCode(normalizeCode(event.target.value))}
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={6}
                  placeholder="輸入 6 碼課堂代碼"
                  aria-label="課堂代碼"
                  className="min-h-12 w-48 rounded-control border border-border-control bg-surface-elevated px-3 text-title font-semibold tracking-[0.14em] text-text-primary placeholder:text-landing-label placeholder:font-normal placeholder:tracking-normal placeholder:text-text-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full bg-accent-primary px-5 text-title font-semibold text-on-accent transition-colors hover:bg-accent-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
                >
                  進班
                </button>
              </form>
            </div>

            <div className="mt-3 overflow-hidden rounded-hero border border-border-subtle bg-surface-elevated shadow-raised lg:mt-0">
              <img
                src="/landing/v3/hero-classroom-museum.webp"
                alt="台灣實體教室互動大屏呈現暴龍化石破屏而出、全班驚喜互動，左下角居家學生遠距同步驚嘆，右側博物館外景老師手持手機即時直播"
                width={1344}
                height={756}
                decoding="async"
                fetchPriority="high"
                className="block h-auto w-full"
              />
            </div>
          </div>
        </section>

        {/* Section 2：ComClass 三大核心特色（3 張等寬卡片） */}
        <section aria-labelledby="pillars-heading" className="mt-16 md:mt-20">
          <h2
            id="pillars-heading"
            className="text-balance text-center text-landing-section font-bold text-brand-indigo"
          >
            ComClass 三大核心特色：開放・協同・AI 智學
          </h2>
          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {CORE_PILLARS.map((pillar) => (
              <Card key={pillar.id} className="grid content-start gap-3">
                <span
                  className={cx(
                    'inline-flex w-fit items-center rounded-full px-3.5 py-1 text-landing-label font-bold',
                    pillar.badgeClass,
                  )}
                >
                  {pillar.badge}
                </span>
                <h3 className="text-landing-card-title font-bold text-text-primary">{pillar.title}</h3>
                <p className="text-landing-body text-text-secondary">{pillar.body}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Section 3：單欄橫屏「班班相聯」全景帶（透明背景圖相容淺／深雙主題） */}
        <section aria-labelledby="network-heading" className="mt-16 text-center md:mt-20">
          <h2
            id="network-heading"
            className="text-balance text-landing-section font-bold text-brand-indigo"
          >
            一台筆電，輕鬆串聯全世界教室
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-landing-body text-text-secondary">
            跨校班級、博物館實景、科學實驗室與居家遠距端，在單一教室底座中一鍵串聯共學。
          </p>
          <div className="mx-auto mt-7 max-w-[1160px]">
            <img
              src="/landing/v3/network-oval.webp"
              alt="班班相聯全景示意：中央主控教室與遠端教室電視牆，透過光纖軌道連結跨校小組討論、國際班級、博物館實景直播、科學實驗室與居家自學端"
              width={1344}
              height={756}
              loading="lazy"
              decoding="async"
              className="mx-auto block h-auto w-full"
            />
          </div>
        </section>

        {/* Section 4：為 108 課綱與 AI 時代重塑教與學（3 張等寬實景情境卡並排） */}
        <section aria-labelledby="scenarios-heading" className="mt-16 md:mt-20">
          <h2
            id="scenarios-heading"
            className="text-balance text-center text-landing-section font-bold text-brand-indigo"
          >
            為 108 課綱與 AI 時代重塑教與學
          </h2>
          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {SCENARIO_CARDS.map((card) => (
              <Card key={card.id} className="flex flex-col gap-3">
                <span
                  className={cx(
                    'inline-flex w-fit items-center rounded-full px-3.5 py-1 text-landing-label font-bold',
                    card.badgeClass,
                  )}
                >
                  {card.badge}
                </span>
                <h3 className="text-landing-card-title font-bold text-text-primary">{card.title}</h3>
                <p className="text-landing-body text-text-secondary">{card.body}</p>
                <div className="mt-auto overflow-hidden rounded-tile border border-border-subtle bg-surface-panel pt-0">
                  <img
                    src={card.image}
                    alt={card.alt}
                    width={960}
                    height={540}
                    loading="lazy"
                    decoding="async"
                    className="block h-auto w-full"
                  />
                </div>
              </Card>
            ))}
          </div>
        </section>

        {/* Section 5：條件式公開課＆Learn Hub 活教案精選 ＋ 角色分流開始區 */}
        {showcase !== 'ready' || hasShowcaseContent ? (
          <section aria-labelledby="showcase-heading" className="mt-16 md:mt-20">
            {showcase === 'ready' && sessions.length > 0 ? (
              <div className="mb-8">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <StatusPill tone="live" surface="elevated" size="label">
                    正在進行公開課
                  </StatusPill>
                  <span className="text-landing-label text-text-secondary">
                    旁聽僅限線上即時教學（選課後才依條件輸入旁聽碼）
                  </span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {sessions.slice(0, 6).map((session) => (
                    <Card key={session.sessionId} flush className="overflow-hidden">
                      <div className="relative flex h-[68px] items-center justify-between gap-2 bg-role-student-soft px-4">
                        <span className="text-landing-label font-bold text-role-student-strong">
                          {session.subject ?? '綜合'}
                        </span>
                        <StatusPill
                          tone={session.auditRequired ? 'lock' : 'live'}
                          surface="elevated"
                          size="label"
                        >
                          {session.auditRequired ? '需旁聽碼' : '公開直入'}
                        </StatusPill>
                      </div>
                      <div className="p-4">
                        <p className="text-[1.125rem] font-bold leading-snug text-text-primary">
                          {session.lessonTitle}
                        </p>
                        <p className="mt-1.5 text-landing-label text-text-secondary">
                          {session.teacherDisplayName}
                          {session.gradeBand ? `・${session.gradeBand}` : ''}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {session.auditRequired ? (
                            <button
                              type="button"
                              onClick={() => openAudit(session)}
                              className="inline-flex min-h-12 items-center rounded-control border border-border-control px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
                            >
                              申請旁聽
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void startDirectAudit(session)}
                              disabled={auditBusy}
                              className="inline-flex min-h-12 items-center rounded-control bg-role-student px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text disabled:cursor-not-allowed disabled:opacity-50"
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

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="showcase-heading" className="text-landing-section font-bold text-brand-indigo">
                Learn Hub 活教案精選
              </h2>
              <Link
                to="/hub"
                className="inline-flex min-h-12 items-center rounded-control px-2 text-landing-body font-semibold text-accent-primary-text underline underline-offset-4 hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
              >
                查看全部教案
              </Link>
            </div>
            <p className="mt-1 text-landing-body text-text-secondary">免費共備資源・免登入即可試看</p>
            <div className="mt-5">
              {showcase === 'loading' ? <Skeleton rows={3} label="載入精選內容" /> : null}
              {showcase === 'error' ? (
                <ErrorState
                  title="無法載入精選內容"
                  message={showcaseError}
                  onRetry={loadShowcase}
                />
              ) : null}
              {showcase === 'ready' && hubResources.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {hubResources.slice(0, 4).map((resource) => (
                    <Card key={resource.id} flush className="overflow-hidden">
                      <div className="flex h-[68px] items-center justify-between gap-2 bg-role-teacher-soft px-4">
                        <span className="text-landing-label font-bold text-role-teacher-strong">
                          {resource.subject || '跨科'}
                        </span>
                        <Chip surface="elevated" size="label">
                          {resource.gradeBand || '全年段'}
                        </Chip>
                      </div>
                      <div className="grid gap-2.5 p-4">
                        <p className="text-[1.125rem] font-bold leading-snug text-text-primary">
                          {resource.title}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Chip size="label">{TRUST_LABELS[resource.trustTier] ?? '教師實戰採用'}</Chip>
                          <Chip size="label">{resource.durationBucket || '15 分鐘'}</Chip>
                        </div>
                        <div className="mt-1">
                          <Link
                            to={`/hub/resources/${resource.id}`}
                            className="inline-flex min-h-12 items-center rounded-control border border-border-control px-4 text-title font-semibold text-text-primary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
                          >
                            試看這堂課
                          </Link>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        <section aria-labelledby="roles-heading" className="mt-16 md:mt-20">
          <h2
            id="roles-heading"
            className="text-balance text-center text-landing-section font-bold text-brand-indigo"
          >
            無論你是哪個角色，馬上開始使用
          </h2>
          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {ROLE_CARDS.map((card) => (
              <Card key={card.id} className="grid content-start gap-3">
                <h3 className="text-landing-card-title font-bold text-text-primary">{card.title}</h3>
                <p className="text-landing-body text-text-secondary">{card.body}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Link
                    to={card.primary.to}
                    className={cx(
                      'inline-flex min-h-12 items-center justify-center rounded-full px-5 text-title font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text',
                      card.buttonClass,
                    )}
                  >
                    {card.primary.label}
                  </Link>
                  {card.secondary ? (
                    <Link
                      to={card.secondary.to}
                      className="inline-flex min-h-12 items-center rounded-control px-1 text-landing-body font-semibold text-accent-primary-text underline underline-offset-4 hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
                    >
                      {card.secondary.label}
                    </Link>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        </section>

        {/* Section 6：底部生態橫幅 */}
        <section
          aria-labelledby="ecosystem-banner-heading"
          className="brand-ecosystem-banner mt-16 flex flex-col items-start justify-between gap-5 rounded-hero px-6 py-8 text-brand-banner-text shadow-raised md:mt-20 md:flex-row md:items-center md:px-10 md:py-10"
        >
          <h2 id="ecosystem-banner-heading" className="text-balance text-landing-section font-bold">
            工具容易複製，共享的教育生態無法取代
          </h2>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link
              to="/hub/alliance"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand-banner-btn-bg px-6 text-title font-semibold text-brand-banner-btn-fg transition-opacity hover:opacity-90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-banner-btn-bg"
            >
              教網中心免費自架
            </Link>
            <Link
              to="/hub/alliance"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand-amber-bright px-6 text-title font-semibold text-brand-amber-on-bright transition-opacity hover:opacity-90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-amber-bright"
            >
              加入共創夥伴
            </Link>
          </div>
        </section>

        {installable || isIos ? (
          <section className="mt-8">
            <Card className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
              <p className="text-landing-body text-text-secondary">
                {isIos && !installable
                  ? 'iOS：以 Safari 分享選單「加入主畫面」，即可像 App 一樣開啟課堂。'
                  : '加入平板／手機主畫面，上課全螢幕不誤觸、戶外教學也能順暢回傳。'}
              </p>
              {installable ? (
                <button
                  type="button"
                  onClick={() => void installRef.current?.prompt()}
                  className="inline-flex min-h-12 items-center justify-center rounded-control bg-surface-panel px-5 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text"
                >
                  安裝主畫面
                </button>
              ) : null}
            </Card>
          </section>
        ) : null}

        {/* 頁尾低調信任條（技術合規字樣唯一允許出現位置） */}
        <footer className="mt-12 border-t border-border-subtle py-6 text-landing-label text-text-secondary">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            {TRUST_STRIP.map((item, index) => (
              <span key={item} className="inline-flex items-center gap-2">
                {index > 0 ? <span aria-hidden="true">｜</span> : null}
                <span>{item}</span>
              </span>
            ))}
          </div>
          <p className="mt-3">
            ComClass 班聯網・開源 AGPL-3.0・
            <Link to="/privacy" className="underline underline-offset-4">
              隱私權與客服告知
            </Link>
          </p>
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
            <p id="audit-code-error" role="alert" className="text-landing-label text-accent-warn">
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
            className="inline-flex min-h-12 items-center justify-center rounded-control bg-role-student px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary-text disabled:cursor-not-allowed disabled:opacity-50"
          >
            {auditBusy ? '驗證中…' : '驗證並進入旁聽'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
