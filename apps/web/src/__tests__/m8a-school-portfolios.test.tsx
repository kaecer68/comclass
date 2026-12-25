import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { SchoolPortfolioOverview, UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { SchoolPortfoliosPage } from '../pages/school/SchoolPortfoliosPage.js';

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
  } as unknown as Response);
}

function withAuth(role: UserRole, node: ReactNode) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

const overview: SchoolPortfolioOverview = {
  totals: { draft: 4, teacherApproved: 2, published: 5 },
  sessions: [
    {
      sessionId: 'session-1',
      lessonTitle: '潮間帶觀察',
      courseName: '一年甲班',
      endedAt: '2026-12-15T01:50:00.000Z',
      draftCount: 3,
      teacherApprovedCount: 1,
      publishedCount: 2,
      pendingReviewCount: 4,
    },
    {
      sessionId: 'session-2',
      lessonTitle: '光的折射',
      courseName: null,
      endedAt: null,
      draftCount: 1,
      teacherApprovedCount: 1,
      publishedCount: 3,
      pendingReviewCount: 2,
    },
  ],
};

describe('M8A 學校學習歷程治理頁', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('顯示狀態統計、課堂待審清單與教師審核頁連結', async () => {
    setToken('admin-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/admin/portfolios/overview')) return json(overview);
        if (url.includes('/me/module-flags')) {
          return json({ defaultModuleFlags: {}, courseModuleFlags: null, effectiveModuleFlags: {} });
        }
        return json({});
      }),
    );

    render(withAuth('org_admin', <SchoolPortfoliosPage />));

    expect(await screen.findByRole('heading', { name: '學習歷程治理' })).toBeInTheDocument();
    const stats = screen.getByRole('group', { name: '歷程狀態統計' });
    expect(within(stats).getByText('草稿')).toBeInTheDocument();
    expect(within(stats).getByText('4')).toBeInTheDocument();
    expect(within(stats).getByText('已核准待發布')).toBeInTheDocument();
    expect(within(stats).getByText('2')).toBeInTheDocument();
    expect(within(stats).getByText('已發布')).toBeInTheDocument();
    expect(within(stats).getByText('5')).toBeInTheDocument();

    const list = screen.getByRole('region', { name: '課堂清單' });
    expect(within(list).getByText('潮間帶觀察')).toBeInTheDocument();
    expect(within(list).getByText(/一年甲班/)).toBeInTheDocument();
    expect(within(list).getByText('光的折射')).toBeInTheDocument();
    expect(within(list).getByText(/未綁定班級/)).toBeInTheDocument();
    expect(within(list).getByText('4 件')).toBeInTheDocument();
    expect(within(list).getByText('2 件')).toBeInTheDocument();

    const link = screen.getByRole('link', { name: '前往學習歷程審核' });
    expect(link).toHaveAttribute('href', '/teacher/portfolios');
  });

  it('沒有課堂歷程時顯示空狀態', async () => {
    setToken('admin-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/admin/portfolios/overview')) {
          return json({ totals: { draft: 0, teacherApproved: 0, published: 0 }, sessions: [] });
        }
        return json({});
      }),
    );

    render(withAuth('org_admin', <SchoolPortfoliosPage />));

    expect(await screen.findByText('尚無課堂學習歷程')).toBeInTheDocument();
  });
});
