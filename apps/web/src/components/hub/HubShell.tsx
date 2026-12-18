import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import {
  clearHubToken,
  getHubToken,
  hubApi,
  setHubToken,
  type HubUser,
} from '../../lib/hub-api-client.js';
import { Modal } from '../ui/Modal.js';

interface HubAuthContextValue {
  user: HubUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  openAuth: (mode?: 'login' | 'register') => void;
  logout: () => void;
}

const HubAuthContext = createContext<HubAuthContextValue | null>(null);

export function useHubAuth(): HubAuthContextValue {
  const context = useContext(HubAuthContext);
  if (!context) throw new Error('useHubAuth 必須在 HubShell 內使用');
  return context;
}

export function HubShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const toast = useToast();
  const [user, setUser] = useState<HubUser | null>(null);
  const [loading, setLoading] = useState(Boolean(getHubToken()));
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    if (!getHubToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const result = await hubApi.auth.me();
      setUser(result.user);
    } catch {
      clearHubToken();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  function openAuth(mode: 'login' | 'register' = 'login') {
    setAuthMode(mode);
    setError(null);
    setAuthOpen(true);
  }

  function logout() {
    clearHubToken();
    setUser(null);
    toast.show({ title: '已登出 Hub 帳號', variant: 'success' });
  }

  async function submitAuth() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        authMode === 'login'
          ? await hubApi.auth.login({ email: email.trim(), password })
          : await hubApi.auth.register({
              email: email.trim(),
              password,
              displayName: displayName.trim() || email.split('@')[0] || 'Hub 使用者',
            });
      setHubToken(result.token);
      setUser(result.user);
      setAuthOpen(false);
      toast.show({ title: authMode === 'login' ? '已登入' : '已建立 Hub 帳號', variant: 'success' });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失敗，請稍後再試');
    } finally {
      setBusy(false);
    }
  }

  const contextValue = useMemo<HubAuthContextValue>(
    () => ({ user, loading, refresh, openAuth, logout }),
    [user, loading],
  );

  const isAdmin = user?.role === 'admin' || user?.role === 'moderator';
  const isLearnHost =
    typeof window !== 'undefined' && window.location.hostname.startsWith('learn.');
  const schoolHomeHref = isLearnHost
    ? `${window.location.protocol}//${window.location.hostname.slice(6)}/`
    : '/';
  const navItems = [
    { to: '/hub', label: '找現成教案' },
    { to: '/hub/create', label: '把影片／簡報變互動課' },
    { to: '/hub/bag', label: '我的備課袋' },
  ];

  return (
    <HubAuthContext.Provider value={contextValue}>
      <div className="min-h-screen bg-surface-canvas text-text-primary">
        <header className="sticky top-0 z-30 border-b border-border-subtle bg-surface-glass backdrop-blur-[20px]">
          <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/hub"
                className="inline-flex min-h-12 items-center rounded-xl px-2 text-xl font-bold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                班聯網 Learn Hub
              </Link>
              <span className="rounded-full bg-accent-lock-soft px-3 py-1 text-sm font-semibold text-text-primary">
                免費共備資源
              </span>
              {isLearnHost ? (
                <a
                  href={schoolHomeHref}
                  className="inline-flex min-h-12 items-center rounded-xl px-2 text-sm font-semibold text-text-secondary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  進入校內教室
                </a>
              ) : (
                <Link
                  to="/"
                  className="inline-flex min-h-12 items-center rounded-xl px-2 text-sm font-semibold text-text-secondary hover:bg-surface-panel focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  進入校內教室
                </Link>
              )}
            </div>
            <nav aria-label="Hub 主導覽" className="flex flex-wrap items-center gap-2">
              {navItems.map((item) => {
                const active =
                  item.to === '/hub'
                    ? location.pathname === '/hub' || location.pathname.startsWith('/hub/resources/')
                    : location.pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`inline-flex min-h-12 min-w-12 items-center rounded-xl px-4 text-base font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary ${
                      active
                        ? 'bg-accent-primary text-on-accent'
                        : 'bg-surface-panel text-text-primary hover:bg-surface-elevated'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              {isAdmin ? (
                <Link
                  to="/hub/admin"
                  className="inline-flex min-h-12 min-w-12 items-center rounded-xl bg-surface-panel px-4 text-base font-semibold text-text-primary transition-colors hover:bg-surface-elevated"
                >
                  平台內容把關後台
                </Link>
              ) : null}
              <Link
                to="/hub/alliance"
                className="inline-flex min-h-12 min-w-12 items-center rounded-xl bg-surface-panel px-4 text-base font-semibold text-text-primary transition-colors hover:bg-surface-elevated"
              >
                加入共創聯盟
              </Link>
              {user ? (
                <>
                  <span className="rounded-full bg-surface-panel px-3 py-2 text-sm font-semibold text-text-primary">
                    {user.displayName}
                  </span>
                  <Button variant="ghost" className="min-h-12" onClick={logout}>
                    登出
                  </Button>
                </>
              ) : (
                <Button variant="secondary" className="min-h-12" onClick={() => openAuth('login')}>
                  登入／註冊
                </Button>
              )}
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-4 py-6">{children}</main>

        <Modal
          open={authOpen}
          onClose={() => setAuthOpen(false)}
          title={authMode === 'login' ? '登入 Hub 帳號' : '建立 Hub 帳號'}
          description="Hub 帳號與校內帳號分開；登入後可儲存備課袋、策展清單與共創聯盟資料。"
        >
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="登入或註冊">
              <Button
                variant={authMode === 'login' ? 'primary' : 'secondary'}
                className="min-h-12"
                role="tab"
                aria-selected={authMode === 'login'}
                onClick={() => setAuthMode('login')}
              >
                登入
              </Button>
              <Button
                variant={authMode === 'register' ? 'primary' : 'secondary'}
                className="min-h-12"
                role="tab"
                aria-selected={authMode === 'register'}
                onClick={() => setAuthMode('register')}
              >
                註冊
              </Button>
            </div>
            {authMode === 'register' ? (
              <label className="grid gap-1 text-sm font-semibold">
                顯示名稱
                <input
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="例如 林怡君老師"
                />
              </label>
            ) : null}
            <label className="grid gap-1 text-sm font-semibold">
              電子郵件
              <input
                type="email"
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.tw"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              密碼
              <input
                type="password"
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="至少 8 個字元"
              />
            </label>
            {error ? (
              <p role="alert" className="rounded-xl bg-accent-warn-soft p-3 text-sm font-semibold text-text-primary">
                {error}
              </p>
            ) : null}
            <Button
              variant="primary"
              className="min-h-12"
              disabled={busy || !email.trim() || !password}
              onClick={() => void submitAuth()}
            >
              {busy ? '處理中…' : authMode === 'login' ? '登入' : '建立帳號'}
            </Button>
          </div>
        </Modal>
      </div>
    </HubAuthContext.Provider>
  );
}

export function HubPageFrame({ children }: { children: ReactNode }) {
  return (
    <HubShell>
      <div className="grid gap-6">{children}</div>
    </HubShell>
  );
}

export function HubPanel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <GlassPanel className={`rounded-2xl p-4 ${className}`}>{children}</GlassPanel>;
}
