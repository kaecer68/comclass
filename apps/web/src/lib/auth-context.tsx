import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { AuthMeResponse, AuthResponse, UserRole } from '@comclass/contracts';
import { apiClient, clearToken, getErrorMessage, getToken, setToken } from './api-client.js';

export function roleHomePath(role: UserRole): string {
  switch (role) {
    case 'super_admin':
    case 'org_admin':
      return '/school';
    case 'teacher':
      return '/teacher';
    case 'student':
      return '/student';
    case 'parent':
      return '/parent';
    default:
      return '/login';
  }
}

export interface AuthLoginInput {
  email: string;
  password: string;
}

export interface AuthRegisterInput {
  orgName: string;
  orgSlug: string;
  email: string;
  password: string;
  displayName: string;
}

export interface AuthContextValue {
  user: AuthMeResponse['user'] | null;
  org: AuthMeResponse['org'] | null;
  loading: boolean;
  error?: string | null;
  refresh: () => Promise<void>;
  logout: () => void;
  login?: (input: AuthLoginInput) => Promise<AuthResponse['user']>;
  register?: (input: AuthRegisterInput) => Promise<AuthResponse['user']>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthMeResponse['user'] | null>(null);
  const [org, setOrg] = useState<AuthMeResponse['org'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 用 ref 追蹤是否已有登入身分：refresh 依賴維持 []，
  // 避免 setUser 改變 reference 導致 refresh 重建 → useEffect 重跑 → 無限迴圈狂打 /auth/me
  const hasUserRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      hasUserRef.current = false;
      setUser(null);
      setOrg(null);
      setLoading(false);
      setError(null);
      return;
    }
    // 已有登入身分時靜默重驗：不切回 loading，避免整頁閃爍並保留表單狀態
    const silent = hasUserRef.current;
    if (!silent) setLoading(true);
    try {
      const current = await apiClient.getMe();
      hasUserRef.current = true;
      setUser(current.user);
      setOrg(current.org);
      setError(null);
    } catch (caught) {
      hasUserRef.current = false;
      clearToken();
      setUser(null);
      setOrg(null);
      setError(getErrorMessage(caught));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'comclass.token') {
        void refresh();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  const login = useCallback(
    async (input: AuthLoginInput) => {
      const auth = await apiClient.login(input);
      setToken(auth.token);
      hasUserRef.current = true;
      setUser(auth.user);
      setError(null);
      await refresh();
      return auth.user;
    },
    [refresh],
  );

  const register = useCallback(
    async (input: AuthRegisterInput) => {
      const auth = await apiClient.register(input);
      setToken(auth.token);
      hasUserRef.current = true;
      setUser(auth.user);
      setError(null);
      await refresh();
      return auth.user;
    },
    [refresh],
  );

  const logout = useCallback(() => {
    hasUserRef.current = false;
    clearToken();
    setUser(null);
    setOrg(null);
    setError(null);
  }, []);

  const value = useMemo(
    () => ({ user, org, loading, error, refresh, logout, login, register }),
    [user, org, loading, error, refresh, logout, login, register],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth 必須在 AuthProvider 內使用');
  return value;
}
