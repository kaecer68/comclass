import { useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { MoreHorizontal, Settings2, X } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { cx } from '../ui/cx.js';
import {
  MAX_PINNED_TOOLS,
  type ClassroomToolContext,
  type ClassroomToolDock,
  type ClassroomToolPlugin,
  type ClassroomToolPreference,
  type ClassroomToolRegistry,
} from './tool-registry.js';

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

function pluginToAction(plugin: ClassroomToolPlugin): DockAction {
  return {
    id: plugin.id,
    label: plugin.label ?? plugin.id,
    ariaLabel: plugin.ariaLabel ?? plugin.label ?? plugin.id,
    icon: plugin.icon ?? Settings2,
    active: Boolean(plugin.active),
    disabled: Boolean(plugin.disabled),
    danger: plugin.danger,
    onClick: plugin.onClick ?? (() => undefined),
  };
}

function dedupeActions(actions: DockAction[]): DockAction[] {
  const seen = new Set<string>();
  return actions.filter((action) => {
    if (seen.has(action.id)) return false;
    seen.add(action.id);
    return true;
  });
}

/**
 * 線上教室底部居中的圓形 Meet Dock（R2 視覺規格 §4.1）。
 * 桌機／平板橫向單列排列；手機只留高頻鈕＋「更多」展開，絕不水平溢位。
 *
 * 若提供 ClassroomToolRegistry 與 toolContext，按鈕改由註冊表三層分級驅動：
 * core（核心列，上限 4）、contextual／pinnable（更多與自訂捷徑）、danger（獨立隔離）。
 * 未提供 registry 時沿用 primaryActions／secondaryActions，維持向後相容。
 */
export function OnlineClassroomDock({
  primaryActions = [],
  secondaryActions = [],
  hangupAction,
  drawerOpen = false,
  registry,
  toolContext,
  onPreferenceChange,
}: {
  primaryActions?: DockAction[];
  secondaryActions?: DockAction[];
  hangupAction?: DockAction;
  /**
   * 右側抽屜是否展開。
   * 展開時（>= 1024px）Dock 置中於左側主視訊舞台，不會橫跨壓在抽屜上。
   */
  drawerOpen?: boolean;
  registry?: ClassroomToolRegistry;
  toolContext?: ClassroomToolContext;
  onPreferenceChange?: (preference: ClassroomToolPreference) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [preference, setPreference] = useState<ClassroomToolPreference>(() =>
    registry ? registry.loadPreference() : { pinnedIds: [], dock: 'bottom' },
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreOpen && !shortcutsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMoreOpen(false);
      setShortcutsOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [moreOpen, shortcutsOpen]);

  const registryDriven = Boolean(registry && toolContext);
  const groups = useMemo(
    () => (registry && toolContext ? registry.resolve(toolContext, preference) : null),
    [registry, toolContext, preference],
  );
  const resolvedPrimary = groups
    ? dedupeActions([...groups.core, ...groups.pinned].map(pluginToAction))
    : primaryActions;
  const primaryIds = new Set(resolvedPrimary.map((action) => action.id));
  const resolvedSecondary = groups
    ? dedupeActions(
        [...groups.contextual, ...groups.pinnable]
          .filter((plugin) => !primaryIds.has(plugin.id))
          .map(pluginToAction),
      )
    : secondaryActions;
  const resolvedDanger = groups
    ? dedupeActions(groups.danger.filter((plugin) => !primaryIds.has(plugin.id)).map(pluginToAction))
    : [];
  const pinCandidates = groups
    ? [...groups.contextual, ...groups.pinnable]
    : [];

  function updatePreference(next: ClassroomToolPreference) {
    if (!registry) return;
    const saved = registry.savePreference(next);
    setPreference(saved);
    void registry.saveRemotePreference(saved);
    onPreferenceChange?.(saved);
  }

  function togglePin(id: string) {
    if (!registry || !toolContext) return;
    updatePreference(registry.togglePin(preference, id, toolContext));
  }

  function setDock(dock: ClassroomToolDock) {
    if (!registry) return;
    updatePreference(registry.setDock(preference, dock));
  }

  const dockPosition = preference.dock === 'right' ? 'right' : 'bottom';

  return (
    <div
      ref={containerRef}
      data-dock={dockPosition}
      className={cx(
        'pointer-events-none fixed z-50 flex flex-col items-center gap-2',
        dockPosition === 'right'
          ? cx(
              'right-2 top-1/2 -translate-y-1/2 items-end',
              drawerOpen && 'lg:right-[21rem] xl:right-[376px]',
            )
          : cx(
              'bottom-2 sm:bottom-3',
              // 抽屜展開時讓出右側抽屜寬度（lg:w-80 / xl:w-[360px]），Dock 置中於主視訊舞台。
              drawerOpen ? 'left-2 right-2 lg:right-[21rem] xl:right-[376px]' : 'inset-x-2',
            ),
      )}
    >
      {shortcutsOpen && registryDriven ? (
        <div
          role="dialog"
          aria-label="自訂捷徑"
          className="pointer-events-auto grid w-[min(92vw,360px)] gap-3 rounded-hero border border-border-subtle bg-surface-glass-strong p-3 shadow-overlay backdrop-blur-[20px]"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-title font-bold text-text-primary">自訂捷徑</h2>
            <button
              type="button"
              aria-label="關閉自訂捷徑"
              onClick={() => setShortcutsOpen(false)}
              className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-panel text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            >
              <AppIcon icon={X} className="h-5 w-5" />
            </button>
          </div>
          <p className="text-meta text-text-secondary">
            可釘選 {MAX_PINNED_TOOLS} 顆常用工具（目前 {preference.pinnedIds.length}/{MAX_PINNED_TOOLS}）。
          </p>
          <div role="group" aria-label="常用工具釘選" className="grid gap-2">
            {pinCandidates.map((plugin) => {
              const pinned = preference.pinnedIds.includes(plugin.id);
              const full = !pinned && preference.pinnedIds.length >= MAX_PINNED_TOOLS;
              return (
                <button
                  key={plugin.id}
                  type="button"
                  aria-label={`${pinned ? '取消釘選' : '釘選'}${plugin.label ?? plugin.id}`}
                  aria-pressed={pinned}
                  disabled={full}
                  onClick={() => togglePin(plugin.id)}
                  className={cx(
                    'inline-flex min-h-12 items-center justify-between gap-2 rounded-control border border-border-control px-3 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50',
                    pinned
                      ? 'bg-role-teacher text-on-accent'
                      : 'bg-surface-panel text-text-primary',
                  )}
                >
                  <span>{plugin.label ?? plugin.id}</span>
                  <span className="text-meta">{pinned ? '已釘選' : full ? '已滿' : '釘選'}</span>
                </button>
              );
            })}
          </div>
          <div role="group" aria-label="Dock 停靠位置" className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-label="底部停靠"
              aria-pressed={preference.dock === 'bottom'}
              onClick={() => setDock('bottom')}
              className={cx(
                'min-h-12 rounded-control border border-border-control px-3 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                preference.dock === 'bottom'
                  ? 'bg-role-teacher text-on-accent'
                  : 'bg-surface-panel text-text-primary',
              )}
            >
              底部停靠
            </button>
            <button
              type="button"
              aria-label="右側停靠"
              aria-pressed={preference.dock === 'right'}
              onClick={() => setDock('right')}
              className={cx(
                'min-h-12 rounded-control border border-border-control px-3 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                preference.dock === 'right'
                  ? 'bg-role-teacher text-on-accent'
                  : 'bg-surface-panel text-text-primary',
              )}
            >
              右側停靠
            </button>
          </div>
        </div>
      ) : null}

      {moreOpen ? (
        <div
          role="group"
          aria-label="更多課堂控制"
          className="pointer-events-auto grid w-full max-w-[360px] grid-cols-4 justify-items-center gap-2 rounded-hero border border-border-subtle bg-surface-glass-strong p-3 shadow-overlay backdrop-blur-[20px]"
        >
          {resolvedSecondary.map((action) => (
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

      {resolvedDanger.length > 0 ? (
        <div
          role="group"
          aria-label="高風險課堂控制"
          className="pointer-events-auto flex items-center gap-2 rounded-full border border-accent-warn bg-surface-glass-strong p-1.5 shadow-overlay backdrop-blur-[20px]"
        >
          {resolvedDanger.map((action) => (
            <DockButton key={action.id} action={action} />
          ))}
        </div>
      ) : null}

      <div
        role="toolbar"
        aria-label="線上教室控制列"
        className={cx(
          'pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-border-subtle bg-surface-glass-strong p-1.5 shadow-overlay backdrop-blur-[20px] sm:gap-2 sm:px-3 sm:py-2',
          dockPosition === 'right' && 'flex-col',
        )}
      >
        {resolvedPrimary.map((action) => (
          <DockButton key={action.id} action={action} />
        ))}
        {registryDriven ? (
          <button
            type="button"
            aria-label="自訂捷徑"
            aria-expanded={shortcutsOpen}
            onClick={() => {
              setShortcutsOpen((value) => !value);
              setMoreOpen(false);
            }}
            className="inline-flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-full bg-surface-panel text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary sm:h-14 sm:w-14"
          >
            <AppIcon icon={Settings2} className="h-5 w-5" />
            <span className="hidden text-meta leading-tight sm:block">捷徑</span>
            <span className="sr-only sm:hidden">捷徑</span>
          </button>
        ) : null}
        {resolvedSecondary.length > 0 ? (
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
        <span className={cx('hidden items-center gap-1.5 sm:inline-flex', dockPosition === 'right' && 'flex-col')}>
          {resolvedSecondary.map((action) => (
            <DockButton key={action.id} action={action} />
          ))}
        </span>
        {hangupAction ? <DockButton action={hangupAction} /> : null}
      </div>
    </div>
  );
}
