import type { WeekScheduleItem } from '@comclass/contracts';
import { ScheduleSlotCard } from './ScheduleSlotCard.js';
import { weekdayLabel } from '../../lib/schedule-labels.js';

/**
 * 每週課表網格（M7.8 R3 視覺規格 §4.3）：>= 900px 的表格檢視。
 *
 * - table-layout: fixed + w-full，零水平溢位。
 * - 星期欄由資料決定；節次時間取自資料，不寫死。
 */
export function ScheduleGrid({
  items,
  weekdays,
  periods,
  onSelectSlot,
}: {
  items: WeekScheduleItem[];
  weekdays: number[];
  periods: number[];
  onSelectSlot?: (item: WeekScheduleItem) => void;
}) {
  return (
    <div className="min-w-0">
      <table aria-label="每週課表網格" className="w-full table-fixed border-separate border-spacing-1.5">
        <thead>
          <tr>
            <th
              scope="col"
              className="w-[88px] rounded-code-cell bg-surface-panel p-2 text-center text-body font-bold text-text-secondary"
            >
              節次
            </th>
            {weekdays.map((weekday) => (
              <th
                key={weekday}
                scope="col"
                className="rounded-code-cell bg-surface-panel p-2 text-center text-body font-bold text-text-secondary"
              >
                {weekdayLabel(weekday)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => {
            const periodItems = items.filter((item) => item.periodNo === period);
            const sample = periodItems[0];
            return (
              <tr key={period}>
                <th scope="row" className="rounded-code-cell bg-surface-panel p-2 text-center align-top">
                  <span className="block text-body font-bold text-text-primary">第 {period} 節</span>
                  <span className="block text-meta text-text-secondary tabular-nums">
                    {sample ? `${sample.startTime}–${sample.endTime}` : '時間未設定'}
                  </span>
                </th>
                {weekdays.map((weekday) => {
                  const cellItems = periodItems.filter((item) => item.weekday === weekday);
                  return (
                    <td
                      key={`${weekday}-${period}`}
                      className="min-w-0 rounded-control border border-border-subtle bg-surface-canvas p-1 align-top"
                    >
                      <div className="grid gap-1.5">
                        {cellItems.map((item) => (
                          <ScheduleSlotCard key={item.id} item={item} onClick={onSelectSlot} />
                        ))}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
