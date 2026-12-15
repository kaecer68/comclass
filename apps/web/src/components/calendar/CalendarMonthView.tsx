import type { SchoolCalendarEvent } from '@comclass/contracts';
import { calendarCategoryDot, formatCalendarDate } from '../../lib/calendar-labels.js';
import { cx } from '../ui/cx.js';

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function sameDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/**
 * 月檢視（M7.8 R3 視覺規格 §5.2）。
 *
 * - 7 欄（週一至週日）；今日加框線與 aria-current="date"。
 * - 事件以「色點 ＋ 標題」呈現，顏色不單獨傳意。
 */
export function CalendarMonthView({
  events,
  month,
  onSelectDate,
  onSelectEvent,
}: {
  events: SchoolCalendarEvent[];
  month: Date;
  onSelectDate?: (date: Date) => void;
  onSelectEvent?: (event: SchoolCalendarEvent) => void;
}) {
  const first = startOfMonth(month);
  const offset = (first.getDay() + 6) % 7;
  const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const today = new Date();
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
    return date;
  });

  return (
    <div className="grid min-w-0 grid-cols-7 gap-1">
      {['一', '二', '三', '四', '五', '六', '日'].map((label) => (
        <div
          key={label}
          className="rounded-code-cell bg-surface-panel py-1 text-center text-meta font-bold text-text-secondary"
        >
          {label}
        </div>
      ))}
      {cells.map((date) => {
        const inMonth = date.getMonth() === month.getMonth();
        const dayEvents = events.filter((event) => {
          const start = new Date(event.startAt);
          return sameDay(start, date);
        });
        const isToday = sameDay(date, today);
        return (
          <div
            key={date.toISOString()}
            className={cx(
              'min-h-[64px] min-w-0 w-full overflow-hidden rounded-code-cell border p-1',
              inMonth ? 'bg-surface-canvas' : 'bg-surface-panel',
              isToday ? 'border-2 border-accent-primary' : 'border-border-subtle',
            )}
          >
            <button
              type="button"
              onClick={() => onSelectDate?.(date)}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${formatCalendarDate(date)}，${dayEvents.length} 項活動`}
              className="w-full min-w-0 overflow-hidden rounded-control text-left focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              <span
                className={cx(
                  'block text-body font-bold tabular-nums',
                  inMonth ? 'text-text-primary' : 'text-text-secondary',
                )}
              >
                {date.getDate()}
              </span>
            </button>
            <ul className="mt-1 grid min-w-0 w-full gap-0.5 overflow-hidden">
              {dayEvents.slice(0, 2).map((event) => (
                <li key={event.id} className="min-w-0 w-full overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onSelectEvent?.(event)}
                    className="flex min-w-0 w-full overflow-hidden rounded-control text-left focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    <span
                      className={cx('h-2 w-2 shrink-0 rounded-full', calendarCategoryDot(event.category))}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-meta text-text-primary" title={event.title}>
                      {event.title}
                    </span>
                  </button>
                </li>
              ))}
              {dayEvents.length > 2 ? (
                <li className="text-meta text-text-secondary">+{dayEvents.length - 2} 筆</li>
              ) : null}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
