import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Course, SessionListItem } from '@comclass/contracts';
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

export function TeacherDashboardPage() {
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
        `comclass.lead.${session.id}`,
        JSON.stringify({
          sessionId: entered.sessionId,
          participantId: entered.participantId,
          token: entered.wsToken,
        }),
      );
      navigate(`/sessions/${session.id}/lead`);
    } catch (cause) {
      toast.show({ title: '進入課堂失敗', description: getErrorMessage(cause), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function startSession(session: SessionListItem) {
    const token = getToken();
    if (!token) return;
    setBusyId(session.id);
    try {
      await apiClient.updateSessionStatus(session.id, 'live', token);
      toast.show({ title: '課堂已開始', variant: 'success' });
      setSessions(await apiClient.listSessions({}, token));
    } catch (cause) {
      toast.show({ title: '開始課堂失敗', description: getErrorMessage(cause), variant: 'error' });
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

  return (
    <RoleShell>
      <div className="grid gap-4">
        <p className="text-sm font-semibold text-text-secondary">教師工作台</p>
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
                  {focus.courseName ?? '未綁定班級'} · {SESSION_STATUS_LABELS[focus.status]}
                </span>
                <span>
                  {focus.status === 'pre_class'
                    ? '課堂已建立，進中控台後按「開始上課」。'
                    : '學生已可進入，進中控台掌握目前內容與發言權。'}
                </span>
              </div>
            ) : (
              '你可以查看課堂列表，或先建立下一堂課的教案。'
            )
          }
          primaryLabel={
            busyId === focus?.id
              ? '處理中…'
              : focus
                ? '進入中控台'
                : '查看課堂'
          }
          onPrimary={() => {
            if (focus) {
              if (busyId !== focus.id) void enterSession(focus);
            } else {
              navigate('/teacher/sessions');
            }
          }}
          secondaryLabel={focus ? '查看所有課堂' : '建立教案'}
          onSecondary={() =>
            navigate(focus ? '/teacher/sessions' : '/teacher/lessons/new')
          }
        />

        {focus?.status === 'pre_class' ? (
          <GlassPanel className="rounded-2xl p-4">
            <p className="text-sm font-semibold">這堂課還沒開始</p>
            <p className="mt-1 text-sm text-text-secondary">
              進中控台後按「開始上課」，學生端才會看到可進入的課堂。
            </p>
            <Button
              className="mt-3 min-h-12"
              disabled={busyId === focus.id}
              onClick={() => void startSession(focus)}
            >
              直接開始上課
            </Button>
          </GlassPanel>
        ) : null}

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
              {sortedSessions.slice(0, 6).map((session) => (
                <div key={session.id} className="rounded-xl bg-surface-panel px-3 py-2">
                  <p className="font-semibold">{session.lessonTitle}</p>
                  <p className="text-sm text-text-secondary">
                    {session.courseName ?? '未綁定班級'} · {SESSION_STATUS_LABELS[session.status]}
                  </p>
                </div>
              ))}
            </div>
          </GlassPanel>
        </div>
      </div>
    </RoleShell>
  );
}
