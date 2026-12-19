import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { RoleGuard } from '../components/RoleGuard.js';
import { RoleShell } from '../components/RoleShell.js';
import { LandingPage } from '../pages/LandingPage.js';

function authValue(role: UserRole | null, loading = false): AuthContextValue {
  return {
    user: role
      ? {
          id: `user-${role}`,
          orgId: 'org-1',
          email: `${role}@example.tw`,
          displayName: `${role} 使用者`,
          role,
        }
      : null,
    org: null,
    loading,
    error: null,
    refresh: async () => {},
    logout: vi.fn(),
  };
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
}

describe('role-gated workspace', () => {
  it('renders the role shell navigation for teachers', async () => {
    render(
      <MemoryRouter initialEntries={['/teacher']}>
        <AuthContext.Provider value={authValue('teacher')}>
          <RoleShell>
            <span>teacher workspace</span>
          </RoleShell>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('teacher workspace')).toBeInTheDocument();
    // R1 Icon Rail：四個導覽項目（視覺規格 §2.7；Rail 與 Tab Bar 兩處共用同一資料表）
    expect(screen.getAllByRole('link', { name: '首頁' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '進班交流' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '內容生態' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '班級管理' }).length).toBeGreaterThan(0);
    // 帳號選單（登出在選單內）
    fireEvent.click(
      screen.getByRole('button', { name: /個人帳號管理與身分切換/ }),
    );
    expect(screen.getByRole('menuitem', { name: '登出' })).toBeInTheDocument();
  });

  it('shows a verification state while auth is loading', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={authValue(null, true)}>
          <RoleGuard allowedRoles={['teacher']}>
            <span>teacher workspace</span>
          </RoleGuard>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('正在驗證您的身分…')).toBeInTheDocument();
  });

  it('redirects an unauthenticated visitor to login with returnTo', async () => {
    render(
      <MemoryRouter initialEntries={['/teacher']}>
        <AuthContext.Provider value={authValue(null)}>
          <Routes>
            <Route path="/login" element={<LocationProbe />} />
            <Route
              path="/teacher"
              element={
                <RoleGuard allowedRoles={['teacher']}>
                  <span>teacher workspace</span>
                </RoleGuard>
              }
            />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('location')).toHaveTextContent('/login?returnTo=%2Fteacher');
  });

  it('redirects a signed-in user who lacks the role to their home workspace', async () => {
    render(
      <MemoryRouter initialEntries={['/teacher']}>
        <AuthContext.Provider value={authValue('student')}>
          <Routes>
            <Route path="/school" element={<span>school workspace</span>} />
            <Route path="/student" element={<span>student workspace</span>} />
            <Route
              path="/teacher"
              element={
                <RoleGuard allowedRoles={['teacher']}>
                  <span>teacher workspace</span>
                </RoleGuard>
              }
            />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('student workspace')).toBeInTheDocument();
  });

  it('renders public entry points on the landing page', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider
          value={{ user: null, org: null, loading: false, refresh: async () => undefined, logout: () => undefined }}
        >
          <LandingPage />
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: '教師登入' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '學生登入' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '家長登入' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '學校行政' })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: '免登入進班' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '課堂代碼' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '進班' })).toBeInTheDocument();
    // R1 首頁主標（E2E 錨點）
    expect(
      screen.getByRole('heading', { name: 'One World, One Classroom' }),
    ).toBeInTheDocument();
  });

  it('redirects authenticated visitors from landing to their workspace', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthContext.Provider
          value={{
            user: { id: 'u1', orgId: 'o1', email: 't@edu.tw', displayName: '老師', role: 'teacher' },
            org: null,
            loading: false,
            refresh: async () => undefined,
            logout: () => undefined,
          }}
        >
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/teacher" element={<span>teacher workspace</span>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('teacher workspace')).toBeInTheDocument();
  });
});
