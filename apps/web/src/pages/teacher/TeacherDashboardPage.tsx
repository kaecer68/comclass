import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useToast } from '@comclass/ui';
import type { SessionListItem, TodayScheduleItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { SystemCapabilityGate } from '../../components/ui/SystemCapabilitiesGate.js';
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

export function TeacherDashboardPage() {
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

  /**
   * 今日課表直接進入正在進行的課堂。
   *
   * 走既有進班流程：呼叫 /sessions/:id/enter 取得 wsToken，
   * 存進 sessionStorage 後導向授課畫面（/sessions/:id/lead）。
   */
  async function enterTodaySession(item: TodayScheduleItem) {
    const token = getToken();
    if (!token || !item.sessionId) return;
    setBusyId(item.sessionId);
    try {
      const entered = await apiClient.enterSession(item.sessionId, token);
      sessionStorage.setItem(
        `comclass.lead.${item.sessionId}`,
        JSON.stringify({
          sessionId: entered.sessionId,
          participantId: entered.participantId,
          token: entered.wsToken,
        }),
      );
      navigate(`/sessions/${item.sessionId}/lead`);
    } catch (cause) {
      toast.show({ title: '進入教室失敗', description: getErrorMessage(cause), variant: 'error' });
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
      <div className="grid gap-6">
        <p className="text-body text-text-secondary">教師工作台</p>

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
                  <span>{focus.courseName ?? '未綁定班級'}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{SESSION_STATUS_LABELS[focus.status]}</span>
                </span>
              </span>
            </div>
            <AppButton
              variant="secondary"
              loading={busyId === focus.id}
              onClick={() => void enterSession(focus)}
            >
              進入教室
            </AppButton>
          </Card>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2">
          <HeroCard
            role="teacher"
            title="立即開課"
            description="一般教室・線上教室・教課計畫"
            badge="教師推薦"
            glow
            illustration={<RoleIllustration name="teacher-podium" />}
            ariaLabel="立即開課（教師主要入口）"
            onClick={() => setStartOpen(true)}
          />
          <HeroCard
            role="student"
            title="進入課堂"
            description="已修課直接進班，受限公開課按需申請旁聽"
            badge="選課旁聽"
            badgeNeutral
            illustration={<RoleIllustration name="student-hand" />}
            ariaLabel="進入課堂（已修課直接進班）"
            onClick={() => navigate('/teacher/sessions')}
          />
        </section>

        <section aria-label="次要入口" className="grid gap-3 sm:grid-cols-3">
          <Tile
            title="學習交流社群"
            description="學習版 LINE・討論、傳檔、公告與一鍵開課"
            icon={
              <span className="flex h-14 w-14 items-center justify-center rounded-tile bg-role-teacher-soft">
                <AppIcon icon={MessagesSquare} className="h-8 w-8 text-role-teacher" />
              </span>
            }
            to="/teacher/community"
          />
          <Tile
            title="內容生態與備課市集"
            description="教案、分享與市集"
            icon={
              <span className="flex h-14 w-14 items-center justify-center rounded-tile bg-role-teacher-soft">
                <AppIcon icon={Library} className="h-8 w-8 text-role-teacher" />
              </span>
            }
            to="/teacher/lessons"
          />
          <Tile
            title="班級管理"
            description="班級、課堂與學生"
            icon={
              <span className="flex h-14 w-14 items-center justify-center rounded-tile bg-role-teacher-soft">
                <AppIcon icon={Users} className="h-8 w-8 text-role-teacher" />
              </span>
            }
            to="/teacher/courses"
          />
        </section>

        <CommunityPulseCard role="teacher" />

        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-title font-bold text-text-primary">班聯網 Learn Hub</p>
            <p className="mt-1 text-body text-text-secondary">
              探索全台免費教案，或把現有影片與簡報變成互動課；校內教案管理仍可在「內容生態與備課市集」使用。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SystemCapabilityGate flag="learnHub">
              <Link
                to="/hub"
                className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-5 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
              >
                前往班聯網 Learn Hub 探索或分享教案
              </Link>
            </SystemCapabilityGate>
            <Link
              to="/teacher/co-prep"
              className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-panel px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              進入課後遠距共備室
            </Link>
          </div>
        </Card>

        <section className="grid gap-4 lg:grid-cols-[65fr_35fr]">
          <ScheduleWall role="teacher" onEnterSession={(item) => void enterTodaySession(item)} />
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
        role="teacher"
      />
    </RoleShell>
  );
}
