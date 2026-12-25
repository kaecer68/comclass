import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { SystemCapabilitiesSchema } from '@comclass/contracts';
import type { SystemCapabilities } from '@comclass/contracts';
import {
  DEFAULT_SYSTEM_CAPABILITIES,
  SYSTEM_CAPABILITIES_URL,
} from '../../lib/system-capabilities.js';

/**
 * 系統能力 context。Provider 之外的渲染（如單元測試）使用 fail-open 預設，
 * 語意與 fetch 失敗一致：不隱藏任何功能。
 */
const SystemCapabilitiesContext = createContext<SystemCapabilities>(
  DEFAULT_SYSTEM_CAPABILITIES,
);

export type SystemCapabilityKey =
  | 'learnHub'
  | 'aiTutor'
  | 'crossSchoolBridge'
  | 'fieldGuestStream';

/** 目前部署的系統能力（app 載入時取一次） */
export function useSystemCapabilities(): SystemCapabilities {
  return useContext(SystemCapabilitiesContext);
}

/**
 * 系統能力提供者（ADR-026 P1b）：app 載入時對
 * GET /api/v1/system/capabilities 發一次公開請求（無登入權杖）。
 *
 * 與 ModuleFlagsProvider 分離的理由：模組開關是「登入者／學校層級」且
 * 需要權杖；系統能力是「部署層級」且公開唯讀，生命週期與快取語意不同。
 *
 * fetch 失敗或 payload 不符合契約時 fail-open（全部 true）並 console.warn，
 * 避免端點異常導致功能被隱藏。
 */
export function SystemCapabilitiesProvider({ children }: { children: ReactNode }) {
  const [capabilities, setCapabilities] = useState<SystemCapabilities>(
    DEFAULT_SYSTEM_CAPABILITIES,
  );

  useEffect(() => {
    let active = true;
    void fetch(SYSTEM_CAPABILITIES_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((payload: unknown) => {
        const parsed = SystemCapabilitiesSchema.safeParse(payload);
        if (!parsed.success) throw new Error('capabilities payload 不符合契約');
        if (active) setCapabilities(parsed.data);
      })
      .catch((error: unknown) => {
        console.warn('system capabilities 取得失敗，fail-open 維持全部可用', error);
      });
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(() => capabilities, [capabilities]);
  return (
    <SystemCapabilitiesContext.Provider value={value}>
      {children}
    </SystemCapabilitiesContext.Provider>
  );
}

/**
 * 系統能力閘門（gating 範圍僅限導覽入口）：能力關閉時「不渲染子層」，
 * DOM 裡不得存在（與 ModuleGate 同款語義）。不刪除路由與頁面，深連結行為不變。
 */
export function SystemCapabilityGate({
  flag,
  children,
}: {
  flag: SystemCapabilityKey;
  children: ReactNode;
}) {
  const capabilities = useSystemCapabilities();
  if (!capabilities[flag]) return null;
  return <>{children}</>;
}
