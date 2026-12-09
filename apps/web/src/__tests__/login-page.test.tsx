import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import { LoginPage, extractOidcFragment, extractOidcToken } from '../pages/LoginPage.js';
import { getToken } from '../lib/api-client.js';

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <ToastProvider>
        <LoginPage />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('OIDC login page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/login');
  });

  it('extracts a token from the hash fragment without a query string', () => {
    expect(extractOidcToken('#oidc_token=abc.def')).toBe('abc.def');
    expect(extractOidcToken('')).toBeNull();
  });

  it('uses only a safe in-app returnTo from the fragment', () => {
    expect(extractOidcFragment('#oidc_token=abc&returnTo=%2Fsessions%2F1%2Flead')).toEqual({
      token: 'abc',
      returnTo: '/sessions/1/lead',
    });
    expect(extractOidcFragment('#oidc_token=abc&returnTo=%2F%2Fevil.example')).toEqual({
      token: 'abc',
      returnTo: '/lessons/new',
    });
  });

  it('shows only providers returned by the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          providers: [
            { id: 'google', label: 'Google' },
            { id: 'dex', label: 'Dex（本機測試）' },
          ],
        }),
      })),
    );
    renderLogin();
    expect(await screen.findByRole('button', { name: 'Google' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dex（本機測試）' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Microsoft' })).not.toBeInTheDocument();
  });

  it('consumes the fragment token into the existing session store', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ providers: [] }) })));
    window.history.replaceState(null, '', '/login#oidc_token=fragment-token');
    renderLogin();
    await waitFor(() => expect(getToken()).toBe('fragment-token'));
    expect(window.location.hash).toBe('');
  });
});
