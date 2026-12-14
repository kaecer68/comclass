import { useEffect, useState } from 'react';
import { Button, GlassPanel } from '@comclass/ui';
import { useNavigate } from 'react-router-dom';
import type { AdminOverview, Course, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RoleShell } from '../../components/RoleShell.js';

export function SchoolDashboardPage() {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setError('請先登入');
      return;
    }
    let active = true;
    void Promise.all([
      apiClient.getAdminOverview(token),
      apiClient.listCourses(token),
      apiClient.listSessions({}, token),
    ])
      .then(([overviewResult, courseResult, sessionResult]) => {
        if (!active) return;
        setOverview(overviewResult);
        setCourses(courseResult);
        setSessions(sessionResult);
        setError(null);
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學校工作台</p>
          <h1 className="mt-1 text-3xl font-bold">{overview?.org.name ?? '機構總覽'}</h1>
          {error ? <p className="mt-2 text-sm text-accent-danger">{error}</p> : null}
          <Button className="mt-4 min-h-12" onClick={() => navigate('/school/video')}>
            影音與錄影政策
          </Button>
        </GlassPanel>
        <div className="grid gap-4 md:grid-cols-3">
          <GlassPanel className="rounded-2xl p-5">
            <p className="text-sm text-text-secondary">班級數</p>
            <p className="mt-1 text-3xl font-bold">{courses.length}</p>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-5">
            <p className="text-sm text-text-secondary">近期課堂</p>
            <p className="mt-1 text-3xl font-bold">{sessions.length}</p>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-5">
            <p className="text-sm text-text-secondary">機構人員</p>
            <p className="mt-1 text-3xl font-bold">{overview?.users.length ?? 0}</p>
          </GlassPanel>
        </div>
        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">近期課堂</h2>
          <div className="mt-3 grid gap-2">
            {sessions.slice(0, 6).map((session) => (
              <div key={session.id} className="rounded-xl bg-surface-panel px-3 py-2 text-sm">
                <span className="font-semibold">{session.lessonTitle}</span>
                <span className="ml-2 text-text-secondary">{session.courseName ?? '未綁定班級'}</span>
                <span className="ml-2 text-text-secondary">
                  {SESSION_STATUS_LABELS[session.status] ?? session.status}
                </span>
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </RoleShell>
  );
}
