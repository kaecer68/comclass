import type { SchoolCalendarEvent } from '@comclass/contracts';
import { calendarCategoryDot, calendarCategoryLabel } from '../../lib/calendar-labels.js';
import { cx } from '../ui/cx.js';

function sameDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/**
 * 週檢視（M7.8 R3 視覺規格 §5.2）：7 欄全日事件堆疊。
 */
export function CalendarWeekView({
  events,
  weekStart,
  onSelectEvent,
}: {
  events: SchoolCalendarEvent[];
  weekStart: Date;
  onSelectEvent?: (event: SchoolCalendarEvent) => void;
}) {
  const days = Array.from({ length: 7 }, (_, index) =>
    new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + index),
  );

  return (
    <div className="grid min-w-0 grid-cols-7 gap-1">
      {days.map((date) => {
        const dayEvents = events.filter((event) => sameDay(new Date(event.startAt), date));
        return (
          <div key={date.toISOString()} className="min-w-0 rounded-code-cell bg-surface-canvas p-1">
            <p className="text-center text-meta font-bold text-text-secondary">
              {date.getMonth() + 1}/{date.getDate()}
            </p>
            <ul className="mt-1 grid gap-1">
              {dayEvents.map((event) => (
                <li key={event.id}>
                  <button
                    type="button"
                    onClick={() => onSelectEvent?.(event)}
                    className="flex min-w-0 items-center gap-1 rounded-tile bg-surface-panel px-2 py-1 text-left focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    <span
                      className={cx('h-2 w-2 shrink-0 rounded-full', calendarCategoryDot(event.category))}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-meta text-text-primary" title={event.title}>
                      {event.title}
                    </span>
                    <span className="shrink-0 text-meta text-text-secondary">
                      {calendarCategoryLabel(event.category)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
