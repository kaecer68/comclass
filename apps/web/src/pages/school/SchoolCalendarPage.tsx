import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SchoolCalendarEvent } from '@comclass/contracts';
import { useToast } from '@comclass/ui';
import { RoleShell } from '../../components/RoleShell.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { Modal } from '../../components/ui/Modal.js';
import { CalendarMonthView } from '../../components/calendar/CalendarMonthView.js';
import { CalendarWeekView } from '../../components/calendar/CalendarWeekView.js';
import { CalendarEventList } from '../../components/calendar/CalendarEventList.js';
import { CalendarEventDialog } from '../../components/calendar/CalendarEventDialog.js';
import type { CalendarEventFormValue } from '../../components/calendar/CalendarEventDialog.js';
import { CalendarSyncDialog } from '../../components/calendar/CalendarSyncDialog.js';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { calendarCategoryLabel, formatCalendarDate } from '../../lib/calendar-labels.js';
import { cx } from '../../components/ui/cx.js';

type CalendarView = 'month' | 'week' | 'list';

const VIEWS: { key: CalendarView; label: string }[] = [
  { key: 'month', label: '月' },
  { key: 'week', label: '週' },
  { key: 'list', label: '清單' },
];

function startOfWeek(date: Date): Date {
  const offset = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset);
}

function sameDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/**
 * 校務行事曆管理（M7.8 R3 視覺規格 §5）。
 *
 * - 月／週／清單三種檢視；新增／編輯／刪除；公開或校內可見範圍。
 * - 同步到手機日曆：.ics 一律由後端產生。
 */
export function SchoolCalendarPage() {
  const toast = useToast();
  const token = getToken();
  const [events, setEvents] = useState<SchoolCalendarEvent[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<CalendarView>('month');
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<'create' | 'edit'>('create');
  const [editing, setEditing] = useState<SchoolCalendarEvent | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SchoolCalendarEvent | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const tabsRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setState('loading');
    try {
      const rows = await apiClient.listCalendarEvents({}, token);
      setEvents(rows ?? []);
      setState('ready');
      setError(null);
    } catch (cause) {
      setError(getErrorMessage(cause));
      setState('error');
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const weekStart = useMemo(() => startOfWeek(month), [month]);
  const dayEvents = useMemo(
    () => events.filter((event) => sameDay(new Date(event.startAt), selectedDate)),
    [events, selectedDate],
  );

  function onTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = VIEWS.findIndex((item) => item.key === view);
    const next =
      event.key === 'ArrowRight'
        ? VIEWS[(index + 1) % VIEWS.length]!
        : VIEWS[(index - 1 + VIEWS.length) % VIEWS.length]!;
    setView(next.key);
    const buttons = tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons?.[VIEWS.findIndex((item) => item.key === next.key)]?.focus();
  }

  async function submitEvent(value: CalendarEventFormValue) {
    if (!token) return;
    try {
      if (dialogMode === 'create') {
        await apiClient.createCalendarEvent(
          {
            title: value.title,
            category: value.category,
            startAt: value.startAt,
            endAt: value.endAt,
            visibility: value.visibility,
            ...(value.location ? { location: value.location } : {}),
          },
          token,
        );
        toast.show({ title: '已新增校務活動', variant: 'success' });
      } else if (editing) {
        await apiClient.updateCalendarEvent(
          editing.id,
          {
            title: value.title,
            category: value.category,
            startAt: value.startAt,
            endAt: value.endAt,
            visibility: value.visibility,
            location: value.location || null,
          },
          token,
        );
        toast.show({ title: '已更新校務活動', variant: 'success' });
      }
      setDialogOpen(false);
      setEditing(null);
      await load();
    } catch (cause) {
      toast.show({ title: '儲存失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function confirmDelete() {
    if (!token || !deleteTarget) return;
    try {
      await apiClient.deleteCalendarEvent(deleteTarget.id, token);
      toast.show({ title: '已刪除校務活動', variant: 'success' });
      setDeleteTarget(null);
      await load();
    } catch (cause) {
      toast.show({ title: '刪除失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function downloadIcs(publicFeed: boolean) {
    if (!token) return;
    try {
      const blob = await apiClient.downloadCalendarFeed(publicFeed, token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = publicFeed ? 'comclass-calendar.ics' : 'comclass-internal-calendar.ics';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.show({ title: '已下載行事曆檔', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '下載失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="school"
          badge="學校行政"
          title="校務行事曆管理"
          description="新增、編輯或刪除校務活動，並同步到手機日曆。"
          action={
            <div className="flex flex-wrap gap-2">
              <AppButton
                variant="outline"
                onClick={() => {
                  setDialogMode('create');
                  setEditing(null);
                  setDialogOpen(true);
                }}
              >
                新增校務活動
              </AppButton>
              <AppButton variant="secondary" onClick={() => setSyncOpen(true)}>
                同步到手機日曆
              </AppButton>
            </div>
          }
        />

        <div
          ref={tabsRef}
          role="tablist"
          aria-label="行事曆檢視"
          onKeyDown={onTabKeyDown}
          className="flex flex-wrap gap-2"
        >
          {VIEWS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={view === item.key}
              aria-controls={`calendar-panel-${item.key}`}
              onClick={() => setView(item.key)}
              className={cx(
                'inline-flex min-h-12 items-center rounded-tile px-4 text-body font-bold',
                'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                view === item.key ? 'bg-surface-elevated text-role-school-strong' : 'text-text-secondary',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {state === 'loading' ? <Skeleton rows={5} label="載入校務行事曆" /> : null}
        {state === 'error' ? (
          <ErrorState title="無法載入校務行事曆" message={error ?? ''} onRetry={() => void load()} />
        ) : null}

        {state === 'ready' ? (
          <>
            {view === 'month' ? (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="min-w-0">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-h2 font-bold text-text-primary">
                      {month.getFullYear()} 年 {month.getMonth() + 1} 月
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                        className="inline-flex min-h-12 items-center rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                      >
                        上一個月
                      </button>
                      <button
                        type="button"
                        onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                        className="inline-flex min-h-12 items-center rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                      >
                        下一個月
                      </button>
                    </div>
                  </div>
                  <CalendarMonthView
                    events={events}
                    month={month}
                    onSelectDate={(date) => setSelectedDate(date)}
                    onSelectEvent={(event) => {
                      setEditing(event);
                      setDialogMode('edit');
                      setDialogOpen(true);
                    }}
                  />
                </div>
                <Card className="min-w-0">
                  <h2 className="text-h2 font-bold text-text-primary">
                    {formatCalendarDate(selectedDate)} 當日活動
                  </h2>
                  {dayEvents.length === 0 ? (
                    <p className="mt-2 text-body text-text-secondary">當日沒有校務活動。</p>
                  ) : (
                    <ul className="mt-2 grid gap-2">
                      {dayEvents.map((event) => (
                        <li key={event.id} className="min-w-0">
                          <p className="truncate text-body font-bold text-text-primary">
                            {event.title}
                          </p>
                          <p className="text-meta text-text-secondary">
                            {calendarCategoryLabel(event.category)}
                            {event.location ? `・${event.location}` : ''}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            ) : null}

            {view === 'week' ? (
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-h2 font-bold text-text-primary">
                    {formatCalendarDate(weekStart)} 起的一週
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setMonth(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() - 7))}
                      className="inline-flex min-h-12 items-center rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    >
                      上一週
                    </button>
                    <button
                      type="button"
                      onClick={() => setMonth(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7))}
                      className="inline-flex min-h-12 items-center rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    >
                      下一週
                    </button>
                  </div>
                </div>
                <CalendarWeekView
                  events={events}
                  weekStart={weekStart}
                  onSelectEvent={(event) => {
                    setEditing(event);
                    setDialogMode('edit');
                    setDialogOpen(true);
                  }}
                />
              </div>
            ) : null}

            {view === 'list' ? (
              events.length === 0 ? (
                <EmptyState
                  title="近期沒有校務活動"
                  description="新增校務活動後，會出現在月、週與清單檢視。"
                />
              ) : (
                <CalendarEventList
                  events={events}
                  canManage
                  onEdit={(event) => {
                    setEditing(event);
                    setDialogMode('edit');
                    setDialogOpen(true);
                  }}
                  onDelete={(event) => setDeleteTarget(event)}
                />
              )
            ) : null}
          </>
        ) : null}

        <CalendarEventDialog
          open={dialogOpen}
          mode={dialogMode}
          initial={editing}
          onSubmit={(value) => void submitEvent(value)}
          onClose={() => {
            setDialogOpen(false);
            setEditing(null);
          }}
        />

        <CalendarSyncDialog
          open={syncOpen}
          onDownloadPublicIcs={() => void downloadIcs(true)}
          onDownloadInternalIcs={() => void downloadIcs(false)}
          onClose={() => setSyncOpen(false)}
        />

        <Modal
          open={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          title="刪除校務活動"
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
          <p className="text-body text-text-secondary">{deleteTarget?.title} 將從行事曆移除。</p>
        </Modal>
      </div>
    </RoleShell>
  );
}
