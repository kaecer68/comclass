import type { HTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { roleTheme } from '../../lib/role-theme.js';
import type { RoleKey } from '../../lib/role-theme.js';
import { cn } from './cn.js';
import { cx } from './cx.js';

/**
 * R1 卡片容器（視覺規格 §3.1）。
 * R1 新頁面一律用 Card，不重用既有 GlassPanel（陰影／圓角規格不同）。
 */
export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * flush：取消卡片內建內距，讓頂條／封面貼齊卡片邊緣。
   * 覆寫用的 className 以 tailwind-merge 合併，後者覆蓋前者。
   */
  flush?: boolean;
}

export function Card({ className, flush = false, ...props }: CardProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-card border border-border-subtle bg-surface-elevated shadow-card',
        flush ? undefined : 'p-4 md:p-5',
        className,
      )}
      {...props}
    />
  );
}

/** 區塊標題列：標題在左、可放膠囊或次要按鈕在右 */
export function SectionHeader({
  title,
  action,
  id,
}: {
  title: string;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="text-h2 font-bold text-text-primary">
        {title}
      </h2>
      {action}
    </div>
  );
}

export interface HeroCardProps {
  title: string;
  description: string;
  /** 角標：教師推薦／今日課程／選課旁聽／翻轉小老師 */
  badge?: string;
  badgeNeutral?: boolean;
  /** 角色框線與光暈 */
  role: RoleKey;
  /** 只有當前身分那張有光暈 */
  glow?: boolean;
  illustration?: ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * 對稱主入口卡（視覺規格 §3.1）。
 * 整張卡是按鈕；角標放在標題列右側，不絕對定位（避免 390px 重疊）。
 */
export function HeroCard({
  title,
  description,
  badge,
  badgeNeutral = false,
  role,
  glow = false,
  illustration,
  onClick,
  ariaLabel,
  disabled = false,
}: HeroCardProps) {
  const theme = roleTheme(role);
  const classes = cx(
    'flex min-h-[120px] w-full min-w-0 items-center gap-4 rounded-hero border-2 bg-surface-elevated p-5 text-left',
    theme.frame,
    glow && theme.glow,
    disabled && 'opacity-50',
  );
  const content = (
    <>
      {illustration ? <span className="shrink-0">{illustration}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cx('text-h2 font-bold', theme.strong)}>{title}</span>
          {badge ? (
            <span
              className={cx(
                'rounded-full border-2 px-2.5 py-1 text-meta font-bold',
                badgeNeutral
                  ? 'border-border-subtle bg-surface-panel text-text-secondary'
                  : cx(theme.soft, theme.strong, theme.frame),
              )}
            >
              {badge}
            </span>
          ) : null}
        </span>
        <span className="mt-1 block text-body text-text-secondary">{description}</span>
      </span>
    </>
  );

  if (!onClick) {
    return <div className={classes}>{content}</div>;
  }
  return (
    <button
      type="button"
      className={cx(classes, 'focus-ring')}
      onClick={onClick}
      aria-label={ariaLabel}
      disabled={disabled}
    >
      {content}
    </button>
  );
}

/** 次要入口磚：垂直排列，整塊可點 */
export function Tile({
  title,
  description,
  icon,
  onClick,
  to,
  href,
  ariaLabel,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  onClick?: () => void;
  /** 站內路由（使用 react-router Link，避免整頁重新載入） */
  to?: string;
  href?: string;
  ariaLabel?: string;
}) {
  const classes =
    'flex min-h-24 min-w-0 flex-col items-start gap-1 rounded-tile border border-border-subtle bg-surface-elevated p-3 text-left focus-ring';
  const inner = (
    <>
      {icon ? <span className="shrink-0">{icon}</span> : null}
      <span className="text-title font-bold text-text-primary">{title}</span>
      {description ? (
        <span className="text-meta text-text-secondary">{description}</span>
      ) : null}
    </>
  );
  if (to) {
    return (
      <Link className={classes} to={to} aria-label={ariaLabel ?? title}>
        {inner}
      </Link>
    );
  }
  if (href) {
    return (
      <a className={classes} href={href} aria-label={ariaLabel ?? title}>
        {inner}
      </a>
    );
  }
  return (
    <button type="button" className={classes} onClick={onClick} aria-label={ariaLabel ?? title}>
      {inner}
    </button>
  );
}

/** 清單列：標題 + meta + 右側狀態或動作 */
export function Row({
  title,
  meta,
  trailing,
  onClick,
  ariaLabel,
}: {
  title: string;
  meta?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const classes =
    'flex min-h-16 w-full min-w-0 flex-wrap items-center justify-between gap-3 rounded-tile px-4 py-3 text-left';
  const inner = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-title font-bold text-text-primary">{title}</span>
        {meta ? <span className="block text-meta text-text-secondary">{meta}</span> : null}
      </span>
      {trailing ? <span className="flex shrink-0 items-center gap-2">{trailing}</span> : null}
    </>
  );
  if (!onClick) {
    return <div className={classes}>{inner}</div>;
  }
  return (
    <button type="button" className={cx(classes, 'focus-ring')} onClick={onClick} aria-label={ariaLabel}>
      {inner}
    </button>
  );
}

/** 數據塊：數字 + 標籤 */
export function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="min-w-0">
      <p className="text-num font-bold tabular-nums text-text-primary">{value}</p>
      <p className="text-body text-text-secondary">{label}</p>
    </div>
  );
}

/** 角色色框線的頁面標題卡（6px 左側邊框 + 角色膠囊） */
export function PageTitleCard({
  role,
  badge,
  title,
  description,
  action,
}: {
  role: RoleKey;
  badge: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const theme = roleTheme(role);
  return (
    <div
      className={cx(
        'flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-card border border-border-subtle border-l-4 bg-surface-elevated p-4 shadow-card md:p-5',
        theme.frame,
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cx(
              'inline-flex items-center rounded-full border-2 px-2.5 py-1 text-meta font-bold',
              theme.soft,
              theme.strong,
              theme.frame,
            )}
          >
            {badge}
          </span>
          <h1 className="text-h1 font-bold text-text-primary">{title}</h1>
        </div>
        {description ? (
          <p className="mt-1 text-body text-text-secondary">{description}</p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
