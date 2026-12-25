import type { ReactNode } from 'react';
import { roleBadgeClass, roleTheme } from '../../lib/role-theme.js';
import { cx } from './cx.js';

/**
 * 膠囊底色。
 *
 * - panel：一般膠囊底色（淺灰藍）
 * - elevated：白底（放在淺色角色色帶上時用，確保文字對比）
 */
export type ChipSurface = 'panel' | 'elevated';

const CHIP_SURFACE: Record<ChipSurface, string> = {
  panel: 'bg-surface-panel',
  elevated: 'bg-surface-elevated',
};

/** 中性膠囊 */
export function Chip({
  children,
  className,
  surface = 'panel',
  size = 'meta',
}: {
  children: ReactNode;
  className?: string;
  /** 底色；放在淺色色帶上時用 elevated（白底） */
  surface?: ChipSurface;
  /** 字級；預設 meta（12px），首頁等寬鬆情境傳 label（14px） */
  size?: 'meta' | 'label';
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold text-text-secondary',
        size === 'label' ? 'text-landing-label' : 'text-meta',
        CHIP_SURFACE[surface],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** 角色徽章：淡底 + strong 文字 + 2px 角色框線 */
export function RoleBadge({ role, label }: { role: string; label?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border-2 px-2.5 py-1 text-meta font-bold',
        roleBadgeClass(role),
      )}
    >
      {label ?? roleTheme(role).label}
    </span>
  );
}

export type StatusTone = 'live' | 'lock' | 'warn' | 'neutral';

const TONE_CLASS: Record<StatusTone, string> = {
  live: 'bg-accent-live-soft',
  lock: 'bg-accent-lock-soft',
  warn: 'bg-accent-warn-soft',
  neutral: 'bg-surface-panel',
};

const TONE_DOT: Record<StatusTone, string> = {
  live: 'bg-accent-live',
  lock: 'bg-accent-lock',
  warn: 'bg-accent-warn',
  neutral: 'bg-text-secondary',
};

/**
 * 狀態膠囊：淡底 + 主文字 + 8px 色點。
 * 顏色不是唯一線索（色點與文字同時存在），淡底上的文字維持 --text-primary 以通過 AA。
 */
export function StatusPill({
  tone = 'neutral',
  children,
  className,
  surface = 'tone',
  size = 'meta',
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
  /**
   * 底色：tone 用語意淡底（預設）、elevated 用白底。
   * 放在淺色角色色帶上時用 elevated，避免語意淡底疊色後對比不足。
   */
  surface?: 'tone' | 'elevated';
  /** 字級；預設 meta（12px），首頁等寬鬆情境傳 label（14px） */
  size?: 'meta' | 'label';
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold text-text-primary',
        size === 'label' ? 'text-landing-label' : 'text-meta',
        surface === 'elevated' ? 'bg-surface-elevated' : TONE_CLASS[tone],
        className,
      )}
    >
      <span className={cx('h-2 w-2 shrink-0 rounded-full', TONE_DOT[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

/** 未讀數 */
export function CountBadge({ count, label = '則未讀' }: { count: number; label?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className="inline-flex min-w-6 items-center justify-center rounded-full bg-accent-warn px-1.5 text-meta font-bold text-on-accent"
      aria-label={`${count} ${label}`}
    >
      {count}
    </span>
  );
}
