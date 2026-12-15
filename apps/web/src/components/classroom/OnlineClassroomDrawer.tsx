import { useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { cx } from '../ui/cx.js';

export interface DrawerTab {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * 線上教室右側單一抽屜（R2 視覺規格 §4.1）。
 * - >= 1024px：配置於舞台右側的固定寬欄（可收合）。
 * - < 1024px：右側滑出覆蓋抽屜，附遮罩與 Esc 關閉。
 */
export function OnlineClassroomDrawer({
  open,
  onClose,
  tabs,
  label = '線上教室側邊抽屜',
}: {
  open: boolean;
  onClose: () => void;
  tabs: DrawerTab[];
  label?: string;
}) {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? '');
  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0];

  if (!open || !activeTab) return null;

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : (index - 1 + tabs.length) % tabs.length;
    const target = tabs[next];
    if (!target) return;
    setActiveId(target.id);
    document.getElementById(`online-drawer-tab-${target.id}`)?.focus();
  }

  const body = (
    <div className="flex h-full min-h-0 flex-col bg-surface-elevated text-text-primary">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle p-2">
        <div role="tablist" aria-label={`${label}分頁`} className="flex min-w-0 flex-1 flex-wrap gap-1">
          {tabs.map((tab, index) => {
            const selected = tab.id === activeTab.id;
            return (
              <button
                key={tab.id}
                id={`online-drawer-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`online-drawer-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveId(tab.id)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
                className={cx(
                  'inline-flex min-h-12 items-center rounded-control px-3 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                  selected
                    ? 'bg-role-teacher-soft text-role-teacher-strong'
                    : 'text-text-secondary hover:bg-surface-panel',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <AppButton
          variant="ghost"
          iconOnly
          aria-label="收合側邊抽屜"
          icon={<AppIcon icon={X} className="h-5 w-5" />}
          onClick={onClose}
        />
      </div>
      <div
        role="tabpanel"
        id={`online-drawer-panel-${activeTab.id}`}
        aria-labelledby={`online-drawer-tab-${activeTab.id}`}
        className="min-h-0 flex-1 overflow-y-auto p-3"
      >
        {activeTab.content}
      </div>
    </div>
  );

  return (
    <>
      {/* 遮罩與抽屜的層級都高於底部 Dock（z-50），展開時不會被 Dock 覆蓋。 */}
      <button
        type="button"
        aria-label="關閉側邊抽屜"
        onClick={onClose}
        className="fixed inset-0 z-[55] bg-overlay-scrim lg:hidden"
      />
      <aside
        aria-label={label}
        className="fixed inset-y-0 right-0 z-[60] w-[min(360px,92vw)] border-l border-border-subtle shadow-overlay lg:static lg:z-auto lg:h-[calc(100dvh-64px)] lg:w-80 lg:shrink-0 lg:shadow-none xl:w-[360px]"
      >
        {body}
      </aside>
    </>
  );
}
