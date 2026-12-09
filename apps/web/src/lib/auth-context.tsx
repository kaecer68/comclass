import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AuthMeResponse, UserRole } from '@comclass/contracts';
import { apiClient, clearToken, getErrorMessage, getToken } from './api-client.js';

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

export interface AuthContextValue {
  user: AuthMeResponse['user'] | null;
  org: AuthMeResponse['org'] | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthMeResponse['user'] | null>(null);
  const [org, setOrg] = useState<AuthMeResponse['org'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setOrg(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    try {
      const current = await apiClient.getMe();
      setUser(current.user);
      setOrg(current.org);
      setError(null);
    } catch (caught) {
      clearToken();
      setUser(null);
      setOrg(null);
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
    setOrg(null);
    setError(null);
  }, []);

  const value = useMemo(
    () => ({ user, org, loading, error, refresh, logout }),
    [user, org, loading, error, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth 必須在 AuthProvider 內使用');
  return value;
}
