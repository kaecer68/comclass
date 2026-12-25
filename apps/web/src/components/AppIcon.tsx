import type { LucideIcon } from 'lucide-react';

/**
 * 全站圖示的統一外框：
 * - 固定尺寸（與 48px 熱區並用時不會撐大按鈕）
 * - 一律 aria-hidden：圖示只是文字標籤的視覺補充，
 *   螢幕閱讀器只讀文字，避免重複唸出按鈕名稱。
 */
export function AppIcon({
  icon: Icon,
  className = 'h-5 w-5 shrink-0',
}: {
  icon: LucideIcon;
  className?: string;
}) {
  return <Icon className={className} aria-hidden="true" focusable="false" />;
}
