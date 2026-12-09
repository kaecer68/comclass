import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel } from '@comclass/ui';
import type { Course, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

export function TeacherDashboardPage() {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void Promise.all([apiClient.listCourses(token), apiClient.listSessions({}, token)])
      .then(([courseRows, sessionRows]) => {
        if (!active) return;
        setCourses(courseRows);
        setSessions(sessionRows);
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
          <p className="text-sm font-bold text-accent-primary">教師工作台</p>
          <h1 className="mt-1 text-3xl font-bold">今日教學總覽</h1>
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => navigate('/teacher/lessons/new')}>建立教案</Button>
            <Button variant="secondary" onClick={() => navigate('/teacher/sessions')}>查看課堂</Button>
            <Button variant="ghost" onClick={() => navigate('/teacher/courses')}>我的班級</Button>
          </div>
        </GlassPanel>
        <div className="grid gap-4 md:grid-cols-2">
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">我的班級</h2>
            <div className="mt-3 grid gap-2">
              {courses.map((course) => (
                <div key={course.id} className="rounded-xl bg-surface-panel px-3 py-2">
                  <p className="font-semibold">{course.name}</p>
                  <p className="text-sm text-text-secondary">{course.subject} · {course.enrollCode}</p>
                </div>
              ))}
            </div>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">近期課堂</h2>
            <div className="mt-3 grid gap-2">
              {sessions.slice(0, 6).map((session) => (
                <div key={session.id} className="rounded-xl bg-surface-panel px-3 py-2">
                  <p className="font-semibold">{session.lessonTitle}</p>
                  <p className="text-sm text-text-secondary">{session.status}</p>
                </div>
              ))}
            </div>
          </GlassPanel>
        </div>
      </div>
    </RoleShell>
  );
}
