import { twMerge } from 'tailwind-merge';

/**
 * 合併 className，並讓後面的同組工具類別覆蓋前面的（tailwind-merge）。
 *
 * 用於「元件內建樣式 ＋ 呼叫端覆寫」的情境：例如 Card 內建 `p-4 md:p-5`，
 * 呼叫端傳 `p-0` 時會覆蓋 `p-4`（但 `md:p-5` 屬不同變體，仍會保留，
 * 因此需要完全取消內距時請用 Card 的 flush 屬性）。
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return twMerge(parts.filter(Boolean).join(' '));
}
