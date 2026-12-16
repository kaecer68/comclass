import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Circle, LayoutGrid, Lock, Mic, Presentation, Timer, Users, Video } from 'lucide-react';
import { OnlineClassroomDock, type DockAction } from '../components/classroom/OnlineClassroomDock.js';
import {
  ClassroomToolRegistry,
  TOOL_PREFERENCE_STORAGE_KEY,
  type ClassroomToolPlugin,
} from '../components/classroom/tool-registry.js';

function makePlugins(onClick = vi.fn()): ClassroomToolPlugin[] {
  const base = { roles: ['lead'], deliveryModes: ['online'], onClick };
  return [
    { ...base, id: 'mic', tier: 'core', label: '麥克風', ariaLabel: '麥克風', icon: Mic },
    { ...base, id: 'camera', tier: 'core', label: '攝影機', ariaLabel: '攝影機', icon: Video },
    { ...base, id: 'share', tier: 'core', label: '分享', ariaLabel: '分享', icon: Presentation },
    { ...base, id: 'whiteboard', tier: 'core', label: '白板', ariaLabel: '白板', icon: Presentation },
    { ...base, id: 'context-1', tier: 'contextual', label: '情境一', ariaLabel: '情境一', icon: Users },
    { ...base, id: 'context-2', tier: 'contextual', label: '情境二', ariaLabel: '情境二', icon: Lock },
    { ...base, id: 'context-3', tier: 'contextual', label: '情境三', ariaLabel: '情境三', icon: Timer },
    { ...base, id: 'context-4', tier: 'contextual', label: '情境四', ariaLabel: '情境四', icon: LayoutGrid },
    { ...base, id: 'pin-1', tier: 'pinnable', label: '可釘選', ariaLabel: '可釘選', icon: Circle },
  ];
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('OnlineClassroomDock 自訂捷徑與停靠切換', () => {
  it('可由註冊表驅動按鈕、釘選最多 3 顆、切換停靠並以 Esc 收合面板', () => {
    const registry = new ClassroomToolRegistry(makePlugins(), { storage: window.localStorage });
    const { container } = render(
      <OnlineClassroomDock
        registry={registry}
        toolContext={{ role: 'lead', deliveryMode: 'online' }}
      />,
    );
    expect(container.querySelector('[data-dock]')).toHaveAttribute('data-dock', 'bottom');
    expect(screen.getByRole('button', { name: '麥克風' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '自訂捷徑' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '自訂捷徑' }));
    const dialog = screen.getByRole('dialog', { name: '自訂捷徑' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '釘選情境一' }));
    fireEvent.click(screen.getByRole('button', { name: '釘選情境二' }));
    fireEvent.click(screen.getByRole('button', { name: '釘選情境三' }));
    expect(screen.getByRole('button', { name: '釘選情境四' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '取消釘選情境一' })).toHaveAttribute('aria-pressed', 'true');
    const saved = JSON.parse(window.localStorage.getItem(TOOL_PREFERENCE_STORAGE_KEY) ?? '{}');
    expect(saved.pinnedIds).toEqual(['context-1', 'context-2', 'context-3']);

    fireEvent.click(screen.getByRole('button', { name: '右側停靠' }));
    expect(container.querySelector('[data-dock]')).toHaveAttribute('data-dock', 'right');
    expect(JSON.parse(window.localStorage.getItem(TOOL_PREFERENCE_STORAGE_KEY) ?? '{}').dock).toBe('right');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '自訂捷徑' })).toBeNull();
  });

  it('沒有 registry 時仍相容既有 primaryActions／secondaryActions props', () => {
    const onClick = vi.fn();
    const primary: DockAction[] = [
      { id: 'p1', label: '主要', ariaLabel: '主要動作', icon: Mic, onClick },
    ];
    const secondary: DockAction[] = [
      { id: 's1', label: '次要', ariaLabel: '次要動作', icon: Users, onClick },
    ];
    render(<OnlineClassroomDock primaryActions={primary} secondaryActions={secondary} />);
    expect(screen.getByRole('button', { name: '主要動作' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '次要動作' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '自訂捷徑' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '主要動作' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('重新掛載 Dock 時會讀回 localStorage 的釘選與停靠偏好', () => {
    const registry = new ClassroomToolRegistry(makePlugins(), { storage: window.localStorage });
    window.localStorage.setItem(
      TOOL_PREFERENCE_STORAGE_KEY,
      JSON.stringify({ pinnedIds: ['context-1'], dock: 'right' }),
    );
    const { container } = render(
      <OnlineClassroomDock
        registry={registry}
        toolContext={{ role: 'lead', deliveryMode: 'online' }}
      />,
    );
    expect(container.querySelector('[data-dock]')).toHaveAttribute('data-dock', 'right');
    expect(screen.getAllByRole('button', { name: '情境一' })).toHaveLength(1);
  });

  it('註冊表模式會保留 active 與 disabled 狀態（開麥 aria-pressed、唯讀停用）', () => {
    const plugins: ClassroomToolPlugin[] = [
      {
        id: 'mic',
        tier: 'core',
        roles: ['lead'],
        deliveryModes: ['online'],
        label: '麥克風',
        ariaLabel: '麥克風',
        icon: Mic,
        active: true,
      },
      {
        id: 'lock',
        tier: 'contextual',
        roles: ['lead'],
        deliveryModes: ['online'],
        label: '鎖定',
        ariaLabel: '鎖定',
        icon: Lock,
        disabled: true,
      },
    ];
    const registry = new ClassroomToolRegistry(plugins, { storage: window.localStorage });
    render(
      <OnlineClassroomDock
        registry={registry}
        toolContext={{ role: 'lead', deliveryMode: 'online' }}
      />,
    );
    expect(screen.getByRole('button', { name: '麥克風' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '鎖定' })).toBeDisabled();
  });

  it('右側停靠且抽屜展開時會避讓抽屜，選中與未選中文字色 class 互斥', () => {
    const registry = new ClassroomToolRegistry(makePlugins(), { storage: window.localStorage });
    const { container } = render(
      <OnlineClassroomDock
        drawerOpen
        registry={registry}
        toolContext={{ role: 'lead', deliveryMode: 'online' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '自訂捷徑' }));
    fireEvent.click(screen.getByRole('button', { name: '釘選情境一' }));
    fireEvent.click(screen.getByRole('button', { name: '右側停靠' }));
    const dock = container.querySelector('[data-dock]') as HTMLElement;
    expect(dock).toHaveAttribute('data-dock', 'right');
    expect(dock.className).toContain('lg:right-[21rem]');
    expect(dock.className).toContain('xl:right-[376px]');

    const rightButton = screen.getByRole('button', { name: '右側停靠' });
    expect(rightButton.className).toContain('bg-role-teacher');
    expect(rightButton.className).toContain('text-on-accent');
    expect(rightButton.className).not.toContain('text-text-primary');
    const bottomButton = screen.getByRole('button', { name: '底部停靠' });
    expect(bottomButton.className).toContain('bg-surface-panel');
    expect(bottomButton.className).toContain('text-text-primary');
    expect(bottomButton.className).not.toContain('text-on-accent');
    const pinnedButton = screen.getByRole('button', { name: '取消釘選情境一' });
    expect(pinnedButton.className).toContain('text-on-accent');
    expect(pinnedButton.className).not.toContain('text-text-primary');
  });
});
