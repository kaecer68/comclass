import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { cx } from '../ui/cx.js';

export type CommunitySubtab = 'chat' | 'files' | 'announcements';

export interface ChatSubtabsProps {
  active: CommunitySubtab;
  fileCount: number | null;
  announcementCount: number | null;
  onChange: (tab: CommunitySubtab) => void;
}

const TABS: { key: CommunitySubtab; label: string }[] = [
  { key: 'chat', label: '即時對話' },
  { key: 'files', label: '檔案庫' },
  { key: 'announcements', label: '歷史公告' },
];

/**
 * 社群子頁籤（M8.2 視覺規格 §3.5）：tablist + 方向鍵切換。
 */
export function ChatSubtabs({ active, fileCount, announcementCount, onChange }: ChatSubtabsProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const index = TABS.findIndex((tab) => tab.key === active);
    const next =
      event.key === 'ArrowRight'
        ? TABS[(index + 1) % TABS.length]!
        : TABS[(index - 1 + TABS.length) % TABS.length]!;
    onChange(next.key);
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const targetIndex = TABS.findIndex((tab) => tab.key === next.key);
    buttons?.[targetIndex]?.focus();
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="社群內容分頁"
      onKeyDown={onKeyDown}
      className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 pb-2"
    >
      {TABS.map((tab) => {
        const selected = tab.key === active;
        const count =
          tab.key === 'files' ? fileCount : tab.key === 'announcements' ? announcementCount : null;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`community-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={`community-panel-${tab.key}`}
            onClick={() => onChange(tab.key)}
            className={cx(
              'inline-flex min-h-12 items-center gap-2 rounded-tile px-4 text-body font-bold',
              'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
              selected ? 'bg-surface-elevated text-role-teacher-strong' : 'text-text-secondary',
            )}
          >
            {tab.label}
            {count !== null ? <span className="tabular-nums">（{count}）</span> : null}
          </button>
        );
      })}
      <span className="ml-auto text-meta text-text-secondary">支援長按留言置頂・短效連線授權</span>
    </div>
  );
}
