import type { ReactNode } from 'react';
import { cx } from '../ui/cx.js';

export interface ClassroomStageSlotItem {
  id: string;
  content: ReactNode;
}

/**
 * 課堂主舞台槽位：切換槽位時只切換 hidden，不卸載內容，
 * 讓白板、表單或影音狀態在切換後仍然保留。
 */
export function ClassroomStageSlot({
  activeId,
  slots,
  className,
}: {
  activeId: string;
  slots: ClassroomStageSlotItem[];
  className?: string;
}) {
  return (
    <div className={cx('min-w-0', className)}>
      {slots.map((slot) => (
        <div key={slot.id} hidden={slot.id !== activeId} data-stage-slot={slot.id} className="min-w-0">
          {slot.content}
        </div>
      ))}
    </div>
  );
}
