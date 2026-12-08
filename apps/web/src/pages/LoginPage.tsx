import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, setToken } from '../lib/api-client.js';

export function LoginPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [orgName, setOrgName] = useState('示範學校');
  const [orgSlug, setOrgSlug] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('Password123!');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const auth =
        mode === 'register'
          ? await apiClient.register({
              orgName,
              orgSlug: orgSlug || `school-${Date.now()}`,
              email,
              password,
              displayName,
            })
          : await apiClient.login({ email, password });
      setToken(auth.token);
      navigate('/lessons/new');
    } catch (error) {
      toast.show({ title: '登入失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl items-center px-4 py-8">
      <GlassPanel className="w-full rounded-3xl p-6">
        <p className="text-sm font-bold text-accent-primary">ComClass</p>
        <h1 className="mt-1 text-3xl font-bold">
          {mode === 'register' ? '建立教師帳號' : '教師登入'}
        </h1>
        <form className="mt-5 grid gap-3" onSubmit={(event) => void submit(event)}>
          {mode === 'register' ? (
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
        <Button
          variant="ghost"
          className="mt-3"
          onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
        >
          {mode === 'register' ? '已有帳號，改為登入' : '沒有帳號，建立教師帳號'}
        </Button>
      </GlassPanel>
    </main>
  );
}
