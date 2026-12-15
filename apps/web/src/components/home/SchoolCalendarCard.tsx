import { useCallback, useEffect, useState } from 'react';
import type { PublicCalendarEvent, SchoolCalendarEvent } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { Chip } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';

const CALENDAR_CATEGORY_LABELS: Record<string, string> = {
  general: '一般',
  exam: '定期評量',
  lecture: '公開講座',
  meeting: '校務會議',
  activity: '校務活動',
  holiday: '休假',
};

function dateParts(value: string): { month: string; day: string } {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { month: '', day: '' };
  return {
    month: `${date.getMonth() + 1}月`,
    day: String(date.getDate()),
  };
}

/**
 * 學校行事曆（R1 視覺規格 §5.9）。
 * 資料：GET /api/v1/public/calendar；最多顯示 5 筆。
 */
type CalendarEventItem = Pick<
  PublicCalendarEvent,
  'id' | 'title' | 'category' | 'startAt' | 'location'
>;

function toCalendarItem(
  event: PublicCalendarEvent | SchoolCalendarEvent,
): CalendarEventItem {
  return {
    id: event.id,
    title: event.title,
    category: event.category,
    startAt: event.startAt,
    location: event.location,
  };
}

export function SchoolCalendarCard() {
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setState('loading');
    const token = getToken();
    const request = token
      ? apiClient.listCalendarEvents({}, token)
      : apiClient.listPublicCalendarEvents({}, null);
    void request
      .then((rows) => {
        setEvents(Array.isArray(rows) ? rows.map(toCalendarItem) : []);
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

  if (state === 'loading') return <Skeleton rows={3} label="載入學校行事曆" />;
  if (state === 'error') {
    return <ErrorState title="無法載入學校行事曆" message={error} onRetry={load} />;
  }
  if (events.length === 0) {
    return (
      <EmptyState
        title="近期沒有校務活動"
        description="校方公布活動時會出現在這裡。"
      />
    );
  }

  return (
    <ul className="grid gap-2" aria-live="polite">
      {events.slice(0, 5).map((event) => {
        const { month, day } = dateParts(event.startAt);
        return (
          <li
            key={event.id}
            className="flex min-h-16 min-w-0 items-center gap-3 rounded-tile px-4 py-3"
          >
            <span className="flex w-12 shrink-0 flex-col items-center">
              <span className="text-meta text-text-secondary">{month}</span>
              <span className="text-num font-bold tabular-nums text-text-primary">{day}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-title font-bold text-text-primary">
                {event.title}
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-2">
                <Chip>{CALENDAR_CATEGORY_LABELS[event.category] ?? event.category}</Chip>
                {event.location ? (
                  <span className="text-meta text-text-secondary">{event.location}</span>
                ) : null}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
