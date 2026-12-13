import { useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Button } from '@comclass/ui';

export interface SessionTabPanel {
  /** 分區識別碼 */
  id: string;
  /** 分頁標籤文字 */
  label: string;
  /** 分區說明：顯示在分頁列下方，讓教師知道現在在哪、下一步去哪裡 */
  hint?: string;
  /** 狀態徽章，例如待協助人數 */
  badge?: string;
  /** 分區內容。所有分區都會掛載，切換分區不會重置表單或中斷音視訊連線。 */
  content: ReactNode;
}

export interface SessionTabsProps {
  /** 所有分區 */
  panels: SessionTabPanel[];
  /** 目前所在分區 */
  activeTabId: string;
  /** 切換分區 */
  onTabChange: (id: string) => void;
  /** 分頁列的無障礙名稱 */
  label?: string;
}

const TAB_ID_PREFIX = 'session-tab';
const PANEL_ID_PREFIX = 'session-tabpanel';

/**
 * 課堂分區列：桌面與手機共用同一組分頁。
 *
 * - 所有分區內容都會掛載，只用 `hidden` 屬性切換顯示，
 *   因此切換分區不會重置表單，也不會卸載音視訊連線。
 * - 手機寬度不足時分頁列在容器內水平捲動，不會撐破頁面寬度。
 * - 分頁列支援左右方向鍵、Home、End 鍵切換分區。
 */
export function SessionTabs({
  panels,
  activeTabId,
  onTabChange,
  label = '課堂分區',
}: SessionTabsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const activePanel = panels.find((panel) => panel.id === activeTabId);

  function focusTab(index: number) {
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons?.[index]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = panels.findIndex((panel) => panel.id === activeTabId);
    if (current < 0 || panels.length === 0) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (current + 1) % panels.length;
    if (event.key === 'ArrowLeft') next = (current - 1 + panels.length) % panels.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = panels.length - 1;
    const target = next < 0 ? undefined : panels[next];
    if (!target) return;
    // 避免事件冒泡到課堂的快捷鍵（左右鍵會切換積木）。
    event.preventDefault();
    event.stopPropagation();
    onTabChange(target.id);
    focusTab(next);
  }

  return (
    <div className="grid gap-3">
      <div className="min-w-0">
        <div className="min-w-0 overflow-x-auto">
          <div
            ref={listRef}
            role="tablist"
            aria-label={label}
            onKeyDown={onKeyDown}
            className="flex w-max min-w-full gap-2"
          >
            {panels.map((panel) => {
              const active = panel.id === activeTabId;
              return (
                <Button
                  key={panel.id}
                  role="tab"
                  id={`${TAB_ID_PREFIX}-${panel.id}`}
                  aria-selected={active}
                  aria-controls={`${PANEL_ID_PREFIX}-${panel.id}`}
                  tabIndex={active ? 0 : -1}
                  variant={active ? 'primary' : 'ghost'}
                  className="shrink-0"
                  onClick={() => onTabChange(panel.id)}
                >
                  <span>{panel.label}</span>
                  {panel.badge ? (
                    <span className="rounded-full bg-surface-panel px-2 py-0.5 text-sm font-bold text-text-primary">
                      {panel.badge}
                    </span>
                  ) : null}
                </Button>
              );
            })}
          </div>
        </div>
        {activePanel?.hint ? (
          <p className="mt-2 text-sm text-text-secondary">{activePanel.hint}</p>
        ) : null}
      </div>

      {panels.map((panel) => (
        <section
          key={panel.id}
          role="tabpanel"
          id={`${PANEL_ID_PREFIX}-${panel.id}`}
          aria-labelledby={`${TAB_ID_PREFIX}-${panel.id}`}
          hidden={panel.id !== activeTabId}
          tabIndex={0}
          className="min-w-0"
        >
          {panel.content}
        </section>
      ))}
    </div>
  );
}
