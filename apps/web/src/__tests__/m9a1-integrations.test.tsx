import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { SchoolIntegrationsPage } from '../pages/school/SchoolIntegrationsPage.js';

function authValue(role: UserRole): AuthContextValue {
  return {
    user: {
      id: `user-${role}`,
      orgId: 'org-1',
      email: `${role}@example.tw`,
      displayName: `${role} 使用者`,
      role,
    },
    org: null,
    loading: false,
    error: null,
    refresh: async () => {},
    logout: vi.fn(),
  };
}

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: () => null },
  } as unknown as Response);
}

function withAuth(node: ReactNode) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <AuthContext.Provider value={authValue('org_admin')}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

const OIDC_STATUS = {
  templates: [
    {
      id: 'educloud',
      label: '教育部教育雲',
      issuer: 'https://oidc.tanet.edu.tw',
      scopes: 'openid profile email eduinfo classinfo rolecheck',
      enabled: false,
      claimMapping: {
        subject: 'sub',
        email: 'email',
        name: 'name',
        emailVerified: 'email_verified',
        schoolId: 'eduinfo.schoolid',
        titles: 'eduinfo.titles',
        classInfo: 'classinfo',
      },
    },
    {
      id: 'google',
      label: 'Google',
      issuer: 'https://accounts.google.com',
      scopes: 'openid email profile',
      enabled: false,
      claimMapping: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified' },
    },
  ],
  configuredProviders: [],
  defaultRole: 'student',
  allowedEmailDomains: [],
  claimMappingOverride: null,
};

const COURSE = {
  id: 'course-1',
  name: '701 班',
  subject: '自然科學',
  gradeBand: '國中',
  academicTerm: '2026-1',
  enrollCode: 'ABC123',
  createdBy: 'user-org_admin',
  archivedAt: null,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
};

const PREVIEW = {
  detectedColumns: ['班級', '姓名', '帳號/Email'],
  mapping: { className: '班級', name: '姓名', email: '帳號/Email' },
  totalRows: 1,
  validRows: 1,
  warnings: [],
  estimatedNewUsers: 1,
  estimatedUpdatedUsers: 0,
  estimatedNewCourses: 1,
  estimatedNewEnrollments: 1,
  courses: ['701 班'],
  encodingUsed: 'utf-8',
};

const APPLY = { ...PREVIEW, createdUsers: 1, updatedUsers: 0, createdCourses: 1, createdEnrollments: 1 };

describe('M9A-1 學校外部系統整合頁', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  function mockFetch(options: { onCreateEndpoint?: (body: Record<string, unknown>) => void } = {}) {
    const urls: string[] = [];
    const createdEndpoints: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      const method = init?.method ?? 'GET';
      if (url.includes('/integrations/oidc/status')) return json(OIDC_STATUS);
      if (url.includes('/integrations/endpoints') && method === 'GET') return json({ endpoints: createdEndpoints });
      if (url.includes('/integrations/endpoints') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        options.onCreateEndpoint?.(body);
        const created = {
          id: 'ep-1',
          orgId: 'org-1',
          kind: body.kind,
          name: body.name,
          config: body.config,
          hasCredentials: Boolean(body.credentials),
          enabled: true,
          purgeAfterArchive: false,
          createdBy: 'user-org_admin',
          createdAt: '2026-12-18T00:00:00.000Z',
          updatedAt: '2026-12-18T00:00:00.000Z',
        };
        createdEndpoints.push(created);
        return json(created, 201);
      }
      if (url.includes('/integrations/deliveries')) return json({ logs: [] });
      if (url.endsWith('/api/v1/courses')) return json([COURSE]);
      if (url.includes('/integrations/roster/preview')) return json(PREVIEW);
      if (url.includes('/integrations/roster/apply')) return json(APPLY);
      if (url.includes('/grades/export')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          blob: async () => new Blob(['\uFEFF座號,姓名\r\n1,王小明\r\n'], { type: 'text/csv' }),
          headers: { get: () => 'attachment; filename="grades-quanyi-course-1.csv"' },
        } as unknown as Response);
      }
      return json({});
    });
    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, urls };
  }

  it('四個分頁可切換，OIDC 顯示教育雲範本且不顯示 Secret', async () => {
    setToken('admin-token');
    mockFetch();
    render(withAuth(<SchoolIntegrationsPage />));
    expect(await screen.findByText('教育部教育雲')).toBeInTheDocument();
    expect(screen.getByText(/不顯示任何密鑰/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '校務名冊與成績' }));
    expect(await screen.findByText('智慧名冊匯入')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '學習紀錄（xAPI／PADS）' }));
    expect(await screen.findByText('xAPI LRS 端點')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '校本儲存歸檔（BYOS）' }));
    expect(await screen.findByText('BYOS 端點設定')).toBeInTheDocument();
    expect(screen.getByText(/Google Drive／OneDrive 將於下一切片/)).toBeInTheDocument();
  });

  it('名冊可預覽後套用，成績匯出呼叫正確端點', async () => {
    setToken('admin-token');
    const { urls } = mockFetch();
    const createObjectURL = vi.fn(() => 'blob:mock');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(withAuth(<SchoolIntegrationsPage />));
    await screen.findByText('教育部教育雲');
    fireEvent.click(screen.getByRole('tab', { name: '校務名冊與成績' }));
    fireEvent.change(screen.getByLabelText(/或貼上名冊/), {
      target: { value: '班級,姓名,帳號/Email\n701 班,王小明,student@edu.tw' },
    });
    fireEvent.click(screen.getByRole('button', { name: '預覽名冊' }));
    expect(await screen.findByText('預覽結果')).toBeInTheDocument();
    expect(screen.getByText(/有效 1／1 筆/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '確認套用' }));
    await waitFor(() =>
      expect(urls.some((url) => url.includes('/integrations/roster/apply'))).toBe(true),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '下載 UTF-8 BOM CSV' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: '下載 UTF-8 BOM CSV' }));
    await waitFor(() =>
      expect(urls.some((url) => url.includes('/integrations/courses/course-1/grades/export?format=csv&mode=quanyi'))).toBe(true),
    );
    expect(createObjectURL).toHaveBeenCalled();
  });

  it('建立 LRS 端點時憑證明文不留在 DOM，端點只顯示加密狀態', async () => {
    setToken('admin-token');
    const bodies: Array<Record<string, unknown>> = [];
    mockFetch({ onCreateEndpoint: (body) => bodies.push(body) });
    render(withAuth(<SchoolIntegrationsPage />));
    await screen.findByText('教育部教育雲');
    fireEvent.click(screen.getByRole('tab', { name: '學習紀錄（xAPI／PADS）' }));
    fireEvent.change(screen.getByLabelText('端點名稱'), { target: { value: '校內 LRS' } });
    fireEvent.change(screen.getByLabelText('LRS URL'), { target: { value: 'https://lrs.example.edu/xapi' } });
    const tokenInput = screen.getByLabelText(/Bearer Token/);
    expect(tokenInput).toHaveAttribute('type', 'password');
    fireEvent.change(tokenInput, { target: { value: 'super-secret-lrs-token' } });
    fireEvent.click(screen.getByRole('button', { name: '建立 LRS 端點' }));
    await waitFor(() => expect(bodies.length).toBe(1));
    expect((bodies[0]!.credentials as Record<string, string>).bearerToken).toBe('super-secret-lrs-token');
    await waitFor(() => expect((tokenInput as HTMLInputElement).value).toBe(''));
    expect(document.body.textContent ?? '').not.toContain('super-secret-lrs-token');
    expect(document.body.innerHTML).not.toContain('super-secret-lrs-token');
  });
});
