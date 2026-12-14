import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Button, GlassPanel } from '@comclass/ui';
import { roleHomePath, useAuth } from '../lib/auth-context.js';
import { setupInstallPrompt, type InstallPromptState } from '../lib/install-prompt.js';

const ENTRIES = [
  {
    to: '/login?role=teacher',
    badge: '教師／學校登入',
    description: '教師與學校管理員由此進入工作台，管理班級、教案與課堂。',
    className: 'bg-surface-panel',
  },
  {
    to: '/login?role=student',
    badge: '學生進班',
    description: '學生使用 6 碼班級加入碼或實名登入，進入翻轉學習課堂。',
    className: 'bg-surface-panel',
  },
  {
    to: '/projector',
    badge: '教室投影畫面配對',
    description: '以 6 碼投影配對碼連結教室大螢幕，全螢幕顯示課堂內容。',
    className: 'bg-surface-panel',
  },
  {
    to: '/login?role=parent',
    badge: '家長登入',
    description: '家長登入後查看已核准孩子的班級與課堂摘要。',
    className: 'bg-surface-panel',
  },
];

export function LandingPage() {
  const { user, loading } = useAuth();
  const installRef = useRef<InstallPromptState | null>(null);
  const [installable, setInstallable] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const prompt = setupInstallPrompt();
    installRef.current = prompt;
    setIsIos(prompt.isIos);
    const onPrompt = () => setInstallable(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);
  // 已登入使用者回到 / 時直接分流到所屬工作台，不停留在靜態門面頁
  if (!loading && user) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }
  return (
    <main className="min-h-screen bg-surface-canvas px-4 py-10 text-text-primary">
      <section className="mx-auto grid max-w-6xl gap-6">
        <GlassPanel className="rounded-3xl p-8 text-center">
          <p className="text-lg font-bold text-accent-primary">ComClass</p>
          <h1 className="mt-2 text-4xl font-bold">智慧互動教室與線上學習平台</h1>
          <p className="mt-3 text-text-secondary">
            依角色自動分流：學校、教師、學生、家長各入其工作台。
          </p>
        </GlassPanel>

        <div className="grid gap-4 md:grid-cols-2">
          {ENTRIES.map((entry) => (
            <Link key={entry.to} to={entry.to} className="block">
              <div className={`grid min-h-24 gap-2 rounded-2xl border border-border-subtle p-5 ${entry.className}`}>
                <span className="text-2xl font-bold">{entry.badge}</span>
                <span className="text-sm text-text-secondary">{entry.description}</span>
              </div>
            </Link>
          ))}
        </div>

        {installable || isIos ? (
          <GlassPanel className="flex flex-col items-start justify-between gap-4 rounded-2xl p-5 md:flex-row md:items-center">
            <p className="text-sm font-semibold text-text-secondary">
              {isIos && !installable
                ? 'iOS：以 Safari 分享選單「加入主畫面」，即可像 App 一樣開啟課堂。'
                : '安裝主畫面後可全螢幕開啟課堂，外景採集亦更順暢。'}
            </p>
            {installable ? (
              <Button className="min-h-12 w-full md:w-auto" onClick={() => void installRef.current?.prompt()}>
                安裝主畫面
              </Button>
            ) : null}
          </GlassPanel>
        ) : null}

        <GlassPanel className="flex flex-col items-start justify-between gap-4 rounded-2xl p-5 md:flex-row md:items-center">
          <p className="text-sm font-semibold text-text-secondary">
            沒有帳號也可以匿名進班，輸入教師提供的 6 碼課堂代碼即可參與課堂。
          </p>
          <Link to="/join" className="w-full md:w-auto">
            <Button className="min-h-12 w-full md:w-auto">匿名進班（免登入）</Button>
          </Link>
        </GlassPanel>
      </section>
    </main>
  );
}
