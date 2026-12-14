import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RoleShell } from '../../components/RoleShell.js';

/** 開課時間顯示格式：月/日 ＋ 24 小時制時分。 */
function formatClassTime(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('zh-TW', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function TeacherSessionsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  // 從班級名冊「查看班級課堂」帶入 ?courseId= 篩選
  const courseFilter = searchParams.get('courseId') ?? '';
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const token = getToken();
    if (!token) return;
    try {
      const query: { status?: string; courseId?: string } = {};
      if (statusFilter) query.status = statusFilter;
      if (courseFilter) query.courseId = courseFilter;
      setSessions(await apiClient.listSessions(query, token));
    } catch (error) {
      toast.show({ title: '載入課堂失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  useEffect(() => {
    void load();
  }, [statusFilter, courseFilter]);

  async function enter(session: SessionListItem) {
    const token = getToken();
    if (!token) return;
    setBusyId(session.id);
    try {
      const entered = await apiClient.enterSession(session.id, token);
      sessionStorage.setItem(
        `comclass.lead.${session.id}`,
        JSON.stringify({
          sessionId: entered.sessionId,
          participantId: entered.participantId,
          token: entered.wsToken,
        }),
      );
      navigate(`/sessions/${session.id}/lead`);
    } catch (error) {
      toast.show({ title: '進入教室失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function start(session: SessionListItem) {
    const token = getToken();
    if (!token) return;
    setBusyId(session.id);
    try {
      await apiClient.updateSessionStatus(session.id, 'live', token);
      toast.show({ title: '課堂已開始', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '開始課堂失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">教師工作台</p>
          <h1 className="mt-1 text-3xl font-bold">課堂管理</h1>
          <select
            className="mt-4 min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">全部狀態</option>
            <option value="pre_class">課前預習</option>
            <option value="live">上課中</option>
            <option value="ended">已下課</option>
          </select>
        </GlassPanel>
        <div className="grid gap-3">
          {sessions.map((session) => {
            const classTime = formatClassTime(session.startedAt ?? session.scheduledAt);
            const ended = session.status === 'ended';
            return (
              <GlassPanel key={session.id} className="rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xl font-bold">{session.lessonTitle}</h2>
                    <p className="text-sm text-text-secondary">
                      {session.courseName ?? '未綁定班級'} ·{' '}
                      {SESSION_STATUS_LABELS[session.status] ?? session.status}
                    </p>
                    <p className="text-sm text-text-secondary">
                      {classTime ? `開課時間 ${classTime}` : '尚未排定開課時間'}
                    </p>
                  </div>
                  <span className="font-mono text-sm">課堂代碼 {session.joinCode}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button disabled={busyId === session.id} onClick={() => void enter(session)}>進入教室</Button>
                  <Button
                    variant="secondary"
                    disabled={busyId === session.id || session.status === 'live' || ended}
                    onClick={() => void start(session)}
                  >
                    開始上課
                  </Button>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      </div>
    </RoleShell>
  );
}
