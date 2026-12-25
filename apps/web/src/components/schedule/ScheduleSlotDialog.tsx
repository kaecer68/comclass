import { useEffect, useState } from 'react';
import type { CourseVisualPref, WeekScheduleItem } from '@comclass/contracts';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { PalettePicker } from '../ui/PalettePicker.js';
import { isPaletteKey } from '../../lib/palette.js';
import type { PaletteKey } from '../../lib/palette.js';
import { sessionTypeLabelOf, sessionTypeTextOf, weekdayLabel } from '../../lib/schedule-labels.js';

/**
 * 課程卡明細（M7.8 R3 視覺規格 §4.5）。
 *
 * - 個人配色與備忘：所有角色皆可設定，只有自己看得到。
 * - 治理區塊（編輯／刪除）只有教師與行政看得到。
 */
export function ScheduleSlotDialog({
  open,
  item,
  pref,
  canManage,
  onSavePref,
  onEdit,
  onDelete,
  onClose,
}: {
  open: boolean;
  item: WeekScheduleItem | null;
  pref: CourseVisualPref | null;
  canManage: boolean;
  onSavePref: (colorKey: PaletteKey, memoLabel: string | null) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [color, setColor] = useState<PaletteKey>('emerald');
  const [memo, setMemo] = useState('');

  useEffect(() => {
    if (!open) return;
    setColor(pref && isPaletteKey(pref.colorKey) ? pref.colorKey : 'emerald');
    setMemo(pref?.memoLabel ?? '');
  }, [open, pref]);

  if (!item) return null;
  const typeDef = sessionTypeLabelOf(item.sessionType);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item.courseName}
      description={`${weekdayLabel(item.weekday)}・第 ${item.periodNo} 節（${item.startTime}–${item.endTime}）`}
      footer={
        <>
          <AppButton
            variant="primary"
            onClick={() => onSavePref(color, memo.trim() ? memo.trim() : null)}
          >
            套用我的課表配色
          </AppButton>
          {canManage ? (
            <>
              <AppButton variant="secondary" onClick={onEdit}>
                編輯排課
              </AppButton>
              <AppButton variant="danger" onClick={onDelete}>
                刪除此排課
              </AppButton>
            </>
          ) : null}
          <AppButton variant="ghost" onClick={onClose}>
            關閉
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <dl className="grid gap-2 text-body text-text-secondary">
          <div className="flex flex-wrap items-center gap-2">
            <dt className="font-bold text-text-primary">上課類型</dt>
            <dd>{sessionTypeTextOf(item.sessionType, item.sessionTypeLabel)}</dd>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <dt className="font-bold text-text-primary">授課教師</dt>
            <dd>{item.teacherDisplayName}</dd>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <dt className="font-bold text-text-primary">教室</dt>
            <dd>{item.roomLabel ?? '未設定'}</dd>
          </div>
          {item.lessonTitle ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="font-bold text-text-primary">教案</dt>
              <dd>{item.lessonTitle}</dd>
            </div>
          ) : null}
        </dl>

        <section className="grid gap-2">
          <h3 className="text-title font-bold text-text-primary">
            我的課表個人配色與提醒（僅自己可見）
          </h3>
          <PalettePicker value={color} onChange={setColor} label="課表配色" />
          <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-memo">
            個人備忘
            <input
              id="schedule-memo"
              value={memo}
              maxLength={80}
              onChange={(event) => setMemo(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
          <p className="text-meta text-text-secondary">
            上限 80 字，目前 {memo.length} 字；顏色與備忘只有您自己看得到。
          </p>
        </section>

        <p className="text-meta text-text-secondary">
          上課類型：{typeDef.description}；顏色只代表您的個人偏好。
        </p>
      </div>
    </Modal>
  );
}
