import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { ParentOverview } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { NowCard } from '../../components/NowCard.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';

export function ParentDashboardPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [overview, setOverview] = useState<ParentOverview | null>(null);
  const [studentEmail, setStudentEmail] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const token = getToken();
    if (!token) return;
    try {
      setOverview(await apiClient.getParentOverview(token));
    } catch (error) {
      toast.show({ title: '載入親子摘要失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function requestLink(event: React.FormEvent) {
    event.preventDefault();
    const token = getToken();
    if (!token) return;
    setBusy(true);
    try {
      await apiClient.createParentLink({ studentEmail }, token);
      toast.show({ title: '已送出親子綁定申請', variant: 'success' });
      setStudentEmail('');
    } catch (error) {
      toast.show({ title: '送出申請失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <p className="text-sm font-semibold text-text-secondary">家長工作台</p>
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">家長工作台</p>
          <h1 className="mt-1 text-3xl font-bold">孩子的學習摘要</h1>
        </GlassPanel>
        {(() => {
          if (!overview) return null;
          const liveChild = overview.children.find((child) =>
            child.recentSessions.some(
              (session) => session.status === 'live' || session.status === 'paused',
            ),
          );
          const liveSession = liveChild?.recentSessions.find(
            (session) => session.status === 'live' || session.status === 'paused',
          );
          return (
            <NowCard
              live={Boolean(liveSession)}
              eyebrow={liveSession ? '現在進行中' : '目前狀態'}
              title={
                liveSession && liveChild
                  ? `${liveChild.displayName} 正在上課`
                  : '目前沒有進行中的課堂'
              }
              description={
                liveSession && liveChild
                  ? `${liveSession.lessonTitle}。家長端不會進入教室；課後回放與報告由教師發布。`
                  : '你可以查看教師已核准的學習報告；未核准草稿不會提前露出。'
              }
              primaryLabel="查看學習報告"
              onPrimary={() => navigate('/parent/reports')}
            />
          );
        })()}
        {overview && overview.children.length === 0 ? (
          <GlassPanel className="rounded-2xl p-5">
            <p className="font-semibold">尚無已核准之親子綁定，請聯繫學校管理員核准</p>
            <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(event) => void requestLink(event)}>
              <label className="grid gap-1 text-sm font-semibold">
                孩子電子郵件
                <input
                  type="email"
                  className="min-h-12 min-w-64 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={studentEmail}
                  onChange={(event) => setStudentEmail(event.target.value)}
                  required
                />
              </label>
              <Button type="submit" disabled={busy}>申請綁定</Button>
            </form>
          </GlassPanel>
        ) : null}
        {overview?.children.map((child) => (
          <GlassPanel key={child.studentUserId} className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">{child.displayName}</h2>
            <p className="mt-1 text-sm text-text-secondary">
              {child.courses.map((course) => `${course.name}（${course.subject}）`).join('、') || '尚無班級'}
            </p>
            <div className="mt-3 grid gap-2">
              {child.recentSessions.map((session) => (
                <div key={session.id} className="rounded-xl bg-surface-panel px-3 py-2 text-sm">
                  {session.lessonTitle} · {SESSION_STATUS_LABELS[session.status]}
                </div>
              ))}
            </div>
          </GlassPanel>
        ))}
      </div>
    </RoleShell>
  );
}
