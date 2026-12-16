/**
 * M8.5-A 作業與評量的可見文案與語意對照（單一真相）。
 *
 * - 4 級標籤、等第順序、顏色 token 對照、角色用語切換都在這裡；
 *   各元件不得各自硬寫「評分規準／評分標準」或等級文字。
 * - 教師端稱「評分規準」，學生與家長端稱「評分標準」。
 */
import type { RubricLevelKey } from '@comclass/contracts';

/** 等第固定順序：優良 → 精熟 → 基礎 → 待加強（不得依分數重排） */
export const LEVEL_ORDER: readonly RubricLevelKey[] = [
  'excellent',
  'proficient',
  'basic',
  'needs_improvement',
];

/** 4 個等級的可見文字 */
export const LEVEL_LABELS: Record<RubricLevelKey, string> = {
  excellent: '優良',
  proficient: '精熟',
  basic: '基礎',
  needs_improvement: '待加強',
};

/**
 * 各級的 token 類別。
 * - solid：選中按鈕填色（搭配 text-on-accent，四級對比皆 >= 5:1）
 * - border：選中按鈕 2px 框線
 * - dot：8px 級別色點
 * - soft：淡底（淡底上的文字一律用 text-text-primary，不得用同色相 accent）
 */
export const LEVEL_CLASSES: Record<
  RubricLevelKey,
  { solid: string; border: string; dot: string; soft: string }
> = {
  excellent: {
    solid: 'bg-level-excellent',
    border: 'border-level-excellent',
    dot: 'bg-level-excellent',
    soft: 'bg-level-excellent-soft',
  },
  proficient: {
    solid: 'bg-level-proficient',
    border: 'border-level-proficient',
    dot: 'bg-level-proficient',
    soft: 'bg-level-proficient-soft',
  },
  basic: {
    solid: 'bg-level-basic',
    border: 'border-level-basic',
    dot: 'bg-level-basic',
    soft: 'bg-level-basic-soft',
  },
  needs_improvement: {
    solid: 'bg-level-needs-improvement',
    border: 'border-level-needs-improvement',
    dot: 'bg-level-needs-improvement',
    soft: 'bg-level-needs-improvement-soft',
  },
};

/** 可見對象（決定「評分規準／評分標準」用語） */
export type AssignmentAudience = 'teacher' | 'student' | 'parent';

/** 教師端稱「評分規準」；學生與家長端稱「評分標準」 */
export function rubricTerm(audience: AssignmentAudience): string {
  return audience === 'teacher' ? '評分規準' : '評分標準';
}

/** 學生端的退回用語（不顯示「退回」兩字） */
export function returnStatusTerm(audience: AssignmentAudience): string {
  return audience === 'teacher' ? '退回訂正' : '老師請你訂正';
}

/** 常用評語片語（點擊插入評語欄） */
export const COMMENT_PHRASES: readonly string[] = [
  '資料整理清楚，請補充單位。',
  '推論過程完整，請再說明理由。',
  '作答正確，下一步可挑戰延伸題。',
  '字跡工整，段落可以更有條理。',
  '計算正確，請檢查最後一步。',
  '圖表標示清楚，很棒。',
  '請注意題目要求的格式。',
];

/**
 * 使用者可見字串禁用清單（驗收用）。
 * - 僅供測試斷言「畫面上不得出現」，不得出現在任何使用者可見文案。
 */
export const FORBIDDEN_UI_TERMS: readonly string[] = [
  'Rubric',
  'rubric',
  'ClamAV',
  'M8A',
  'M8.5',
  'peer_review',
  '不可否認',
  '稽核',
  '雜湊',
  'SHA-256',
  'ai_pregrade_draft',
  'blind_label',
  'grade_entries',
  'submission_versions',
  'scan_status',
];

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const;

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** MM/DD HH:mm（台灣格式；不得顯示 ISO 字串） */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** MM/DD（五）HH:mm 截止時間 */
export function formatDueAt(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const weekday = WEEKDAYS[date.getDay()] ?? '';
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}（${weekday}）${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 檔案大小白話描述 */
export function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 學生端繳交狀態可見文字 */
export function submissionStatusLabel(status: 'submitted' | 'returned' | null | undefined): string {
  if (status === 'returned') return '老師請你訂正';
  if (status === 'submitted') return '已繳交';
  return '尚未繳交';
}
