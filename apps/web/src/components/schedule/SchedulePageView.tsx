import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Course, CourseVisualPref, WeekScheduleItem } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { useToast } from '@comclass/ui';
import { PageTitleCard } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { ScheduleGrid } from './ScheduleGrid.js';
import { ScheduleDayList } from './ScheduleDayList.js';
import { ScheduleSlotDialog } from './ScheduleSlotDialog.js';
import { ScheduleFormDialog } from './ScheduleFormDialog.js';
import type { ScheduleFormValue } from './ScheduleFormDialog.js';
import {
  DEFAULT_VISIBLE_PERIODS,
  MAX_PERIOD_NO,
  SESSION_TYPE_LABELS,
  WEEKDAY_LABELS,
} from '../../lib/schedule-labels.js';
import type { PaletteKey } from '../../lib/palette.js';
import { AppIcon } from '../AppIcon.js';

export type ScheduleViewerRole = 'school' | 'teacher' | 'student';

/** 900px 斷點（Tailwind 沒有此預設斷點） */
function useWideViewport(): boolean {
  const [wide, setWide] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 900px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(min-width: 900px)');
    const listener = (event: MediaQueryListEvent) => setWide(event.matches);
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);
  return wide;
}

/**
 * 週課表頁面（M7.8 R3 視覺規格 §4）。
 *
 * - 行政：全校課表，可篩選班級、可新增／編輯／刪除排課。
 * - 教師：自己任教的課程，可管理自己課程的排課。
 * - 學生：只能設定自己的顏色與備忘。
 */
export function SchedulePageView({ role }: { role: ScheduleViewerRole }) {
  const toast = useToast();
  const token = getToken();
  const wide = useWideViewport();

  const [items, setItems] = useState<WeekScheduleItem[]>([]);
  const [prefs, setPrefs] = useState<CourseVisualPref[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseFilter, setCourseFilter] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [day, setDay] = useState(1);
  const [slotTarget, setSlotTarget] = useState<WeekScheduleItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [formInitial, setFormInitial] = useState<ScheduleFormValue | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WeekScheduleItem | null>(null);

  const canManage = role !== 'student';
  const title =
    role === 'school' ? '全校視覺化週課表' : role === 'teacher' ? '我的週課表' : '本班週課表';
  const badge =
    role === 'school' ? '學校行政' : role === 'teacher' ? '教師專屬空間' : '學生專屬空間';
  const pageRole = role === 'school' ? 'school' : role === 'teacher' ? 'teacher' : 'student';

  const load = useCallback(async () => {
    if (!token) return;
    setState('loading');
    try {
      const response = await apiClient.getWeekSchedule(
        courseFilter ? { courseId: courseFilter } : {},
        token,
      );
      setItems(response.items ?? []);
      setPrefs(response.prefs ?? []);
      setState('ready');
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
      setState('error');
    }
  }, [courseFilter, token]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * 行政與教師都要載入可管理班級：
   * 教師的排課表單需要班級下拉（只載入 school 會讓教師新增排課時選不到班級）。
   */
  useEffect(() => {
    if (!token || role === 'student') return;
    void apiClient
      .listCourses(token)
      .then((rows) => setCourses(rows))
      .catch(() => setCourses([]));
  }, [role, token]);

  const weekdays = useMemo(() => {
    const fromItems = Array.from(new Set(items.map((item) => item.weekday))).sort((a, b) => a - b);
    const base = [1, 2, 3, 4, 5];
    const merged = Array.from(new Set([...base, ...fromItems])).sort((a, b) => a - b);
    return merged;
  }, [items]);

  const maxPeriod = useMemo(() => {
    const fromItems = items.reduce((max, item) => Math.max(max, item.periodNo), 0);
    return Math.max(DEFAULT_VISIBLE_PERIODS, Math.min(MAX_PERIOD_NO, fromItems));
  }, [items]);

  const periods = useMemo(() => {
    const visible = expanded ? MAX_PERIOD_NO : Math.min(DEFAULT_VISIBLE_PERIODS, maxPeriod);
    return Array.from({ length: Math.max(DEFAULT_VISIBLE_PERIODS, visible) }, (_, index) => index + 1);
  }, [expanded, maxPeriod]);

  const visibleItems = useMemo(
    () => (courseFilter ? items.filter((item) => item.courseId === courseFilter) : items),
    [courseFilter, items],
  );

  const dayItems = useMemo(
    () => visibleItems.filter((item) => item.weekday === day),
    [day, visibleItems],
  );

  const prefOf = useCallback(
    (item: WeekScheduleItem): CourseVisualPref | null =>
      prefs.find((pref) => pref.courseId === item.courseId) ?? null,
    [prefs],
  );

  async function savePref(colorKey: PaletteKey, memoLabel: string | null) {
    if (!token || !slotTarget) return;
    try {
      const pref = await apiClient.updateCourseVisualPref(
        slotTarget.courseId,
        { colorKey, memoLabel },
        token,
      );
      if (!pref) {
        toast.show({ title: '儲存失敗', description: '伺服器未回傳設定值，請稍後再試。', variant: 'error' });
        return;
      }
      setPrefs((current) => [
        ...current.filter((item) => item.courseId !== pref.courseId),
        pref,
      ]);
      setItems((current) =>
        current.map((item) =>
          item.courseId === pref.courseId
            ? { ...item, courseColorKey: pref.colorKey, courseMemoLabel: pref.memoLabel }
            : item,
        ),
      );
      toast.show({ title: '已更新我的課表配色', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '儲存失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function submitForm(value: ScheduleFormValue) {
    if (!token) return;
    try {
      if (formMode === 'create') {
        await apiClient.createCourseSchedule(
          value.courseId,
          {
            weekday: value.weekday,
            periodNo: value.periodNo,
            startTime: value.startTime,
            endTime: value.endTime,
            ...(value.roomLabel ? { roomLabel: value.roomLabel } : {}),
            sessionType: value.sessionType,
            ...(value.sessionTypeLabel ? { sessionTypeLabel: value.sessionTypeLabel } : {}),
            allowConflict: value.allowConflict,
          },
          token,
        );
        toast.show({ title: '已新增排課', variant: 'success' });
      } else if (slotTarget) {
        await apiClient.updateCourseSchedule(
          slotTarget.courseId,
          slotTarget.id,
          {
            weekday: value.weekday,
            periodNo: value.periodNo,
            startTime: value.startTime,
            endTime: value.endTime,
            roomLabel: value.roomLabel,
            sessionType: value.sessionType,
            sessionTypeLabel: value.sessionTypeLabel || null,
            allowConflict: value.allowConflict,
          },
          token,
        );
        toast.show({ title: '已更新排課', variant: 'success' });
      }
      setFormOpen(false);
      setSlotTarget(null);
      await load();
    } catch (cause) {
      toast.show({ title: '儲存排課失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function confirmDelete() {
    if (!token || !deleteTarget) return;
    try {
      await apiClient.deleteCourseSchedule(deleteTarget.courseId, deleteTarget.id, token);
      toast.show({ title: '已刪除排課', variant: 'success' });
      setDeleteTarget(null);
      setSlotTarget(null);
      await load();
    } catch (cause) {
      toast.show({ title: '刪除失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  return (
    <div className="grid gap-4">
      <PageTitleCard
        role={pageRole}
        badge={badge}
        title={title}
        description="顏色與備忘為個人設定，僅自己可見。"
        action={
          canManage ? (
            <AppButton
              variant="primary"
              onClick={() => {
                setFormMode('create');
                setFormInitial(null);
                setFormOpen(true);
              }}
            >
              新增排課
            </AppButton>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {role === 'school' ? (
          <div role="group" aria-label="篩選班級" className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={courseFilter === null}
              onClick={() => setCourseFilter(null)}
              className="inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-teacher aria-pressed:bg-surface-elevated aria-pressed:text-role-teacher-strong"
            >
              全校班級
            </button>
            {courses.map((course) => (
              <button
                key={course.id}
                type="button"
                aria-pressed={courseFilter === course.id}
                onClick={() => setCourseFilter(course.id)}
                className="inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-teacher aria-pressed:bg-surface-elevated aria-pressed:text-role-teacher-strong"
              >
                {course.name}
              </button>
            ))}
          </div>
        ) : (
          <StatusPill tone="neutral">點擊課表卡片可自訂個人顏色與備忘</StatusPill>
        )}

        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="inline-flex min-h-12 items-center rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        >
          {expanded ? '收合晚間節次' : '展開 9–16 節'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {SESSION_TYPE_LABELS.map((type) => (
          <StatusPill key={type.key} tone="neutral">
            <AppIcon icon={type.icon} className="h-3 w-3" />
            {type.label}
          </StatusPill>
        ))}
      </div>

      {state === 'loading' ? <Skeleton rows={5} label="載入週課表" /> : null}
      {state === 'error' ? (
        <ErrorState title="無法載入週課表" message={error ?? ''} onRetry={() => void load()} />
      ) : null}

      {state === 'ready' && items.length === 0 ? (
        <EmptyState
          title="目前沒有排定課程"
          description="建立排課後，課表會依星期與節次自動顯示。"
        />
      ) : null}

      {state === 'ready' && items.length > 0 ? (
        wide ? (
          <ScheduleGrid
            items={visibleItems}
            weekdays={weekdays}
            periods={periods}
            onSelectSlot={(item) => setSlotTarget(item)}
          />
        ) : (
          <div className="grid gap-3">
            <div role="group" aria-label="選擇星期" className="flex flex-wrap gap-2">
              {weekdays.map((weekday) => (
                <button
                  key={weekday}
                  type="button"
                  aria-pressed={day === weekday}
                  onClick={() => setDay(weekday)}
                  className="inline-flex min-h-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary aria-pressed:border-role-teacher aria-pressed:bg-surface-elevated aria-pressed:text-role-teacher-strong"
                >
                  {WEEKDAY_LABELS[weekday]}
                </button>
              ))}
            </div>
            <ScheduleDayList
              items={dayItems}
              weekdayLabelText={WEEKDAY_LABELS[day] ?? ''}
              onSelectSlot={(item) => setSlotTarget(item)}
            />
          </div>
        )
      ) : null}

      <ScheduleSlotDialog
        open={Boolean(slotTarget)}
        item={slotTarget}
        pref={slotTarget ? prefOf(slotTarget) : null}
        canManage={canManage}
        onSavePref={(colorKey, memoLabel) => void savePref(colorKey, memoLabel)}
        onEdit={() => {
          if (!slotTarget) return;
          setFormMode('edit');
          setFormInitial({
            courseId: slotTarget.courseId,
            weekday: slotTarget.weekday,
            periodNo: slotTarget.periodNo,
            startTime: slotTarget.startTime,
            endTime: slotTarget.endTime,
            roomLabel: slotTarget.roomLabel ?? '',
            sessionType: slotTarget.sessionType,
            sessionTypeLabel: slotTarget.sessionTypeLabel ?? '',
            allowConflict: false,
          });
          setFormOpen(true);
        }}
        onDelete={() => setDeleteTarget(slotTarget)}
        onClose={() => setSlotTarget(null)}
      />

      <ScheduleFormDialog
        open={formOpen}
        mode={formMode}
        courses={courses}
        items={items}
        initial={formInitial}
        initialCourseId={courseFilter}
        onSubmit={(value) => void submitForm(value)}
        onClose={() => setFormOpen(false)}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="刪除此排課"
        description="刪除後無法復原。"
        footer={
          <>
            <AppButton variant="danger" onClick={() => void confirmDelete()}>
              確認刪除
            </AppButton>
            <AppButton variant="ghost" onClick={() => setDeleteTarget(null)}>
              取消
            </AppButton>
          </>
        }
      >
        <p className="text-body text-text-secondary">
          {deleteTarget?.courseName}・第 {deleteTarget?.periodNo} 節將從課表移除。
        </p>
      </Modal>
    </div>
  );
}
