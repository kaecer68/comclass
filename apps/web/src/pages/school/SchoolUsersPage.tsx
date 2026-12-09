import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { AdminOverview, AdminUser, ParentLink } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { useAuth } from '../../lib/auth-context.js';
import { RoleShell } from '../../components/RoleShell.js';
import { LINK_STATUS_LABELS } from '../../lib/status-labels.js';

const ROLE_LABELS: Record<AdminUser['role'], string> = {
  super_admin: '平台治理',
  org_admin: '機構管理',
  teacher: '教師',
  student: '學生',
  parent: '家長',
};

export function SchoolUsersPage() {
  const toast = useToast();
  const { user: me } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [links, setLinks] = useState<ParentLink[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<'teacher' | 'student' | 'parent'>('student');
  const [newPassword, setNewPassword] = useState('');

  async function createUser() {
    const token = getToken();
    if (!token) return;
    setBusyId('create');
    try {
      await apiClient.createUserByAdmin(
        { email: newEmail.trim(), displayName: newName.trim(), role: newRole, password: newPassword },
        token,
      );
      toast.show({ title: '帳號已建立', variant: 'success' });
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      await load();
    } catch (error) {
      toast.show({ title: '建立帳號失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function load() {
    const token = getToken();
    if (!token) return;
    try {
      const [overviewResult, linkResult] = await Promise.all([
        apiClient.getAdminOverview(token),
        apiClient.listParentLinks(token),
      ]);
      setOverview(overviewResult);
      setLinks(linkResult);
    } catch (error) {
      toast.show({ title: '載入人員失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function review(link: ParentLink, status: 'approved' | 'revoked') {
    const token = getToken();
    if (!token) return;
    setBusyId(link.id);
    try {
      await apiClient.reviewParentLink(link.id, { status }, token);
      toast.show({ title: status === 'approved' ? '已核准親子綁定' : '已撤銷親子綁定', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '更新綁定失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function changeRole(user: AdminUser, role: string) {
    const token = getToken();
    if (!token) return;
    setBusyId(user.id);
    try {
      await apiClient.updateUserRole(user.id, role, token);
      toast.show({ title: '角色已更新', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '角色更新失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學校工作台</p>
          <h1 className="mt-1 text-3xl font-bold">人員、角色與親子綁定</h1>
        </GlassPanel>
        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">建立帳號</h2>
          <form
            className="mt-3 grid gap-3 md:grid-cols-5"
            onSubmit={(event) => {
              event.preventDefault();
              void createUser();
            }}
          >
            <label className="grid gap-1 text-sm font-semibold">
              電子郵件
              <input
                type="email"
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              姓名
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                required
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              身分
              <select
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={newRole}
                onChange={(event) => setNewRole(event.target.value as 'teacher' | 'student' | 'parent')}
              >
                <option value="student">學生</option>
                <option value="teacher">教師</option>
                <option value="parent">家長</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              初始密碼
              <input
                type="password"
                minLength={8}
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
              />
            </label>
            <Button type="submit" disabled={busyId === 'create' || !newEmail || !newName || newPassword.length < 8}>
              {busyId === 'create' ? '建立中…' : '建立帳號'}
            </Button>
          </form>
        </GlassPanel>
        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">人員</h2>
          <div className="mt-3 grid gap-2">
            {(overview?.users ?? []).map((user) => (
              <div key={user.id} className="grid gap-2 rounded-xl bg-surface-panel p-3 md:grid-cols-[1fr_auto_auto] md:items-center">
                <div>
                  <p className="font-semibold">{user.displayName}</p>
                  <p className="text-sm text-text-secondary">{user.email}</p>
                </div>
                <span className="text-sm">{ROLE_LABELS[user.role]}</span>
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={user.role}
                  // 防呆：不可修改自己或平台治理員的角色，避免誤降權或鎖死
                  disabled={busyId === user.id || user.id === me?.id || user.role === 'super_admin'}
                  onChange={(event) => void changeRole(user, event.target.value)}
                >
                  <option value="org_admin">機構管理</option>
                  <option value="teacher">教師</option>
                  <option value="student">學生</option>
                  <option value="parent">家長</option>
                </select>
              </div>
            ))}
          </div>
        </GlassPanel>
        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">親子綁定審核</h2>
          {links.length === 0 ? (
            <p className="mt-3 text-sm text-text-secondary">目前沒有親子綁定申請。</p>
          ) : null}
          <div className="mt-3 grid gap-2">
            {links.map((link) => (
              <div key={link.id} className="grid gap-3 rounded-xl bg-surface-panel p-3 md:grid-cols-[1fr_auto] md:items-center">
                <div>
                  <p className="font-semibold">{link.parentDisplayName} → {link.studentDisplayName ?? '（待核准後顯示）'}</p>
                  <p className="text-sm text-text-secondary">{LINK_STATUS_LABELS[link.status] ?? link.status} · {link.parentEmail}{link.studentEmail ? ` / ${link.studentEmail}` : ''}</p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={busyId === link.id || link.status === 'approved'}
                    onClick={() => void review(link, 'approved')}
                  >
                    核准
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busyId === link.id || link.status === 'revoked'}
                    onClick={() => void review(link, 'revoked')}
                  >
                    撤銷
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </RoleShell>
  );
}
