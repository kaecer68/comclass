import { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { MoreHorizontal, X } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';

export interface DockAction {
  id: string;
  label: string;
  ariaLabel: string;
  icon: LucideIcon;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function DockButton({ action }: { action: DockAction }) {
  return (
    <button
      type="button"
      aria-label={action.ariaLabel}
      aria-pressed={action.active}
      disabled={action.disabled}
      onClick={action.onClick}
      className={cx(
        'inline-flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50 sm:h-14 sm:w-14',
        action.danger
          ? 'bg-accent-warn text-on-accent'
          : action.active
            ? 'bg-role-teacher text-on-accent'
            : 'bg-surface-panel text-text-primary hover:bg-surface-elevated',
      )}
    >
      <AppIcon icon={action.icon} className="h-5 w-5" />
      <span className="hidden text-meta leading-tight sm:block">{action.label}</span>
      <span className="sr-only sm:hidden">{action.label}</span>
    </button>
  );
}

/**
 * 線上教室底部居中的圓形 Meet Dock（R2 視覺規格 §4.1）。
 * 桌機／平板橫向單列排列；手機只留高頻鈕＋「更多」展開，絕不水平溢位。
 */
export function OnlineClassroomDock({
  primaryActions,
  secondaryActions,
  hangupAction,
  drawerOpen = false,
}: {
  primaryActions: DockAction[];
  secondaryActions: DockAction[];
  hangupAction?: DockAction;
  /**
   * 右側抽屜是否展開。
   * 展開時（>= 1024px）Dock 置中於左側主視訊舞台，不會橫跨壓在抽屜上。
   */
  drawerOpen?: boolean;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMoreOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  return (
    <div
      ref={containerRef}
      className={cx(
        'pointer-events-none fixed bottom-2 z-50 flex flex-col items-center gap-2 sm:bottom-3',
        // 抽屜展開時讓出右側抽屜寬度（lg:w-80 / xl:w-[360px]），Dock 置中於主視訊舞台。
        drawerOpen ? 'left-2 right-2 lg:right-[21rem] xl:right-[376px]' : 'inset-x-2',
      )}
    >
      {moreOpen ? (
        <div
          role="group"
          aria-label="更多課堂控制"
          className="pointer-events-auto grid w-full max-w-[360px] grid-cols-4 justify-items-center gap-2 rounded-hero border border-border-subtle bg-surface-glass-strong p-3 shadow-overlay backdrop-blur-[20px]"
        >
          {secondaryActions.map((action) => (
            <DockButton
              key={action.id}
              action={{
                ...action,
                onClick: () => {
                  setMoreOpen(false);
                  action.onClick();
                },
              }}
            />
          ))}
        </div>
      ) : null}

      <div
        role="toolbar"
        aria-label="線上教室控制列"
        className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-border-subtle bg-surface-glass-strong p-1.5 shadow-overlay backdrop-blur-[20px] sm:gap-2 sm:px-3 sm:py-2"
      >
        {primaryActions.map((action) => (
          <DockButton key={action.id} action={action} />
        ))}
        {secondaryActions.length > 0 ? (
          <button
            type="button"
            aria-label={moreOpen ? '收合更多控制' : '更多控制'}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((value) => !value)}
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-panel text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary sm:hidden"
          >
            <AppIcon icon={moreOpen ? X : MoreHorizontal} className="h-5 w-5" />
          </button>
        ) : null}
        <span className="hidden items-center gap-1.5 sm:inline-flex">
          {secondaryActions.map((action) => (
            <DockButton key={action.id} action={action} />
          ))}
        </span>
        {hangupAction ? <DockButton action={hangupAction} /> : null}
      </div>
    </div>
  );
}
