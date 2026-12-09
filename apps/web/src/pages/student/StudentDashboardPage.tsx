import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Course, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';

export function StudentDashboardPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  async function enterSession(session: SessionListItem) {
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
    } catch (cause) {
      toast.show({
        title: '無法進入課堂',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學生工作台</p>
          <h1 className="mt-1 text-3xl font-bold">今日學習</h1>
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => navigate('/student/courses')}>加入班級</Button>
            <Button variant="secondary" onClick={() => navigate('/student/pre-class')}>課前預習</Button>
            <Button variant="ghost" onClick={() => navigate('/student/review')}>課後回放</Button>
          </div>
        </GlassPanel>
        <div className="grid gap-4 md:grid-cols-2">
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">我的班級</h2>
            <div className="mt-3 grid gap-2">
              {courses.map((course) => (
                <div key={course.id} className="rounded-xl bg-surface-panel px-3 py-2">
                  <p className="font-semibold">{course.name}</p>
                  <p className="text-sm text-text-secondary">{course.subject} · {course.academicTerm}</p>
                </div>
              ))}
            </div>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-5">
            <h2 className="text-xl font-bold">近期課堂</h2>
            <div className="mt-3 grid gap-2">
              {sessions.slice(0, 6).map((session) => (
                <div key={session.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-panel px-3 py-2">
                  <div>
                    <p className="font-semibold">{session.lessonTitle}</p>
                    <p className="text-sm text-text-secondary">{SESSION_STATUS_LABELS[session.status]}</p>
                  </div>
                  {session.status === 'pre_class' || session.status === 'live' || session.status === 'paused' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        className="min-h-12"
                        disabled={busyId === session.id}
                        onClick={() => void enterSession(session)}
                      >
                        進入課堂
                      </Button>
                      {session.status === 'live' || session.status === 'paused' ? (
                        <Button
                          variant="secondary"
                          className="min-h-12"
                          onClick={() => navigate(`/field/${session.id}`)}
                        >
                          外景模式
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </GlassPanel>
        </div>
      </div>
    </RoleShell>
  );
}
