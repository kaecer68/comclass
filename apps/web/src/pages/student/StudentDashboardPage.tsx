import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Course, MakeupAssignment, SessionListItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { NowCard } from '../../components/NowCard.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';

const SESSION_ORDER: Record<string, number> = {
  live: 0,
  paused: 0,
  pre_class: 1,
  scheduled: 2,
  ended: 3,
};

export function StudentDashboardPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [makeup, setMakeup] = useState<MakeupAssignment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    void Promise.all([
      apiClient.listCourses(token),
      apiClient.listSessions({}, token),
      apiClient.listMyMakeup(token).catch(() => ({ assignments: [] })),
    ])
      .then(([courseRows, sessionRows, makeupRows]) => {
        if (!active) return;
        setCourses(courseRows);
        setSessions(sessionRows);
        setMakeup(makeupRows.assignments);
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

  const sortedSessions = [...sessions].sort(
    (a, b) => (SESSION_ORDER[a.status] ?? 9) - (SESSION_ORDER[b.status] ?? 9),
  );
  const focus = sortedSessions.find(
    (session) => session.status === 'live' || session.status === 'paused' || session.status === 'pre_class',
  );
  const pendingMakeup = makeup.filter((assignment) => assignment.status !== 'completed');

  return (
    <RoleShell>
      <div className="grid gap-4">
        <p className="text-sm font-semibold text-text-secondary">學生工作台</p>
        {error ? (
          <GlassPanel className="rounded-2xl p-4 text-sm text-accent-danger">{error}</GlassPanel>
        ) : null}

        <NowCard
          live={focus?.status === 'live' || focus?.status === 'paused'}
          eyebrow={
            focus?.status === 'live' || focus?.status === 'paused'
              ? '現在進行中'
              : focus
                ? '下一堂課'
                : '目前狀態'
          }
          title={focus ? focus.lessonTitle : '現在沒有進行中的課堂'}
          description={
            focus ? (
              <div className="grid gap-1">
                <span>
                  {focus.courseName ? `${focus.courseName} · ` : ''}
                  {SESSION_STATUS_LABELS[focus.status]}
                </span>
                <span>
                  {focus.status === 'pre_class'
                    ? '課堂已開放，先進教室等老師開始。'
                    : '老師已開課，現在最重要的是進入課堂。'}
                </span>
              </div>
            ) : (
              '你可以先看課後回放，或準備下一堂課。'
            )
          }
          primaryLabel={
            busyId === focus?.id
              ? '進入中…'
              : focus
                ? '立即進入課堂'
                : '查看課後回放'
          }
          onPrimary={() => {
            if (focus) {
              if (busyId !== focus.id) void enterSession(focus);
            } else {
              navigate('/student/review');
            }
          }}
          secondaryLabel={focus ? '查看課後回放' : '課前預習'}
          onSecondary={() => navigate(focus ? '/student/review' : '/student/pre-class')}
        />

        {pendingMakeup.length > 0 ? (
          <NowCard
            eyebrow="待完成"
            title={`你有 ${pendingMakeup.length} 段補課`}
            description="完成補課後，學習歷程才會標記完成。"
            primaryLabel="開始補課"
            onPrimary={() => navigate('/student/review')}
          />
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <GlassPanel className="rounded-2xl p-5">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-xl font-bold">我的班級</h2>
              <Button variant="ghost" className="min-h-12" onClick={() => navigate('/student/courses')}>
                加入班級
              </Button>
            </div>
            <div className="mt-3 grid gap-2">
              {courses.length === 0 ? (
                <p className="text-sm text-text-secondary">尚未加入班級，請用班級加入碼加入。</p>
              ) : null}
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
              {sortedSessions.slice(0, 6).map((session) => (
                <div key={session.id} className="rounded-xl bg-surface-panel px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold">{session.lessonTitle}</p>
                      <p className="text-sm text-text-secondary">
                        {session.courseName ? `${session.courseName} · ` : ''}
                        {SESSION_STATUS_LABELS[session.status]}
                      </p>
                    </div>
                    {session.status === 'live' || session.status === 'paused' || session.status === 'pre_class' ? (
                      <Button
                        variant={focus?.id === session.id ? 'primary' : 'secondary'}
                        className="min-h-12"
                        disabled={busyId === session.id}
                        onClick={() => void enterSession(session)}
                      >
                        進入課堂
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
              {sessions.length === 0 ? (
                <p className="text-sm text-text-secondary">目前沒有課堂紀錄。</p>
              ) : null}
            </div>
          </GlassPanel>
        </div>
      </div>
    </RoleShell>
  );
}
