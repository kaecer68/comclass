/**
 * M7.8 R3 週課表的使用者可見文案（單一真相）。
 *
 * - 上課類型一律「圖示 ＋ 文字」，顏色不表達上課類型。
 * - 節次預設時間只覆蓋第 1–12 節；第 13–16 節需手填時間。
 */
import type { SessionType } from '@comclass/contracts';
import { Link, MonitorPlay, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface SessionTypeLabel {
  key: SessionType;
  label: string;
  description: string;
  icon: LucideIcon;
}

export const SESSION_TYPE_LABELS: SessionTypeLabel[] = [
  { key: 'general', label: '一般教學', description: '班級現場授課', icon: Users },
  { key: 'online', label: '線上教學', description: '線上教室同步授課', icon: MonitorPlay },
  { key: 'class_link', label: '班班相聯', description: '與另一班同步授課', icon: Link },
  { key: 'other', label: '其他（自定義）', description: '自訂上課類型名稱', icon: Users },
];

export function sessionTypeLabelOf(sessionType: SessionType): SessionTypeLabel {
  return SESSION_TYPE_LABELS.find((item) => item.key === sessionType) ?? SESSION_TYPE_LABELS[0]!;
}

/** 上課類型的顯示文字：自訂類型優先顯示 sessionTypeLabel */
export function sessionTypeTextOf(
  sessionType: SessionType,
  sessionTypeLabel: string | null,
): string {
  if (sessionType === 'other' && sessionTypeLabel?.trim()) return sessionTypeLabel.trim();
  return sessionTypeLabelOf(sessionType).label;
}

/** 節次預設時間（1–12 節）；第 13–16 節無預設，需手填 */
export const PERIOD_DEFAULT_TIMES: Record<number, { startTime: string; endTime: string }> = {
  1: { startTime: '08:00', endTime: '08:40' },
  2: { startTime: '08:50', endTime: '09:30' },
  3: { startTime: '09:40', endTime: '10:20' },
  4: { startTime: '10:30', endTime: '11:10' },
  5: { startTime: '11:20', endTime: '12:00' },
  6: { startTime: '13:10', endTime: '13:50' },
  7: { startTime: '14:00', endTime: '14:40' },
  8: { startTime: '14:50', endTime: '15:30' },
  9: { startTime: '15:40', endTime: '16:20' },
  10: { startTime: '16:30', endTime: '17:10' },
  11: { startTime: '17:20', endTime: '18:00' },
  12: { startTime: '18:10', endTime: '18:50' },
};

export const MAX_PERIOD_NO = 16;
export const DEFAULT_VISIBLE_PERIODS = 8;

export const WEEKDAY_LABELS: Record<number, string> = {
  1: '週一',
  2: '週二',
  3: '週三',
  4: '週四',
  5: '週五',
  6: '週六',
  7: '週日',
};

export const WEEKDAY_SHORT_LABELS: Record<number, string> = {
  1: '一',
  2: '二',
  3: '三',
  4: '四',
  5: '五',
  6: '六',
  7: '日',
};

/** 星期 → 星期名稱（資料決定，缺資料的星期不顯示） */
export function weekdayLabel(weekday: number): string {
  return WEEKDAY_LABELS[weekday] ?? `週${weekday}`;
}
