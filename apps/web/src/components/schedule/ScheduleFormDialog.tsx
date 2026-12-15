import { useEffect, useMemo, useState } from 'react';
import type { Course, WeekScheduleItem } from '@comclass/contracts';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { PERIOD_DEFAULT_TIMES, SESSION_TYPE_LABELS, MAX_PERIOD_NO } from '../../lib/schedule-labels.js';
import type { SessionType } from '@comclass/contracts';

export interface ScheduleFormValue {
  courseId: string;
  weekday: number;
  periodNo: number;
  startTime: string;
  endTime: string;
  roomLabel: string;
  sessionType: SessionType;
  sessionTypeLabel: string;
  allowConflict: boolean;
}

/**
 * 新增／編輯排課（M7.8 R3 視覺規格 §4.6）。
 *
 * - 硬性撞堂（同課程同時段）直接阻擋送出。
 * - 軟性撞堂（同教師／同專科教室同時段）改以勾選放行。
 */
export function ScheduleFormDialog({
  open,
  mode,
  courses,
  items,
  initial,
  initialCourseId,
  onSubmit,
  onClose,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  courses: Course[];
  items: WeekScheduleItem[];
  initial: ScheduleFormValue | null;
  initialCourseId?: string | null;
  onSubmit: (value: ScheduleFormValue) => void;
  onClose: () => void;
}) {
  const [courseId, setCourseId] = useState(initialCourseId ?? '');
  const [weekday, setWeekday] = useState(initial?.weekday ?? 1);
  const [periodNo, setPeriodNo] = useState(initial?.periodNo ?? 1);
  const [startTime, setStartTime] = useState(initial?.startTime ?? PERIOD_DEFAULT_TIMES[1]!.startTime);
  const [endTime, setEndTime] = useState(initial?.endTime ?? PERIOD_DEFAULT_TIMES[1]!.endTime);
  const [roomLabel, setRoomLabel] = useState(initial?.roomLabel ?? '');
  const [sessionType, setSessionType] = useState<SessionType>(initial?.sessionType ?? 'general');
  const [sessionTypeLabel, setSessionTypeLabel] = useState(initial?.sessionTypeLabel ?? '');
  const [allowConflict, setAllowConflict] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCourseId(initial?.courseId ?? initialCourseId ?? '');
    setWeekday(initial?.weekday ?? 1);
    setPeriodNo(initial?.periodNo ?? 1);
    setStartTime(initial?.startTime ?? PERIOD_DEFAULT_TIMES[1]!.startTime);
    setEndTime(initial?.endTime ?? PERIOD_DEFAULT_TIMES[1]!.endTime);
    setRoomLabel(initial?.roomLabel ?? '');
    setSessionType(initial?.sessionType ?? 'general');
    setSessionTypeLabel(initial?.sessionTypeLabel ?? '');
    setAllowConflict(false);
  }, [open, initial, initialCourseId]);

  const course = courses.find((item) => item.id === courseId);
  // 教師姓名取自既有課表資料（課程清單本身沒有教師欄位）
  const teacherDisplayName =
    items.find((item) => item.courseId === courseId)?.teacherDisplayName ?? '';

  const conflict = useMemo(() => {
    const sameSlot = items.filter(
      (item) => item.weekday === weekday && item.periodNo === periodNo,
    );
    const hard = sameSlot.find((item) => item.courseId === courseId);
    const softTeacher = courseId && teacherDisplayName
      ? sameSlot.find(
          (item) =>
            item.courseId !== courseId &&
            item.teacherDisplayName === teacherDisplayName,
        )
      : undefined;
    const softRoom = roomLabel.trim()
      ? sameSlot.find(
          (item) =>
            item.courseId !== courseId &&
            Boolean(item.roomLabel) &&
            item.roomLabel === roomLabel.trim(),
        )
      : undefined;
    return { hard, softTeacher, softRoom };
  }, [courseId, items, periodNo, roomLabel, teacherDisplayName, weekday]);

  const hardBlocked = Boolean(conflict.hard);
  const softWarning = !hardBlocked && (Boolean(conflict.softTeacher) || Boolean(conflict.softRoom));

  function onPeriodChange(value: number) {
    setPeriodNo(value);
    const preset = PERIOD_DEFAULT_TIMES[value];
    if (!preset) return;
    setStartTime(preset.startTime);
    setEndTime(preset.endTime);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? '新增排課' : '編輯排課'}
      description="第 1–12 節會自動帶入預設時間，第 13–16 節請手填時間。"
      footer={
        <>
          <AppButton
            variant="primary"
            disabled={hardBlocked || !courseId || endTime <= startTime}
            onClick={() =>
              onSubmit({
                courseId,
                weekday,
                periodNo,
                startTime,
                endTime,
                roomLabel: roomLabel.trim(),
                sessionType,
                sessionTypeLabel: sessionType === 'other' ? sessionTypeLabel.trim() : '',
                allowConflict: softWarning ? allowConflict : false,
              })
            }
          >
            {mode === 'create' ? '新增排課' : '儲存修改'}
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-course">
          班級
          <select
            id="schedule-course"
            value={courseId}
            onChange={(event) => setCourseId(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          >
            <option value="">請選擇班級</option>
            {courses.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-session-type">
          上課類型
          <select
            id="schedule-session-type"
            value={sessionType}
            onChange={(event) => setSessionType(event.target.value as SessionType)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          >
            {SESSION_TYPE_LABELS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>

        {sessionType === 'other' ? (
          <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-session-type-label">
            自訂類型名稱
            <input
              id="schedule-session-type-label"
              value={sessionTypeLabel}
              maxLength={40}
              onChange={(event) => setSessionTypeLabel(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-weekday">
            星期
            <select
              id="schedule-weekday"
              value={weekday}
              onChange={(event) => setWeekday(Number(event.target.value))}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            >
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <option key={day} value={day}>
                  週{['一', '二', '三', '四', '五', '六', '日'][day - 1]}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-period">
            節次
            <select
              id="schedule-period"
              value={periodNo}
              onChange={(event) => onPeriodChange(Number(event.target.value))}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            >
              {Array.from({ length: MAX_PERIOD_NO }, (_, index) => index + 1).map((period) => (
                <option key={period} value={period}>
                  第 {period} 節
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-start-time">
            開始時間
            <input
              id="schedule-start-time"
              type="time"
              value={startTime}
              onChange={(event) => setStartTime(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
          <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-end-time">
            結束時間
            <input
              id="schedule-end-time"
              type="time"
              value={endTime}
              onChange={(event) => setEndTime(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
        </div>

        <label className="grid gap-1 text-body font-semibold" htmlFor="schedule-room">
          上課教室
          <input
            id="schedule-room"
            value={roomLabel}
            maxLength={60}
            onChange={(event) => setRoomLabel(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>

        {hardBlocked ? (
          <p role="alert" className="rounded-tile bg-accent-warn-soft p-3 text-body font-semibold text-accent-warn">
            {course?.name ?? '此班級'} 在同時段已有排課
          </p>
        ) : null}

        {softWarning ? (
          <div className="grid gap-2 rounded-tile bg-accent-lock-bg p-3">
            <p className="text-body font-semibold text-accent-lock-strong">
              {conflict.softTeacher
                ? `${conflict.softTeacher.teacherDisplayName} 同時段已排 ${conflict.softTeacher.courseName}`
                : `專科教室 ${roomLabel.trim()} 已被 ${conflict.softRoom?.courseName ?? '其他班級'} 使用`}
            </p>
            <label className="flex min-h-12 cursor-pointer items-center gap-2 text-body font-semibold text-accent-lock-strong">
              <input
                type="checkbox"
                checked={allowConflict}
                onChange={(event) => setAllowConflict(event.target.checked)}
              />
              確認為協同教學或合班大場地課程，仍要排入
            </label>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
