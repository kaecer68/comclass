import { useCallback, useEffect, useState } from 'react';
import type { SchoolCalendarEvent } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { Chip } from '../../components/ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';

interface CalendarEntry {
  key: string;
  title: string;
  meta: string;
  chip?: string;
}

function dateKeyOf(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dateLabel(key: string): string {
  const [year, month, day] = key.split('-');
  if (!year || !month || !day) return key;
  return `${year}/${month}/${day}`;
}

/**
 * 未來行事曆（R1 視覺規格 §5.6）。
 * 合併「未來課表」與「校務活動」，依日期分組。
 */
export function StudentCalendarPage() {
  const [groups, setGroups] = useState<Array<{ key: string; entries: CalendarEntry[] }>>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const token = getToken();
    if (!token) {
      setState('ready');
      setGroups([]);
      return;
    }
    setState('loading');
    void Promise.all([
      apiClient.listUpcomingSchedules(30, token),
      apiClient.listCalendarEvents({}, token).catch(() => [] as SchoolCalendarEvent[]),
    ])
      .then(([upcoming, events]) => {
        const byDate = new Map<string, CalendarEntry[]>();
        const push = (key: string, entry: CalendarEntry) => {
          const list = byDate.get(key) ?? [];
          list.push(entry);
          byDate.set(key, list);
        };
        for (const item of upcoming.items) {
          push(item.date, {
            key: `schedule-${item.id}`,
            title: item.lessonTitle ?? item.courseName,
            meta: `${item.startTime}–${item.endTime} · ${item.courseName}${
              item.roomLabel ? ` · ${item.roomLabel}` : ''
            }`,
          });
        }
        for (const event of events) {
          const key = dateKeyOf(event.startAt);
          push(key, {
            key: `event-${event.id}`,
            title: event.title,
            meta: event.location ?? '校務活動',
            chip: event.category,
          });
        }
        const sorted = [...byDate.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([key, entries]) => ({ key, entries }));
        setGroups(sorted);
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

  return (
    <RoleShell>
      <div className="grid gap-6">
        <PageTitleCard
          role="student"
          badge="學生專屬空間"
          title="未來行事曆"
          description="接下來的課程與校務活動。"
        />

        {state === 'loading' ? <Skeleton rows={3} label="載入未來行事曆" /> : null}
        {state === 'error' ? (
          <ErrorState title="無法載入未來行事曆" message={error} onRetry={load} />
        ) : null}
        {state === 'ready' && groups.length === 0 ? (
          <EmptyState
            title="目前沒有未來的課或活動"
            description="排課或校方公告活動之後，這裡就會顯示。"
          />
        ) : null}

        {state === 'ready' && groups.length > 0 ? (
          <div className="grid gap-4">
            {groups.map((group) => (
              <Card key={group.key}>
                <h2 className="text-title font-bold text-text-primary">{dateLabel(group.key)}</h2>
                <ul className="mt-3 grid gap-2">
                  {group.entries.map((entry) => (
                    <li
                      key={entry.key}
                      className="flex min-h-16 min-w-0 flex-wrap items-center justify-between gap-3 rounded-tile px-4 py-3"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-title font-bold text-text-primary">
                          {entry.title}
                        </span>
                        <span className="block text-meta text-text-secondary">{entry.meta}</span>
                      </span>
                      {entry.chip ? <Chip>{entry.chip}</Chip> : null}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        ) : null}
      </div>
    </RoleShell>
  );
}
