import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, roleHomePath, useAuth } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="role">{auth.user?.role ?? 'none'}</span>
      <span data-testid="loading">{auth.loading ? 'loading' : 'ready'}</span>
    </div>
  );
}

describe('auth context role routing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('maps roles to role workspaces', () => {
    expect(roleHomePath('super_admin')).toBe('/school');
    expect(roleHomePath('org_admin')).toBe('/school');
    expect(roleHomePath('teacher')).toBe('/teacher');
    expect(roleHomePath('student')).toBe('/student');
    expect(roleHomePath('parent')).toBe('/parent');
  });

  it('loads the current user from /auth/me', async () => {
    setToken('test-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          user: {
            id: 'u1',
            orgId: 'o1',
            email: 'teacher@example.tw',
            displayName: '林老師',
            role: 'teacher',
          },
          org: {
            id: 'o1',
            slug: 'example',
            name: '示範學校',
            plan: 'free_edu',
            createdAt: '2026-12-09T00:00:00.000Z',
          },
        }),
      })),
    );

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('role').textContent).toBe('teacher'));
    expect(screen.getByTestId('loading').textContent).toBe('ready');
  });
});
