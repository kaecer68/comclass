/**
 * M7.8 R3 校務行事曆的類別與可見範圍文案（單一真相）。
 *
 * - 既有 SchoolCalendarCard（學生首頁）與新的學校行事曆管理頁共用這份對照表。
 * - 契約的 category 為自由字串：未知類別原樣顯示，常用類別提供選單。
 */

/** 可見範圍（契約 CalendarVisibilitySchema：'public' | 'org'） */
export type CalendarVisibility = 'public' | 'org';

/** 既有類別（與 R1 SchoolCalendarCard 的用字一致，未改動既有頁面） */
export const CALENDAR_CATEGORY_LABELS: Record<string, string> = {
  general: '一般',
  exam: '定期評量',
  lecture: '公開講座',
  meeting: '校務會議',
  activity: '校務活動',
  holiday: '休假',
  makeup_class: '放假補課',
};

/** 新增／編輯彈窗的常用類別選單 */
export const CALENDAR_CATEGORY_OPTIONS: { key: string; label: string }[] = [
  { key: 'general', label: '一般' },
  { key: 'exam', label: '定期評量' },
  { key: 'makeup_class', label: '放假補課' },
  { key: 'activity', label: '校務活動' },
  { key: 'lecture', label: '公開講座' },
  { key: 'meeting', label: '校務會議' },
];

/** 其他（自訂）類別的識別字串 */
export const CALENDAR_CATEGORY_CUSTOM = '__custom__';

export function calendarCategoryLabel(category: string): string {
  return CALENDAR_CATEGORY_LABELS[category] ?? category;
}

/** 可見範圍 */
export const CALENDAR_VISIBILITY_LABELS: Record<CalendarVisibility, string> = {
  public: '首頁公開可見',
  org: '僅校內師生',
};

export const CALENDAR_VISIBILITY_OPTIONS: { key: CalendarVisibility; label: string }[] = [
  { key: 'org', label: '僅校內師生' },
  { key: 'public', label: '首頁公開可見' },
];

/** 類別色點（依類別對應既有語意色；顏色不單獨傳意，必有文字） */
export const CALENDAR_CATEGORY_DOT: Record<string, string> = {
  general: 'bg-text-secondary',
  exam: 'bg-accent-warn',
  lecture: 'bg-accent-live',
  meeting: 'bg-role-school',
  activity: 'bg-accent-primary',
  holiday: 'bg-accent-lock',
  makeup_class: 'bg-accent-lock',
};

export function calendarCategoryDot(category: string): string {
  return CALENDAR_CATEGORY_DOT[category] ?? 'bg-text-secondary';
}

/** 日期格式：2026/12/17 */
export function formatCalendarDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}/${month}/${day}`;
}

/** 日期範圍：同日只顯示一個日期，跨日顯示「起 ～ 迄（跨日）」 */
export function formatCalendarRange(startAt: string, endAt: string): string {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
  const startText = formatCalendarDate(start);
  const endText = formatCalendarDate(end);
  if (startText === endText) return startText;
  return `${startText} ～ ${endText}（跨日）`;
}
