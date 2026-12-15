import type { SchoolCalendarEvent } from '@comclass/contracts';
import { Card } from '../ui/Card.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { calendarCategoryLabel, formatCalendarRange, CALENDAR_VISIBILITY_LABELS } from '../../lib/calendar-labels.js';

/**
 * 行事曆清單檢視（M7.8 R3 視覺規格 §5.2）。
 */
export function CalendarEventList({
  events,
  canManage,
  onEdit,
  onDelete,
}: {
  events: SchoolCalendarEvent[];
  canManage: boolean;
  onEdit?: (event: SchoolCalendarEvent) => void;
  onDelete?: (event: SchoolCalendarEvent) => void;
}) {
  return (
    <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(310px,1fr))]">
      {events.map((event) => (
        <li key={event.id}>
          <Card className="flex h-full min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Chip>{calendarCategoryLabel(event.category)}</Chip>
              <StatusPill tone={event.visibility === 'public' ? 'live' : 'lock'}>
                {CALENDAR_VISIBILITY_LABELS[event.visibility]}
              </StatusPill>
            </div>
            <p className="text-h2 font-bold text-text-primary">{event.title}</p>
            <p className="text-body text-text-secondary tabular-nums">
              {formatCalendarRange(event.startAt, event.endAt)}
            </p>
            {event.location ? (
              <p className="text-body text-text-secondary">地點：{event.location}</p>
            ) : null}
            {canManage ? (
              <div className="mt-auto flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onEdit?.(event)}
                  className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-panel px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  編輯
                </button>
                <button
                  type="button"
                  onClick={() => onDelete?.(event)}
                  className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-warn px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  刪除
                </button>
              </div>
            ) : null}
          </Card>
        </li>
      ))}
    </ul>
  );
}
