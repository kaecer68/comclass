import type { ReactNode } from 'react';
import { CircleX, Loader, RotateCcw } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { cx } from './cx.js';

/**
 * 空狀態（視覺規格 §3.6）：
 * L1 中性圖示 + 標題 + 一行說明（為什麼空 + 下一步）+ 最多 2 個按鈕。
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-card border border-border-subtle bg-surface-elevated p-5">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-tile bg-surface-panel text-text-secondary">
        {icon ?? <AppIcon icon={Loader} className="h-7 w-7" />}
      </span>
      <div className="min-w-0">
        <p className="text-title font-bold text-text-primary">{title}</p>
        <p className="text-body text-text-secondary">{description}</p>
      </div>
      {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

/** 載入骨架：3 列 + aria-busy + .sr-only「載入中」 */
export function Skeleton({ rows = 3, label = '載入中' }: { rows?: number; label?: string }) {
  return (
    <div className="grid gap-2" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="h-16 rounded-tile bg-surface-panel"
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

/** 錯誤狀態：role="alert" + 重試鈕 */
export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex min-w-0 flex-wrap items-center gap-3 rounded-card border border-border-subtle border-l-4 border-l-accent-warn bg-surface-elevated p-4"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-tile bg-accent-warn-soft text-accent-warn">
        <AppIcon icon={CircleX} className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-title font-bold text-text-primary">{title}</p>
        <p className="text-body text-text-secondary">{message}</p>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className={cx(
            'inline-flex min-h-12 items-center gap-2 rounded-control border border-border-control px-5 text-title font-semibold text-text-primary focus-ring',
          )}
        >
          <AppIcon icon={RotateCcw} className="h-5 w-5" />
          重試
        </button>
      ) : null}
    </div>
  );
}
