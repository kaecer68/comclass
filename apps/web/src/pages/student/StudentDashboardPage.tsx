import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@comclass/ui';
import type { SessionListItem, TodayScheduleItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { RoleIllustration } from '../../components/illustrations/RoleIllustration.js';
import { Card, HeroCard, SectionHeader, Tile } from '../../components/ui/Card.js';
import { Chip } from '../../components/ui/Chip.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { ScheduleWall } from '../../components/home/ScheduleWall.js';
import { SchoolCalendarCard } from '../../components/home/SchoolCalendarCard.js';
import { StartClassDialog } from '../../components/home/StartClassDialog.js';
import { CommunityPulseCard } from '../../components/home/CommunityPulseCard.js';
import { AppIcon } from '../../components/AppIcon.js';
import { Library, MessagesSquare, Users } from 'lucide-react';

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
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [startOpen, setStartOpen] = useState(false);

  const loadSessions = useCallback(() => {
    const token = getToken();
    if (!token) return;
    void apiClient
      .listSessions({}, token)
      .then((rows) => {
        setSessions(rows);
        setError(null);
      })
      .catch((cause) => setError(getErrorMessage(cause)));
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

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

  /**
   * 今日課表直接進入正在進行的課堂。
   *
   * 走既有進班流程：呼叫 /sessions/:id/enter 取得 wsToken，
   * 存進 sessionStorage 後導向學生課堂（/sessions/:id/student）。
   */
  async function enterTodaySession(item: TodayScheduleItem) {
    const token = getToken();
    if (!token || !item.sessionId) return;
    setBusyId(item.sessionId);
    try {
      const entered = await apiClient.enterSession(item.sessionId, token);
      sessionStorage.setItem(
        `comclass.student.${item.sessionId}`,
        JSON.stringify({ sessionId: entered.sessionId, token: entered.wsToken }),
      );
      navigate(`/sessions/${item.sessionId}/student`);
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

  function handleEnterClass() {
    if (focus) {
      if (busyId !== focus.id) void enterSession(focus);
      return;
    }
    navigate('/student/courses');
  }

  return (
    <RoleShell>
      <div className="grid gap-6">
        <p className="text-body text-text-secondary">學生工作台</p>

        {error ? (
          <p role="alert" className="text-body text-accent-danger">
            {error}
          </p>
        ) : null}

        {focus ? (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Chip>現在進行中</Chip>
              <span className="min-w-0">
                <span className="block truncate text-title font-bold text-text-primary">
                  {focus.lessonTitle}
                </span>
                <span className="block text-meta text-text-secondary">
                  {focus.courseName ? <span>{focus.courseName}</span> : null}
                  {focus.courseName ? <span aria-hidden="true"> · </span> : null}
                  <span>{SESSION_STATUS_LABELS[focus.status]}</span>
                </span>
              </span>
            </div>
            <AppButton
              variant="secondary"
              loading={busyId === focus.id}
              onClick={() => void enterSession(focus)}
            >
              進入課堂
            </AppButton>
          </Card>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2">
          <HeroCard
            role="teacher"
            title="立即開課"
            description="小組投影展示・同學線上討論"
            badge="翻轉小老師"
            badgeNeutral
            illustration={<RoleIllustration name="teacher-podium" />}
            ariaLabel="立即開課（翻轉小老師）"
            onClick={() => setStartOpen(true)}
          />
          <HeroCard
            role="student"
            title="進入課堂"
            description="已修課直接進班，受限公開課按需申請旁聽"
            badge="今日課程"
            glow
            illustration={<RoleIllustration name="student-hand" />}
            ariaLabel="進入課堂（已修課直接進班）"
            onClick={handleEnterClass}
          />
        </section>

        <section aria-label="次要入口" className="grid gap-3 sm:grid-cols-3">
          <Tile
            title="學習交流社群"
            description="學習版 LINE・課後提問、檔案與公告"
            icon={
              <span className="flex h-14 w-14 items-center justify-center rounded-tile bg-role-student-soft">
                <AppIcon icon={MessagesSquare} className="h-8 w-8 text-role-student" />
              </span>
            }
            to="/student/community"
          />
          <Tile
            title="公開學習資源探索"
            description="瀏覽公開學習包"
            icon={
              <span className="flex h-14 w-14 items-center justify-center rounded-tile bg-role-student-soft">
                <AppIcon icon={Library} className="h-8 w-8 text-role-student" />
              </span>
            }
            to="/student/content"
          />
          <Tile
            title="我的學習"
            description="補課、預習與學習檔案"
            icon={
              <span className="flex h-14 w-14 items-center justify-center rounded-tile bg-role-student-soft">
                <AppIcon icon={Users} className="h-8 w-8 text-role-student" />
              </span>
            }
            to="/student/review"
          />
        </section>

        <CommunityPulseCard role="student" />

        <section className="grid gap-4 lg:grid-cols-[65fr_35fr]">
          <ScheduleWall role="student" onEnterSession={(item) => void enterTodaySession(item)} />
          <Card className="min-w-0">
            <SectionHeader title="學校行事曆" />
            <div className="mt-3">
              <SchoolCalendarCard />
            </div>
          </Card>
        </section>
      </div>

      <StartClassDialog
        open={startOpen}
        onClose={() => setStartOpen(false)}
        role="student"
      />
    </RoleShell>
  );
}
