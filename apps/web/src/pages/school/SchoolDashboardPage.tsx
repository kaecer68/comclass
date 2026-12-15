import { useEffect, useState } from 'react';
import { Button} from '@comclass/ui';
import { useNavigate } from 'react-router-dom';
import type { AdminOverview, Course, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard, Stat } from '../../components/ui/Card.js';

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
        <PageTitleCard
          role="school"
          badge="學校行政治理"
          title={overview?.org.name ?? '機構總覽'}
          description="學校工作台"
          action={
            <Button onClick={() => navigate('/school/video')}>影音與錄影政策</Button>
          }
        />
        {error ? (
          <p role="alert" className="text-body text-accent-danger">
            {error}
          </p>
        ) : null}
        <Card>
          <div className="grid gap-4 md:grid-cols-3">
            <Stat value={courses.length} label="班級數" />
            <Stat value={sessions.length} label="近期課堂" />
            <Stat value={overview?.users.length ?? 0} label="機構人員" />
          </div>
        </Card>
        <Card>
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
        </Card>
      </div>
    </RoleShell>
  );
}
