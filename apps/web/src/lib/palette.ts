/**
 * M7.8 R3＋M8.2 個人 6 色票的單一真相。
 *
 * - 色碼只存在 packages/design-tokens/src/tokens.css（--tag-*）。
 * - 元件只吃這裡的 Tailwind 工具類字串，不得各自硬寫。
 * - 6 色只用在「群組便利貼標籤」與「課表課程顏色」兩處，且必附文字。
 */

export const PALETTE_KEYS = ['emerald', 'sky', 'amber', 'rose', 'violet', 'slate'] as const;

export type PaletteKey = (typeof PALETTE_KEYS)[number];

/** 色名（色票選項與圖說都必須附文字，顏色不是唯一訊息載體） */
export const PALETTE_LABELS: Record<PaletteKey, string> = {
  emerald: '翡翠綠',
  sky: '天空藍',
  amber: '暖琥珀',
  rose: '珊瑚紅',
  violet: '紫羅蘭',
  slate: '石板灰',
};

/** 淡底 + 前景文字 + 邊框的完整工具類 */
export const PALETTE_CLASSES: Record<PaletteKey, string> = {
  emerald: 'bg-tag-emerald-bg text-tag-emerald-fg border-tag-emerald-bd',
  sky: 'bg-tag-sky-bg text-tag-sky-fg border-tag-sky-bd',
  amber: 'bg-tag-amber-bg text-tag-amber-fg border-tag-amber-bd',
  rose: 'bg-tag-rose-bg text-tag-rose-fg border-tag-rose-bd',
  violet: 'bg-tag-violet-bg text-tag-violet-fg border-tag-violet-bd',
  slate: 'bg-tag-slate-bg text-tag-slate-fg border-tag-slate-bd',
};

/** 課表課程卡的漸層底類別（app.css 的 .slot-tint-*） */
export const PALETTE_TINT_CLASS: Record<PaletteKey, string> = {
  emerald: 'slot-tint-emerald',
  sky: 'slot-tint-sky',
  amber: 'slot-tint-amber',
  rose: 'slot-tint-rose',
  violet: 'slot-tint-violet',
  slate: 'slot-tint-slate',
};

export function isPaletteKey(value: unknown): value is PaletteKey {
  return typeof value === 'string' && (PALETTE_KEYS as readonly string[]).includes(value);
}
