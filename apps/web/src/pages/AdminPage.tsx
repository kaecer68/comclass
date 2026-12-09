import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { AdminOrg, AdminOverview, AdminUser } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';

const ROLE_LABELS: Record<AdminUser['role'], string> = {
  super_admin: '平台治理',
  org_admin: '機構管理',
  teacher: '教師',
  student: '學生',
  parent: '家長',
};

const SESSION_LABELS: Record<string, string> = {
  scheduled: '待開始',
  pre_class: '課前預習',
  live: '進行中',
  paused: '暫停',
  ended: '已下課',
};

function UserRow({
  user,
  viewerId,
  onChanged,
}: {
  user: AdminUser;
  viewerId: string;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [role, setRole] = useState(user.role);
  const [busy, setBusy] = useState(false);
  const self = user.id === viewerId;

  async function save() {
    setBusy(true);
    try {
      await apiClient.updateUserRole(user.id, role);
      toast.show({ title: '角色已更新', variant: 'success' });
      onChanged();
    } catch (error) {
      toast.show({ title: '更新失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2 rounded-xl bg-surface-panel p-3 md:grid-cols-[1.2fr_1fr_1fr_auto] md:items-center">
      <div>
        <p className="font-semibold">{user.displayName}</p>
        <p className="text-sm text-text-secondary">{user.email}</p>
      </div>
      <span className="text-sm text-text-secondary">
        {user.oidcProvider ? `OIDC · ${user.oidcProvider}` : '本機帳號'}
      </span>
      <select
        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3 text-base"
        value={role}
        disabled={busy || self || role === 'super_admin'}
        onChange={(event) => setRole(event.target.value as AdminUser['role'])}
      >
        {(['org_admin', 'teacher', 'student', 'parent'] as const).map((value) => (
          <option key={value} value={value}>
            {ROLE_LABELS[value]}
          </option>
        ))}
      </select>
      <Button
        variant="secondary"
        disabled={busy || self || role === user.role}
        onClick={() => void save()}
      >
        {self ? '目前帳號' : busy ? '儲存中…' : '儲存'}
      </Button>
    </div>
  );
}

export function AdminPage() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [orgs, setOrgs] = useState<AdminOrg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setError('請先登入');
      return;
    }
    let cancelled = false;
    void apiClient
      .getAdminOverview(token)
      .then(async (result) => {
        if (cancelled) return;
        setOverview(result);
        setError(null);
        if (result.viewerRole === 'super_admin') {
          const list = await apiClient.getAdminOrgs(token);
          if (!cancelled) setOrgs(list.orgs);
        } else {
          setOrgs([]);
        }
      })
      .catch((cause) => {
        if (!cancelled) setError(getErrorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <main className="mx-auto min-h-screen max-w-3xl px-4 py-10">
        <GlassPanel className="rounded-3xl p-6">
          <h1 className="text-2xl font-bold">機構管理</h1>
          <p className="mt-3 text-text-secondary">{error}</p>
          <Button className="mt-5" onClick={() => navigate('/teacher/lessons/new')}>
            建立教案
          </Button>
        </GlassPanel>
      </main>
    );
  }

  if (!overview) {
    return (
      <main className="grid min-h-screen place-items-center bg-surface-canvas p-6">
        <GlassPanel className="rounded-2xl p-6">正在載入機構資料…</GlassPanel>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 text-text-primary">
      <GlassPanel className="rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-accent-primary">機構管理後台</p>
            <h1 className="text-3xl font-bold">{overview.org.name}</h1>
            <p className="mt-1 text-sm text-text-secondary">
              {overview.org.slug} · {overview.org.plan} · 你的角色 {ROLE_LABELS[overview.viewerRole]}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => navigate('/teacher/lessons/new')}>
              建立教案
            </Button>
            <Button variant="ghost" onClick={() => setReloadKey((value) => value + 1)}>
              重新整理
            </Button>
          </div>
        </div>
      </GlassPanel>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">平台治理層</h2>
          {overview.viewerRole === 'super_admin' ? (
            <div className="mt-3 grid gap-2">
              {orgs.map((org) => (
                <div key={org.id} className="rounded-xl bg-surface-panel px-3 py-2">
                  <p className="font-semibold">{org.name}</p>
                  <p className="text-sm text-text-secondary">
                    {org.slug} · {org.plan}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-text-secondary">
              跨機構治理僅限平台治理員；目前帳號可管理本機構。
            </p>
          )}
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">機構／學校層</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl bg-surface-panel p-3">
              <dt className="text-text-secondary">教師與人員</dt>
              <dd className="text-2xl font-bold">{overview.users.length}</dd>
            </div>
            <div className="rounded-xl bg-surface-panel p-3">
              <dt className="text-text-secondary">課堂數（近期顯示 20）</dt>
              <dd className="text-2xl font-bold">{overview.recentSessions.length}</dd>
            </div>
          </dl>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">教學社群／課程層</h2>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-xl bg-surface-panel p-3">
              <p className="text-text-secondary">私人</p>
              <p className="text-2xl font-bold">{overview.lessonCounts.private}</p>
            </div>
            <div className="rounded-xl bg-surface-panel p-3">
              <p className="text-text-secondary">校本 PLC</p>
              <p className="text-2xl font-bold">{overview.lessonCounts.orgPlc}</p>
            </div>
            <div className="rounded-xl bg-surface-panel p-3">
              <p className="text-text-secondary">公開</p>
              <p className="text-2xl font-bold">{overview.lessonCounts.public}</p>
            </div>
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">課堂會話層</h2>
          <div className="mt-3 grid gap-2 text-sm">
            {overview.recentSessions.length === 0 ? (
              <p className="text-text-secondary">尚無課堂。</p>
            ) : null}
            {overview.recentSessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-panel px-3 py-2"
              >
                <span className="font-mono">{session.joinCode}</span>
                <span className="text-text-secondary">
                  {SESSION_LABELS[session.status] ?? session.status}
                </span>
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>

      <GlassPanel className="mt-4 rounded-2xl p-5">
        <h2 className="text-xl font-bold">使用者與角色</h2>
        <p className="mt-1 text-sm text-text-secondary">
          角色變更會寫入稽核紀錄；不能變更自己的角色。
        </p>
        <div className="mt-3 grid gap-2">
          {overview.users.map((user) => (
            <UserRow
              key={user.id}
              user={user}
              viewerId={overview.viewerId}
              onChanged={() => setReloadKey((value) => value + 1)}
            />
          ))}
        </div>
      </GlassPanel>
    </main>
  );
}
