import { useEffect, useState } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { PreClassSummary, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function TeacherStudentsPage() {
  const toast = useToast();
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [summary, setSummary] = useState<PreClassSummary | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .listSessions({ status: 'pre_class' }, token)
      .then((rows) => {
        if (active) setSessions(rows);
      })
      .catch((cause) => {
        if (active) toast.show({ title: '載入課堂失敗', description: getErrorMessage(cause), variant: 'error' });
      });
    return () => {
      active = false;
    };
  }, []);

  async function loadSummary(session: SessionListItem) {
    const token = getToken();
    if (!token) return;
    setBusyId(session.id);
    try {
      setSummary(await apiClient.getPreClassSummary(session.id, token));
    } catch (error) {
      toast.show({ title: '載入學情失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">教師工作台</p>
          <h1 className="mt-1 text-3xl font-bold">班級學生與課前學情</h1>
        </GlassPanel>
        <div className="grid gap-3 md:grid-cols-2">
          {sessions.map((session) => (
            <GlassPanel key={session.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{session.lessonTitle}</h2>
              <p className="text-sm text-text-secondary">{session.courseName ?? '未綁定班級'}</p>
              <Button className="mt-3" disabled={busyId === session.id} onClick={() => void loadSummary(session)}>
                查看課前學情
              </Button>
            </GlassPanel>
          ))}
        </div>
        {summary ? (
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">課前學情雷達</h2>
            <p className="mt-1 text-sm text-text-secondary">
              {summary.studentCount} 位學生 · {summary.submittedStudentCount} 位已作答
            </p>
          </GlassPanel>
        ) : null}
      </div>
    </RoleShell>
  );
}
