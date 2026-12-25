import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark';

const STORAGE_KEY = 'comclass.theme';

/**
 * 讀取使用者的手動主題偏好。
 *
 * 依 docs/design/2026-12-15-ui-ux-ssot.md §2.2：
 * 未登入首頁與一般網頁區預設永遠為淺色（不跟隨系統自動切深色），
 * 只有使用者明確切換後才套用深色護眼模式。
 */
export function readThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyThemePreference(mode: ThemePreference): void {
  if (typeof document === 'undefined') return;
  if (mode === 'dark') {
    document.documentElement.dataset.theme = 'dark';
  } else {
    delete document.documentElement.dataset.theme;
  }
}

export function persistThemePreference(mode: ThemePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // 隱私瀏覽模式可能阻擋寫入 localStorage，忽略即可
  }
}

export function useThemePreference() {
  const [theme, setThemeState] = useState<ThemePreference>(() => readThemePreference());

  useEffect(() => {
    applyThemePreference(theme);
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    persistThemePreference(next);
    applyThemePreference(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next: ThemePreference = current === 'dark' ? 'light' : 'dark';
      persistThemePreference(next);
      applyThemePreference(next);
      return next;
    });
  }, []);

  return { theme, setTheme, toggleTheme };
}
