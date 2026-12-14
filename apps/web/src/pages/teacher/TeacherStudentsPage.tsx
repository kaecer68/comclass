import { useEffect, useState } from 'react';
import { Button, useToast } from '@comclass/ui';
import type { PreClassSummary, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';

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
        <PageTitleCard
          role="teacher"
          badge="教師專屬空間"
          title="班級學生與課前學情"
          description="教師工作台"
        />
        <div className="grid gap-3 md:grid-cols-2">
          {sessions.map((session) => (
            <Card key={session.id}>
              <h2 className="text-xl font-bold">{session.lessonTitle}</h2>
              <p className="text-sm text-text-secondary">{session.courseName ?? '未綁定班級'}</p>
              <Button className="mt-3" disabled={busyId === session.id} onClick={() => void loadSummary(session)}>
                查看課前學情
              </Button>
            </Card>
          ))}
        </div>
        {summary ? (
          <Card>
            <h2 className="text-xl font-bold">課前學情雷達</h2>
            <p className="mt-1 text-sm text-text-secondary">
              {summary.studentCount} 位學生 · {summary.submittedStudentCount} 位已作答
            </p>
          </Card>
        ) : null}
      </div>
    </RoleShell>
  );
}
