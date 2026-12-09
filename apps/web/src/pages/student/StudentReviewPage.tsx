import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function StudentReviewPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .listSessions({ status: 'ended' }, token)
      .then((rows) => {
        if (active) setSessions(rows);
      })
      .catch((cause) => {
        if (active) toast.show({ title: '載入課後回放失敗', description: getErrorMessage(cause), variant: 'error' });
      });
    return () => {
      active = false;
    };
  }, []);

  async function enter(session: SessionListItem) {
    const token = getToken();
    if (!token) return;
    setBusyId(session.id);
    try {
      const entered = await apiClient.enterSession(session.id, token);
      sessionStorage.setItem(
        `comclass.student.${session.id}`,
        JSON.stringify({ sessionId: session.id, token: entered.wsToken }),
      );
      navigate(`/sessions/${session.id}/student`);
    } catch (error) {
      toast.show({ title: '進入回放失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學生工作台</p>
          <h1 className="mt-1 text-3xl font-bold">課後回放</h1>
        </GlassPanel>
        <div className="grid gap-3">
          {sessions.map((session) => (
            <GlassPanel key={session.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{session.lessonTitle}</h2>
              <p className="mt-1 text-sm text-text-secondary">{session.courseName ?? '未綁定班級'}</p>
              <Button className="mt-3" variant="secondary" disabled={busyId === session.id} onClick={() => void enter(session)}>
                進入回放
              </Button>
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
