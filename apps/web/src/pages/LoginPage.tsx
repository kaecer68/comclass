import { useContext, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, setToken } from '../lib/api-client.js';
import { AuthContext, roleHomePath } from '../lib/auth-context.js';
import { Card } from '../components/ui/Card.js';

export interface OidcProviderSummary {
  id: string;
  label: string;
}

type LoginPortalRole = 'teacher' | 'student' | 'parent' | 'school';

const ROLE_COPY: Record<LoginPortalRole, { title: string; description: string; register: boolean }> = {
  teacher: {
    title: '教師與學校登入',
    description: '管理班級、教案、課堂與學校成員。',
    register: true,
  },
  student: {
    title: '學生登入',
    description: '使用學校帳號登入，或使用 6 碼課堂代碼免登入。',
    register: false,
  },
  parent: {
    title: '家長登入',
    description: '登入後僅顯示已核准孩子的班級與課堂摘要。',
    register: false,
  },
  school: {
    title: '學校行政登入',
    description: '管理全校班級、影音政策與 AI 治理設定。',
    register: false,
  },
};

function safeReturnTo(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null;
  if ([...value].some((char) => char.charCodeAt(0) < 32)) return null;
  return value;
}

export function extractOidcToken(hash: string): string | null {
  return extractOidcFragment(hash).token;
}

export function extractOidcFragment(hash: string): { token: string | null; returnTo: string } {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('oidc_token');
  const rawReturnTo = params.get('returnTo') ?? '/';
  const returnTo =
    rawReturnTo.startsWith('/') &&
    !rawReturnTo.startsWith('//') &&
    !rawReturnTo.includes('\\') &&
    ![...rawReturnTo].some((char) => char.charCodeAt(0) < 32)
      ? rawReturnTo
      : '/';
  return { token: token && token.length > 0 ? token : null, returnTo };
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const authContext = useContext(AuthContext);
  const requestedRole = searchParams.get('role');
  const portalRole: LoginPortalRole =
    requestedRole === 'student' || requestedRole === 'parent' || requestedRole === 'school'
      ? requestedRole
      : 'teacher';
  const roleCopy = ROLE_COPY[portalRole];
  const returnTo = safeReturnTo(searchParams.get('returnTo'));
  const [mode, setMode] = useState<'login' | 'register'>(roleCopy.register ? 'register' : 'login');
  const [orgName, setOrgName] = useState('示範學校');
  const [orgSlug, setOrgSlug] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('Password123!');
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<OidcProviderSummary[]>([]);

  useEffect(() => {
    const fragment = extractOidcFragment(window.location.hash);
    if (fragment.token) {
      setToken(fragment.token);
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      void (async () => {
        await authContext?.refresh();
        navigate(fragment.returnTo, { replace: true });
      })();
    }
  }, [navigate, authContext]);

  useEffect(() => {
    if (!roleCopy.register) setMode('login');
  }, [roleCopy.register]);

  useEffect(() => {
    let active = true;
    void fetch('/api/v1/auth/oidc/providers')
      .then(async (response) => (response.ok ? ((await response.json()) as { providers?: OidcProviderSummary[] }) : null))
      .then((data) => {
        if (active && data?.providers) setProviders(data.providers);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function startOidc(provider: OidcProviderSummary) {
    window.location.assign(
      `/api/v1/auth/oidc/${provider.id}/start?returnTo=${encodeURIComponent(returnTo ?? '/')}`,
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const user =
        mode === 'register'
          ? authContext?.register
            ? await authContext.register({
                orgName,
                orgSlug: orgSlug || `school-${Date.now()}`,
                email,
                password,
                displayName,
              })
            : await apiClient
                .register({
                  orgName,
                  orgSlug: orgSlug || `school-${Date.now()}`,
                  email,
                  password,
                  displayName,
                })
                .then((auth) => {
                  setToken(auth.token);
                  return auth.user;
                })
          : authContext?.login
            ? await authContext.login({ email, password })
            : await apiClient.login({ email, password }).then((auth) => {
                setToken(auth.token);
                return auth.user;
              });
      await authContext?.refresh();
      navigate(returnTo ?? roleHomePath(user.role), { replace: true });
    } catch (error) {
      toast.show({ title: '登入失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl items-center px-4 py-8">
      <Card className="w-full">
        <p className="text-sm font-bold text-accent-primary">ComClass</p>
        <h1 className="mt-1 text-3xl font-bold">
          {mode === 'register' ? '建立教師帳號' : roleCopy.title}
        </h1>
        <p className="mt-2 text-sm text-text-secondary">{roleCopy.description}</p>
        <form className="mt-5 grid gap-3" onSubmit={(event) => void submit(event)}>
          {mode === 'register' && roleCopy.register ? (
            <>
              <label className="grid gap-1 text-sm font-semibold">
                學校名稱
                <input
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                  value={orgName}
                  onChange={(event) => setOrgName(event.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-sm font-semibold">
                學校代號
                <input
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                  value={orgSlug}
                  onChange={(event) => setOrgSlug(event.target.value)}
                  placeholder="例如 zzes"
                />
              </label>
              <label className="grid gap-1 text-sm font-semibold">
                教師姓名
                <input
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  required
                />
              </label>
            </>
          ) : null}
          <label className="grid gap-1 text-sm font-semibold">
            電子郵件
            <input
              type="email"
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            密碼
            <input
              type="password"
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base font-normal"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
            />
          </label>
          <Button type="submit" disabled={busy}>
            {busy ? '處理中…' : mode === 'register' ? '註冊並開始備課' : '登入'}
          </Button>
        </form>
        {roleCopy.register ? (
          <Button
            variant="ghost"
            className="mt-3"
            onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
          >
            {mode === 'register' ? '已有帳號，改為登入' : '沒有帳號，建立教師帳號'}
          </Button>
        ) : null}
        {portalRole === 'student' ? (
          <p className="mt-4 text-sm">
            <Link className="font-semibold text-accent-primary" to="/join">
              使用 6 碼課堂代碼免登入
            </Link>
          </p>
        ) : null}
        {providers.length > 0 ? (
          <section className="mt-5 border-t border-border-subtle pt-4">
            <p className="text-sm font-semibold text-text-secondary">使用機構帳號登入</p>
            <div className="mt-3 grid gap-2">
              {providers.map((provider) => (
                <Button
                  key={provider.id}
                  variant="secondary"
                  className="w-full"
                  onClick={() => startOidc(provider)}
                >
                  {provider.label}
                </Button>
              ))}
            </div>
          </section>
        ) : null}
      </Card>
    </main>
  );
}
