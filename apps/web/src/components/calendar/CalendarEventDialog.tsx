import { useEffect, useState } from 'react';
import type { SchoolCalendarEvent } from '@comclass/contracts';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import {
  CALENDAR_CATEGORY_CUSTOM,
  CALENDAR_CATEGORY_OPTIONS,
  CALENDAR_VISIBILITY_OPTIONS,
} from '../../lib/calendar-labels.js';
import type { CalendarVisibility } from '../../lib/calendar-labels.js';

export interface CalendarEventFormValue {
  title: string;
  category: string;
  startAt: string;
  endAt: string;
  visibility: CalendarVisibility;
  location: string;
}

function toDateInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 新增／編輯校務活動（M7.8 R3 視覺規格 §5.3）。
 *
 * - 日期輸入用 input[type=date]；送出時轉成 ISO datetime（全日：00:00:00～23:59:59）。
 */
export function CalendarEventDialog({
  open,
  mode,
  initial,
  onSubmit,
  onClose,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  initial: SchoolCalendarEvent | null;
  onSubmit: (value: CalendarEventFormValue) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('general');
  const [customCategory, setCustomCategory] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [visibility, setVisibility] = useState<CalendarVisibility>('org');
  const [location, setLocation] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(initial?.title ?? '');
    const known = CALENDAR_CATEGORY_OPTIONS.some((option) => option.key === initial?.category);
    setCategory(initial ? (known ? initial.category : CALENDAR_CATEGORY_CUSTOM) : 'general');
    setCustomCategory(initial && !known ? initial.category : '');
    setStartDate(initial ? toDateInput(initial.startAt) : toDateInput(new Date().toISOString()));
    setEndDate(initial ? toDateInput(initial.endAt) : toDateInput(new Date().toISOString()));
    setVisibility(initial?.visibility ?? 'org');
    setLocation(initial?.location ?? '');
  }, [open, initial]);

  const effectiveCategory = category === CALENDAR_CATEGORY_CUSTOM ? customCategory.trim() : category;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? '新增校務活動' : '編輯校務活動'}
      description="活動會依可見範圍顯示在校內行事曆或學校首頁。"
      footer={
        <>
          <AppButton
            variant="primary"
            disabled={title.trim().length === 0 || effectiveCategory.length === 0 || !startDate}
            onClick={() =>
              onSubmit({
                title: title.trim(),
                category: effectiveCategory,
                startAt: new Date(`${startDate}T00:00:00`).toISOString(),
                endAt: new Date(`${endDate || startDate}T23:59:59`).toISOString(),
                visibility,
                location: location.trim(),
              })
            }
          >
            {mode === 'create' ? '新增校務活動' : '儲存修改'}
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-title">
          活動名稱
          <input
            id="calendar-title"
            value={title}
            maxLength={160}
            onChange={(event) => setTitle(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>

        <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-category">
          分類
          <select
            id="calendar-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          >
            {CALENDAR_CATEGORY_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
            <option value={CALENDAR_CATEGORY_CUSTOM}>其他（自訂）</option>
          </select>
        </label>

        {category === CALENDAR_CATEGORY_CUSTOM ? (
          <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-category-custom">
            自訂分類
            <input
              id="calendar-category-custom"
              value={customCategory}
              maxLength={40}
              onChange={(event) => setCustomCategory(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-start">
            開始日期
            <input
              id="calendar-start"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
          <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-end">
            結束日期
            <input
              id="calendar-end"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
            />
          </label>
        </div>

        <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-visibility">
          可見範圍
          <select
            id="calendar-visibility"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as CalendarVisibility)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          >
            {CALENDAR_VISIBILITY_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1 text-body font-semibold" htmlFor="calendar-location">
          地點
          <input
            id="calendar-location"
            value={location}
            maxLength={120}
            onChange={(event) => setLocation(event.target.value)}
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title text-text-primary"
          />
        </label>
      </div>
    </Modal>
  );
}
