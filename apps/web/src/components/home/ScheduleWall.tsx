import { useCallback, useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { SessionListItem, TodayScheduleItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { roleTheme } from '../../lib/role-theme.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { Card, Row, SectionHeader } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { cx } from '../ui/cx.js';
import { TodayScheduleCard, sessionStatusTone } from './TodayScheduleCard.js';

type WallTabId = 'today' | 'ai' | 'rooms';

interface WallTab {
  id: WallTabId;
  label: string;
}

/**
 * 課表牆（R1 視覺規格 §5.2）：今日課表｜AI 自適應推薦公開課｜常用教室。
 * ai_tutor 關閉時整個 AI 分頁不渲染（ModuleGate）。
 */
export function ScheduleWall({
  role,
  onEnterSession,
}: {
  role: 'teacher' | 'student';
  onEnterSession?: (item: TodayScheduleItem) => void;
}) {
  const flags = useModuleFlags();
  // 分頁選中態跟角色走：學生頁用天空藍、教師頁用翡翠綠，不寫死單一角色色。
  const theme = roleTheme(role);
  const tabs: WallTab[] = [
    { id: 'today', label: '今日課表' },
    ...(flags.aiTutor ? [{ id: 'ai' as const, label: 'AI 自適應推薦公開課' }] : []),
    { id: 'rooms', label: '常用教室' },
  ];
  const [active, setActive] = useState<WallTabId>('today');
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [roomsState, setRoomsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [roomsError, setRoomsError] = useState('');

  const loadRooms = useCallback(() => {
    const token = getToken();
    if (!token) {
      setRoomsState('ready');
      setSessions([]);
      return;
    }
    setRoomsState('loading');
    void apiClient
      .listSessions({}, token)
      .then((rows) => {
        setSessions(Array.isArray(rows) ? rows : []);
        setRoomsState('ready');
      })
      .catch((cause) => {
        setRoomsError(getErrorMessage(cause));
        setRoomsState('error');
      });
  }, []);

  useEffect(() => {
    if (active !== 'rooms') return;
    loadRooms();
  }, [active, loadRooms]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : (index - 1 + tabs.length) % tabs.length;
    const target = tabs[next];
    if (!target) return;
    setActive(target.id);
    document.getElementById(`wall-tab-${target.id}`)?.focus();
  }

  const recentRooms = [...sessions]
    .filter((session) => session.startedAt)
    .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))
    .slice(0, 4);

  return (
    <Card className="min-w-0">
      <SectionHeader title="課表牆" />
      <div role="tablist" aria-label="課表牆" className="mt-3 flex flex-wrap gap-2">
        {tabs.map((tab, index) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              id={`wall-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`wall-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cx(
                'inline-flex min-h-12 items-center rounded-full border-2 px-4 text-body font-bold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                selected
                  ? cx(theme.frame, theme.soft, theme.strong)
                  : 'border-border-subtle bg-surface-elevated text-text-secondary',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`wall-panel-${active}`}
        aria-labelledby={`wall-tab-${active}`}
        aria-live="polite"
        className="mt-4"
      >
        {active === 'today' ? (
          <TodayScheduleCard role={role} onEnterSession={onEnterSession} />
        ) : null}

        {active === 'ai' ? (
          <EmptyState
            title="目前沒有推薦課程"
            description="AI 推薦會依你的學習歷程整理適合的公開課，現在還沒有可推薦的課程。"
          />
        ) : null}

        {active === 'rooms' ? (
          <>
            {roomsState === 'loading' ? <Skeleton rows={3} label="載入常用教室" /> : null}
            {roomsState === 'error' ? (
              <ErrorState title="無法載入常用教室" message={roomsError} onRetry={loadRooms} />
            ) : null}
            {roomsState === 'ready' && recentRooms.length === 0 ? (
              <EmptyState
                title="還沒有上過課"
                description="開始第一堂課之後，常用的教室會出現在這裡。"
              />
            ) : null}
            {roomsState === 'ready' && recentRooms.length > 0 ? (
              <ul className="grid gap-2">
                {recentRooms.map((session) => (
                  <li key={session.id}>
                    <Row
                      title={session.lessonTitle}
                      meta={session.courseName ?? '未綁定班級'}
                      trailing={
                        <StatusPill tone={sessionStatusTone(session.status)}>
                          {SESSION_STATUS_LABELS[session.status]}
                        </StatusPill>
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
    </Card>
  );
}
