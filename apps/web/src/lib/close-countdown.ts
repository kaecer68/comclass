/**
 * M8.2 群組自動關閉倒數的顯示規則。
 *
 * - 權威是後端的 isClosed；前端倒數只是輔助顯示。
 * - autoCloseAt 為 null 代表永不關閉（不得轉成 Invalid Date）。
 */
import type { StatusTone } from '../components/ui/Chip.js';

export interface CloseCountdown {
  tone: StatusTone;
  /** 可見文字 */
  text: string;
  /** 螢幕閱讀器用的完整說明 */
  ariaLabel: string;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDate(value: Date): string {
  return `${value.getFullYear()}/${pad(value.getMonth() + 1)}/${pad(value.getDate())}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 依 autoCloseAt／isClosed 產生關閉狀態膠囊。
 */
export function closeCountdownOf(
  autoCloseAt: string | null,
  isClosed: boolean,
  now: Date = new Date(),
): CloseCountdown {
  if (!autoCloseAt) {
    return {
      tone: 'live',
      text: '永不關閉',
      ariaLabel: '永不關閉，關閉日期：無',
    };
  }
  const closeAt = new Date(autoCloseAt);
  if (Number.isNaN(closeAt.getTime())) {
    return {
      tone: 'neutral',
      text: '關閉時間未設定',
      ariaLabel: '關閉時間未設定',
    };
  }
  if (isClosed || closeAt.getTime() <= now.getTime()) {
    return {
      tone: 'warn',
      text: `已自動關閉（${formatDate(closeAt)}）`,
      ariaLabel: `已自動關閉，關閉日期 ${formatDate(closeAt)}`,
    };
  }
  const days = Math.max(0, Math.ceil((closeAt.getTime() - now.getTime()) / DAY_MS));
  const short = formatDate(closeAt);
  if (days <= 5) {
    return {
      tone: 'warn',
      text: `剩 ${days} 天關閉（${short}）`,
      ariaLabel: `剩 ${days} 天關閉，關閉日期 ${short}`,
    };
  }
  return {
    tone: 'lock',
    text: `剩 ${days} 天關閉（${short}）`,
    ariaLabel: `剩 ${days} 天關閉，關閉日期 ${short}`,
  };
}
