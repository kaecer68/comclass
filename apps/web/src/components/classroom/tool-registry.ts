import type { LucideIcon } from 'lucide-react';

export type ClassroomToolTier = 'core' | 'contextual' | 'pinnable';
export type ClassroomToolDock = 'bottom' | 'right';

/** 核心列嚴格上限，避免工具列擁擠。 */
export const MAX_CORE_TOOLS = 4;
/** 個人常用工具最多 3 顆。 */
export const MAX_PINNED_TOOLS = 3;
export const TOOL_PREFERENCE_STORAGE_KEY = 'comclass.classroom.toolPreferences';

export interface ClassroomToolPlugin {
  id: string;
  tier: ClassroomToolTier;
  roles: readonly string[];
  deliveryModes: readonly string[];
  moduleFlag?: string;
  danger?: boolean;
  /** 按鈕目前是否為選中狀態（例如麥克風已開啟）。 */
  active?: boolean;
  /** 按鈕是否停用（例如唯讀回放時）。 */
  disabled?: boolean;
  /** 顯示用資訊；由 Dock 轉成按鈕。 */
  label?: string;
  ariaLabel?: string;
  icon?: LucideIcon;
  onClick?: () => void;
}

export interface ClassroomToolContext {
  role: string;
  deliveryMode: string;
  moduleFlags?: Record<string, boolean>;
}

export interface ClassroomToolPreference {
  pinnedIds: string[];
  dock: ClassroomToolDock;
}

export interface ClassroomToolPreferenceSync {
  load(): Promise<Partial<ClassroomToolPreference> | null>;
  save(preference: ClassroomToolPreference): Promise<void>;
}

export interface ClassroomToolGroups {
  core: ClassroomToolPlugin[];
  contextual: ClassroomToolPlugin[];
  pinnable: ClassroomToolPlugin[];
  danger: ClassroomToolPlugin[];
  pinned: ClassroomToolPlugin[];
}

export type ToolPreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

const DEFAULT_PREFERENCE: ClassroomToolPreference = { pinnedIds: [], dock: 'bottom' };

function normalizePreference(raw: unknown): ClassroomToolPreference {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFERENCE, pinnedIds: [] };
  const record = raw as { pinnedIds?: unknown; dock?: unknown };
  const pinnedIds = Array.isArray(record.pinnedIds)
    ? [...new Set(record.pinnedIds.filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(
        0,
        MAX_PINNED_TOOLS,
      )
    : [];
  return {
    pinnedIds,
    dock: record.dock === 'right' ? 'right' : 'bottom',
  };
}

export function mergeToolPreferences(
  local: Partial<ClassroomToolPreference> | null | undefined,
  remote: Partial<ClassroomToolPreference> | null | undefined,
): ClassroomToolPreference {
  return normalizePreference({ ...(local ?? {}), ...(remote ?? {}) });
}

/**
 * 課堂工具插件註冊表。
 *
 * 三層分級：core（核心列，嚴格上限）、contextual（情境工具）、pinnable（可釘選工具）。
 * danger 工具一律獨立隔離，不進入核心列或個人捷徑。插件以 id 自動去重。
 */
export class ClassroomToolRegistry {
  private readonly plugins: ClassroomToolPlugin[];
  private readonly storage: ToolPreferenceStorage | null;
  private readonly sync: ClassroomToolPreferenceSync | null;

  constructor(
    plugins: readonly ClassroomToolPlugin[],
    options: { storage?: ToolPreferenceStorage | null; sync?: ClassroomToolPreferenceSync | null } = {},
  ) {
    const seen = new Set<string>();
    this.plugins = [];
    for (const plugin of plugins) {
      if (seen.has(plugin.id)) continue;
      seen.add(plugin.id);
      this.plugins.push(plugin);
    }
    this.storage =
      options.storage !== undefined
        ? options.storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    this.sync = options.sync ?? null;
  }

  all(): readonly ClassroomToolPlugin[] {
    return this.plugins;
  }

  find(id: string): ClassroomToolPlugin | undefined {
    return this.plugins.find((plugin) => plugin.id === id);
  }

  isVisible(plugin: ClassroomToolPlugin, context: ClassroomToolContext): boolean {
    if (!plugin.roles.includes(context.role)) return false;
    if (!plugin.deliveryModes.includes(context.deliveryMode)) return false;
    if (plugin.moduleFlag && context.moduleFlags?.[plugin.moduleFlag] !== true) return false;
    return true;
  }

  list(context: ClassroomToolContext): ClassroomToolPlugin[] {
    return this.plugins.filter((plugin) => this.isVisible(plugin, context));
  }

  partition(context: ClassroomToolContext): Omit<ClassroomToolGroups, 'pinned'> {
    const visible = this.list(context);
    return {
      core: visible.filter((plugin) => plugin.tier === 'core' && !plugin.danger).slice(0, MAX_CORE_TOOLS),
      contextual: visible.filter((plugin) => plugin.tier === 'contextual' && !plugin.danger),
      pinnable: visible.filter((plugin) => plugin.tier === 'pinnable' && !plugin.danger),
      danger: visible.filter((plugin) => plugin.danger === true),
    };
  }

  resolve(context: ClassroomToolContext, preference: ClassroomToolPreference): ClassroomToolGroups {
    const normalized = normalizePreference(preference);
    const visible = this.list(context);
    const groups = this.partition(context);
    const pinned: ClassroomToolPlugin[] = [];
    const seen = new Set<string>();
    for (const id of normalized.pinnedIds) {
      if (seen.has(id)) continue;
      const plugin = visible.find((candidate) => candidate.id === id);
      if (!plugin || plugin.danger || plugin.tier === 'core') continue;
      seen.add(id);
      pinned.push(plugin);
    }
    return { ...groups, pinned };
  }

  loadPreference(storage: ToolPreferenceStorage | null = this.storage): ClassroomToolPreference {
    if (!storage) return { ...DEFAULT_PREFERENCE, pinnedIds: [] };
    try {
      const raw = storage.getItem(TOOL_PREFERENCE_STORAGE_KEY);
      return normalizePreference(raw ? JSON.parse(raw) : null);
    } catch {
      return { ...DEFAULT_PREFERENCE, pinnedIds: [] };
    }
  }

  savePreference(
    preference: ClassroomToolPreference,
    storage: ToolPreferenceStorage | null = this.storage,
  ): ClassroomToolPreference {
    const normalized = normalizePreference(preference);
    try {
      storage?.setItem(TOOL_PREFERENCE_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // 無法寫入 localStorage（例如私密模式）時仍保留記憶體偏好。
    }
    return normalized;
  }

  togglePin(
    preference: ClassroomToolPreference,
    id: string,
    context?: ClassroomToolContext,
  ): ClassroomToolPreference {
    const normalized = normalizePreference(preference);
    if (normalized.pinnedIds.includes(id)) {
      return { ...normalized, pinnedIds: normalized.pinnedIds.filter((item) => item !== id) };
    }
    if (normalized.pinnedIds.length >= MAX_PINNED_TOOLS) return normalized;
    const plugin = this.find(id);
    if (!plugin || plugin.danger || plugin.tier === 'core') return normalized;
    if (context && !this.isVisible(plugin, context)) return normalized;
    return { ...normalized, pinnedIds: [...normalized.pinnedIds, id] };
  }

  setDock(preference: ClassroomToolPreference, dock: ClassroomToolDock): ClassroomToolPreference {
    return { ...normalizePreference(preference), dock: dock === 'right' ? 'right' : 'bottom' };
  }

  /** 預留後端偏好同步：之後接上 API 時只需提供 ClassroomToolPreferenceSync。 */
  async loadRemotePreference(): Promise<Partial<ClassroomToolPreference> | null> {
    if (!this.sync) return null;
    try {
      return await this.sync.load();
    } catch {
      return null;
    }
  }

  async saveRemotePreference(preference: ClassroomToolPreference): Promise<void> {
    if (!this.sync) return;
    try {
      await this.sync.save(normalizePreference(preference));
    } catch {
      // 遠端同步失敗不阻斷課堂操作，localStorage 仍保有偏好。
    }
  }
}
