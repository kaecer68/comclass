import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { apiClient, getToken } from '../../lib/api-client.js';
import { DEFAULT_MODULE_FLAGS, toModuleFlags } from '../../lib/module-flags.js';
import type { ModuleFlagKey, ModuleFlags } from '../../lib/module-flags.js';

const ModuleFlagsContext = createContext<ModuleFlags | null>(null);
const ModuleFlagsLoadingContext = createContext(false);

/** 取用目前登入者的學習模組開關 */
export function useModuleFlags(): ModuleFlags {
  return useContext(ModuleFlagsContext) ?? DEFAULT_MODULE_FLAGS;
}

/** 模組開關是否仍在載入（旗標尚未確認前不應呼叫受控端點） */
export function useModuleFlagsLoading(): boolean {
  return useContext(ModuleFlagsLoadingContext);
}

/**
 * 載入並提供目前登入者的模組開關。
 * 取不到時使用內建預設（不得預設全開）。
 */
export function ModuleFlagsProvider({ children }: { children: ReactNode }) {
  const outer = useContext(ModuleFlagsContext);
  const [flags, setFlags] = useState<ModuleFlags>(outer ?? DEFAULT_MODULE_FLAGS);
  const [loading, setLoading] = useState(() => !outer && Boolean(getToken()));

  useEffect(() => {
    if (outer) return;
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    let active = true;
    void apiClient
      .getMyModuleFlags(undefined, token)
      .then((response) => {
        if (!active) return;
        setFlags(toModuleFlags(response.effectiveModuleFlags));
      })
      .catch(() => {
        if (active) setFlags(DEFAULT_MODULE_FLAGS);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [outer]);

  const value = useMemo(() => flags, [flags]);
  if (outer) return <>{children}</>;
  return (
    <ModuleFlagsLoadingContext.Provider value={loading}>
      <ModuleFlagsContext.Provider value={value}>{children}</ModuleFlagsContext.Provider>
    </ModuleFlagsLoadingContext.Provider>
  );
}

/**
 * ModuleGate（視覺規格 §5.9）：旗標關閉時「不渲染子層」，DOM 裡不得存在。
 */
export function ModuleGate({
  flag,
  children,
}: {
  flag: ModuleFlagKey;
  children: ReactNode;
}) {
  const flags = useModuleFlags();
  if (!flags[flag]) return null;
  return <>{children}</>;
}
