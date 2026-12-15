import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { roleTheme } from '../../lib/role-theme.js';
import type { RoleKey } from '../../lib/role-theme.js';
import { cx } from './cx.js';

export type AppButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';

export interface AppButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AppButtonVariant;
  /** primary 變體的身分色（填色與框線用 base） */
  role?: RoleKey;
  /** 主行動使用 56px 高 */
  size?: 'default' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
  /** icon-only 必須由呼叫端提供 aria-label */
  iconOnly?: boolean;
}

const BASE =
  'inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control px-5 text-title font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50';

/**
 * R1 按鈕（視覺規格 §3.2）。
 * - 每畫面最多一個 primary；其餘用 secondary／outline／ghost
 * - 熱區 >= 48px，loading 時寬度不變動（文案換成「處理中…」）
 */
export const AppButton = forwardRef<HTMLButtonElement, AppButtonProps>(function AppButton(
  {
    variant = 'secondary',
    role = 'teacher',
    size = 'default',
    loading = false,
    icon,
    iconOnly = false,
    className,
    children,
    disabled,
    type = 'button',
    ...props
  },
  ref,
) {
  const theme = roleTheme(role);
  const variants: Record<AppButtonVariant, string> = {
    primary: cx(theme.solid, theme.onSolid),
    secondary: 'bg-surface-panel text-text-primary hover:bg-surface-elevated',
    outline: 'border border-border-control bg-transparent text-text-primary',
    ghost: 'bg-transparent text-text-primary hover:bg-surface-panel',
    danger: 'bg-accent-warn text-on-accent',
  };
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        BASE,
        variants[variant],
        size === 'lg' && 'min-h-14',
        iconOnly && 'px-0',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-disabled={disabled || loading ? true : undefined}
      {...props}
    >
      {icon}
      {iconOnly ? null : <span>{loading ? '處理中…' : children}</span>}
    </button>
  );
});
