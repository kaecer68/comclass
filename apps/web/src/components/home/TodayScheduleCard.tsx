import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TodayScheduleItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SESSION_STATUS_LABELS } from '../../lib/status-labels.js';
import { Row } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { AppButton } from '../ui/AppButton.js';

export type ScheduleStatusTone = 'live' | 'lock' | 'warn' | 'neutral';

export function sessionStatusTone(status: string | null | undefined): ScheduleStatusTone {
  if (status === 'live') return 'live';
  if (status === 'paused') return 'warn';
  if (status === 'scheduled') return 'lock';
  return 'neutral';
}

/**
 * 今日課表（R1 視覺規格 §5.9）。
 * 資料：GET /api/v1/schedules/today；骨架 3 列、空狀態、錯誤 + 重試。
 */
export function TodayScheduleCard({
  role,
  onEnterSession,
}: {
  role: 'teacher' | 'student';
  onEnterSession?: (item: TodayScheduleItem) => void;
}) {
  const navigate = useNavigate();
  const [items, setItems] = useState<TodayScheduleItem[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const token = getToken();
    if (!token) {
      setState('ready');
      setItems([]);
      return;
    }
    setState('loading');
    void apiClient
      .getTodaySchedule(token)
      .then((response) => {
        setItems(Array.isArray(response.items) ? response.items : []);
        setState('ready');
      })
      .catch((cause) => {
        setError(getErrorMessage(cause));
        setState('error');
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state === 'loading') return <Skeleton rows={3} label="載入今日課表" />;
  if (state === 'error') {
    return (
      <ErrorState title="無法載入今日課表" message={error} onRetry={load} />
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        title="今天沒有排課"
        description="今天沒有安排課程，可以先看看其他頁面。"
        action={
          role === 'teacher' ? (
            <AppButton variant="outline" onClick={() => navigate('/teacher/sessions')}>
              查看課堂管理
            </AppButton>
          ) : (
            <AppButton variant="outline" onClick={() => navigate('/student/pre-class')}>
              查看課前預習
            </AppButton>
          )
        }
      />
    );
  }

  return (
    <ul className="grid gap-2" aria-live="polite">
      {items.map((item) => (
        <li key={item.id}>
          <Row
            title={item.courseName}
            meta={
              <span className="flex flex-wrap items-center gap-2">
                <span className="tabular-nums">
                  {item.startTime}–{item.endTime}
                </span>
                <span>第 {item.periodNo} 節</span>
                {item.roomLabel ? <span>{item.roomLabel}</span> : null}
                {item.lessonTitle ? <span>{item.lessonTitle}</span> : null}
              </span>
            }
            trailing={
              <>
                {item.status ? (
                  <StatusPill tone={sessionStatusTone(item.status)}>
                    {SESSION_STATUS_LABELS[item.status as keyof typeof SESSION_STATUS_LABELS] ??
                      item.status}
                  </StatusPill>
                ) : null}
                {item.status === 'live' && item.sessionId && onEnterSession ? (
                  <AppButton
                    variant="secondary"
                    onClick={() => onEnterSession(item)}
                    aria-label={`進入課堂 ${item.courseName}`}
                  >
                    進入課堂
                  </AppButton>
                ) : null}
              </>
            }
          />
        </li>
      ))}
    </ul>
  );
}
