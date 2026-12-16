import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import {
  ClassroomToolRegistry,
  MAX_CORE_TOOLS,
  MAX_PINNED_TOOLS,
  TOOL_PREFERENCE_STORAGE_KEY,
  mergeToolPreferences,
  type ClassroomToolPlugin,
} from '../components/classroom/tool-registry.js';
import { ClassroomStageSlot } from '../components/classroom/ClassroomStageSlot.js';

function plugin(overrides: Partial<ClassroomToolPlugin> & { id: string }): ClassroomToolPlugin {
  return {
    tier: 'contextual',
    roles: ['lead'],
    deliveryModes: ['online'],
    ...overrides,
  };
}

const plugins: ClassroomToolPlugin[] = [
  ...Array.from({ length: 5 }, (_, index) =>
    plugin({ id: `core-${index + 1}`, tier: 'core', label: `核心 ${index + 1}` }),
  ),
  plugin({ id: 'context-1', label: '情境一' }),
  plugin({ id: 'context-2', label: '情境二' }),
  plugin({ id: 'context-3', label: '情境三' }),
  plugin({ id: 'pin-1', tier: 'pinnable', label: '可釘選一' }),
  plugin({ id: 'danger-1', tier: 'pinnable', danger: true, label: '危險工具' }),
  plugin({ id: 'student-only', roles: ['student'], label: '學生工具' }),
  plugin({ id: 'general-only', deliveryModes: ['general'], label: '一般教室工具' }),
  plugin({ id: 'flagged', moduleFlag: 'peerReview', label: '旗標工具' }),
  plugin({ id: 'context-1', label: '重複工具' }),
];

beforeEach(() => {
  window.localStorage.clear();
});

describe('ClassroomToolRegistry', () => {
  it('角色、deliveryMode 與 module_flags 會過濾插件，並自動依 id 去重', () => {
    const registry = new ClassroomToolRegistry(plugins, { storage: window.localStorage });
    expect(registry.all().filter((item) => item.id === 'context-1')).toHaveLength(1);
    const visible = registry.list({
      role: 'lead',
      deliveryMode: 'online',
      moduleFlags: { peerReview: false },
    });
    expect(visible.map((item) => item.id)).not.toContain('student-only');
    expect(visible.map((item) => item.id)).not.toContain('general-only');
    expect(visible.map((item) => item.id)).not.toContain('flagged');
    const enabled = registry.list({
      role: 'lead',
      deliveryMode: 'online',
      moduleFlags: { peerReview: true },
    });
    expect(enabled.map((item) => item.id)).toContain('flagged');
  });

  it('三層分級：核心列有嚴格上限、高風險獨立隔離', () => {
    const registry = new ClassroomToolRegistry(plugins, { storage: window.localStorage });
    const groups = registry.partition({
      role: 'lead',
      deliveryMode: 'online',
      moduleFlags: { peerReview: true },
    });
    expect(groups.core).toHaveLength(MAX_CORE_TOOLS);
    expect(groups.core.every((item) => item.tier === 'core' && !item.danger)).toBe(true);
    expect(groups.danger.map((item) => item.id)).toEqual(['danger-1']);
    expect(groups.contextual.map((item) => item.id)).toContain('context-1');
    expect(groups.pinnable.map((item) => item.id)).toContain('pin-1');
    expect(groups.danger.every((item) => !groups.core.includes(item))).toBe(true);
  });

  it('個人釘選最多 3 顆、可取消，核心工具不會重複釘選，並持久化到 localStorage', () => {
    const registry = new ClassroomToolRegistry(plugins, { storage: window.localStorage });
    const context = { role: 'lead', deliveryMode: 'online' };
    let preference = registry.loadPreference();
    expect(preference).toEqual({ pinnedIds: [], dock: 'bottom' });
    preference = registry.togglePin(preference, 'context-1', context);
    preference = registry.togglePin(preference, 'context-2', context);
    preference = registry.togglePin(preference, 'pin-1', context);
    expect(preference.pinnedIds).toHaveLength(MAX_PINNED_TOOLS);
    const full = registry.togglePin(preference, 'context-3', context);
    expect(full.pinnedIds).toEqual(preference.pinnedIds);
    const coreAttempt = registry.togglePin(preference, 'core-1', context);
    expect(coreAttempt.pinnedIds).not.toContain('core-1');
    preference = registry.togglePin(preference, 'context-2', context);
    expect(preference.pinnedIds).not.toContain('context-2');
    preference = registry.setDock(preference, 'right');
    const saved = registry.savePreference(preference);
    expect(saved.dock).toBe('right');
    expect(JSON.parse(window.localStorage.getItem(TOOL_PREFERENCE_STORAGE_KEY) ?? '{}')).toMatchObject({
      dock: 'right',
      pinnedIds: ['context-1', 'pin-1'],
    });
    expect(registry.loadPreference()).toEqual(saved);
    const resolved = registry.resolve(context, saved);
    expect(resolved.pinned.map((item) => item.id)).toEqual(['context-1', 'pin-1']);
  });

  it('保留後端偏好同步介面，且 mergeToolPreferences 會正規化釘選上限', async () => {
    const sync = {
      load: vi.fn(async () => ({ pinnedIds: ['pin-1', 'pin-1', 'context-1', 'context-2', 'context-3'], dock: 'right' as const })),
      save: vi.fn(async () => undefined),
    };
    const registry = new ClassroomToolRegistry(plugins, { storage: window.localStorage, sync });
    const remote = await registry.loadRemotePreference();
    const merged = mergeToolPreferences({ dock: 'bottom' }, remote);
    expect(merged.dock).toBe('right');
    expect(merged.pinnedIds).toHaveLength(MAX_PINNED_TOOLS);
    expect(new Set(merged.pinnedIds).size).toBe(merged.pinnedIds.length);
    await registry.saveRemotePreference(merged);
    expect(sync.save).toHaveBeenCalledWith(merged);
  });
});

describe('ClassroomStageSlot', () => {
  it('切換槽位只改 hidden，不卸載槽位內容與狀態', () => {
    function CounterSlot() {
      const [count, setCount] = useState(0);
      return (
        <button type="button" onClick={() => setCount((value) => value + 1)}>
          計數 {count}
        </button>
      );
    }
    function Harness() {
      const [active, setActive] = useState('a');
      return (
        <div>
          <button type="button" onClick={() => setActive((value) => (value === 'a' ? 'b' : 'a'))}>
            切換槽位
          </button>
          <ClassroomStageSlot
            activeId={active}
            slots={[
              { id: 'a', content: <CounterSlot /> },
              { id: 'b', content: <p>第二槽位</p> },
            ]}
          />
        </div>
      );
    }
    const { container } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: '計數 0' }));
    expect(screen.getByRole('button', { name: '計數 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '切換槽位' }));
    const slotA = container.querySelector('[data-stage-slot="a"]') as HTMLElement;
    const slotB = container.querySelector('[data-stage-slot="b"]') as HTMLElement;
    expect(slotA.hidden).toBe(true);
    expect(slotB.hidden).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '切換槽位' }));
    expect(screen.getByRole('button', { name: '計數 1' })).toBeInTheDocument();
  });
});
