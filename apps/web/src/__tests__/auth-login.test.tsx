import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, roleHomePath, useAuth } from '../lib/auth-context.js';
import { getToken, setToken } from '../lib/api-client.js';

const teacher = {
  id: 'u1',
  orgId: 'o1',
  email: 'teacher@example.tw',
  displayName: '林老師',
  role: 'teacher' as const,
};

const org = {
  id: 'o1',
  slug: 'example',
  name: '示範學校',
  plan: 'free_edu' as const,
  createdAt: '2026-12-09T00:00:00.000Z',
};

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="role">{auth.user?.role ?? 'none'}</span>
      <span data-testid="loading">{auth.loading ? 'loading' : 'ready'}</span>
      <span data-testid="error">{auth.error ?? 'none'}</span>
      <span data-testid="token">{getToken() ?? 'none'}</span>
      <button
        type="button"
        data-testid="login"
        onClick={() => {
          void auth.login?.({ email: 'teacher@example.tw', password: 'Password123!' }).catch(() => undefined);
        }}
      >
        login
      </button>
    </div>
  );
}

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
  });
}

describe('auth provider login lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('stores the token and refreshes the user after a successful login', async () => {
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/auth/login')) return json({ token: 'login-token', user: teacher });
      if (url.includes('/auth/me')) return json({ user: teacher, org });
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByTestId('login'));

    await waitFor(() => expect(screen.getByTestId('role').textContent).toBe('teacher'));
    expect(getToken()).toBe('login-token');
    expect(screen.getByTestId('token').textContent).toBe('login-token');
    expect(roleHomePath('teacher')).toBe('/teacher');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('clears a stale token when /auth/me fails', async () => {
    setToken('stale-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ error: { code: 'UNAUTHORIZED', message: '登入已失效', requestId: 'r1' } }, 401),
      ),
    );

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('error').textContent).not.toBe('none'));
    expect(getToken()).toBeNull();
    expect(screen.getByTestId('role').textContent).toBe('none');
    expect(screen.getByTestId('token').textContent).toBe('none');
  });

  it('does not store a token when login credentials are rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        if (String(input).includes('/auth/login')) {
          return json({ error: { code: 'UNAUTHORIZED', message: '帳號或密碼錯誤', requestId: 'r2' } }, 401);
        }
        return json({});
      }),
    );

    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByTestId('login'));

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('ready'));
    expect(getToken()).toBeNull();
    expect(screen.getByTestId('role').textContent).toBe('none');
  });
});
