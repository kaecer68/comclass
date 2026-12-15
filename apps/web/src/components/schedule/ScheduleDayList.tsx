import type { WeekScheduleItem } from '@comclass/contracts';
import { ScheduleSlotCard } from './ScheduleSlotCard.js';
import { Card } from '../ui/Card.js';
import { EmptyState } from '../ui/StateViews.js';

/**
 * 單日課表卡片（M7.8 R3 視覺規格 §4.4）：< 900px 的檢視。
 */
export function ScheduleDayList({
  items,
  weekdayLabelText,
  onSelectSlot,
}: {
  items: WeekScheduleItem[];
  weekdayLabelText: string;
  onSelectSlot?: (item: WeekScheduleItem) => void;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="當日無排定課程"
        description="切換其他星期，或請教師／行政新增排課。"
      />
    );
  }

  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li key={item.id}>
          <Card className="min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-meta text-text-secondary">
                  {weekdayLabelText}・第 {item.periodNo} 節（{item.startTime}–{item.endTime}）
                </p>
                <p className="mt-1 text-h2 font-bold text-text-primary">{item.courseName}</p>
                <p className="mt-1 text-body text-text-secondary">
                  {item.teacherDisplayName}
                  {item.roomLabel ? `・${item.roomLabel}` : ''}
                </p>
                {item.courseMemoLabel ? (
                  <p className="mt-1 text-meta text-text-secondary">備忘：{item.courseMemoLabel}</p>
                ) : null}
              </div>
              <ScheduleSlotCard item={item} onClick={onSelectSlot} compact />
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
