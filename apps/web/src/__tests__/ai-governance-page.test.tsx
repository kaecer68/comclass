import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { AiGovernancePage } from '../pages/school/AiGovernancePage.js';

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

const BYOK_KEY = {
  id: '0193b6d1-0000-7000-8000-00000000byok',
  label: '校園共用金鑰',
  fingerprint: 'a1b2c3d4e5f60718',
  status: 'active',
  createdAt: '2026-12-10T00:00:00.000Z',
};

const REGISTRY_ENTRY = {
  id: '0193b6d1-0000-7000-8000-00000000reg1',
  taskKey: 'tutor_socratic',
  provider: 'litellm',
  model: 'MiniMax-M3.1-Flash',
  displayName: 'MiniMax M3.1 Flash',
  minStage: 'junior',
  maxStage: 'high',
  enabled: true,
  approvalStatus: 'approved',
  costTier: 'low',
  notes: null,
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
};

const EMPTY_AUDIT = {
  windowDays: 7,
  summary: {
    total: 0,
    blocked: 0,
    allowed: 0,
    byDecision: {},
    byEventType: {},
  },
  events: [],
};

describe('AI 治理頁', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('org_admin 只看得到 BYOK 金鑰區塊，不會載入任務登錄與稽核', async () => {
    setToken('org-admin-token');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        urls.push(url);
        if (url.includes('/ai/byok')) return json({ keys: [BYOK_KEY] });
        return json({});
      }),
    );

    render(withAuth('org_admin', <AiGovernancePage />));

    expect(await screen.findByText('BYOK 金鑰')).toBeInTheDocument();
    expect(screen.getByText('校園共用金鑰')).toBeInTheDocument();
    expect(screen.queryByText('Task Registry')).toBeNull();
    expect(screen.queryByText('稽核摘要')).toBeNull();
    expect(urls.some((url) => url.includes('/admin/ai/registry'))).toBe(false);
    expect(urls.some((url) => url.includes('/admin/ai/audit'))).toBe(false);
  });

  it('super_admin 看得到 BYOK、任務登錄與稽核摘要三個區塊', async () => {
    setToken('super-admin-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/ai/byok')) return json({ keys: [BYOK_KEY] });
        if (url.includes('/admin/ai/registry')) return json({ entries: [REGISTRY_ENTRY] });
        if (url.includes('/admin/ai/audit')) return json(EMPTY_AUDIT);
        return json({});
      }),
    );

    render(withAuth('super_admin', <AiGovernancePage />));

    expect(await screen.findByText('Task Registry')).toBeInTheDocument();
    expect(screen.getByText('稽核摘要')).toBeInTheDocument();
    expect(await screen.findByText('tutor_socratic')).toBeInTheDocument();
    expect(screen.getByText('國中～高中')).toBeInTheDocument();
  });

  it('新增 BYOK 金鑰後清空輸入，畫面只出現指紋', async () => {
    setToken('super-admin-token');
    const created = {
      id: '0193b6d1-0000-7000-8000-00000000byok2',
      label: '新金鑰',
      fingerprint: 'fedcba9876543210',
      status: 'active',
      createdAt: '2026-12-10T01:00:00.000Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/ai/byok') && init?.method === 'PUT') return json(created, 201);
        if (url.includes('/ai/byok')) return json({ keys: [] });
        if (url.includes('/admin/ai/registry')) return json({ entries: [] });
        if (url.includes('/admin/ai/audit')) return json(EMPTY_AUDIT);
        return json({});
      }),
    );

    render(withAuth('super_admin', <AiGovernancePage />));

    fireEvent.change(screen.getByLabelText('金鑰標籤'), { target: { value: '新金鑰' } });
    fireEvent.change(screen.getByLabelText('金鑰內容'), {
      target: { value: 'sk-secret-value-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: '新增金鑰' }));

    await waitFor(() =>
      expect(screen.getAllByText(/fedcba9876543210/).length).toBeGreaterThan(0),
    );
    expect(screen.getByLabelText('金鑰內容')).toHaveValue('');
    expect(screen.getByLabelText('金鑰標籤')).toHaveValue('');
    expect(document.body.innerHTML).not.toContain('sk-secret-value-123');
  });

  it('稽核沒有資料時顯示空狀態', async () => {
    setToken('super-admin-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/ai/byok')) return json({ keys: [] });
        if (url.includes('/admin/ai/registry')) return json({ entries: [] });
        if (url.includes('/admin/ai/audit')) return json(EMPTY_AUDIT);
        return json({});
      }),
    );

    render(withAuth('super_admin', <AiGovernancePage />));

    expect(await screen.findByText('近 7 天沒有稽核事件。')).toBeInTheDocument();
    expect(screen.getByText('近 7 天沒有任何事件型別紀錄。')).toBeInTheDocument();
  });

  it('稽核有資料時顯示總數、攔截放行與最近事件', async () => {
    setToken('super-admin-token');
    const audit = {
      windowDays: 7,
      summary: {
        total: 3,
        blocked: 1,
        allowed: 1,
        byDecision: { allowed: 1, blocked: 1, flagged: 1 },
        byEventType: { ai_tutor_chat: 3 },
      },
      events: [
        {
          id: '0193b6d1-0000-7000-8000-00000000evt1',
          createdAt: '2026-12-10T02:00:00.000Z',
          eventType: 'ai_tutor_chat',
          taskKey: 'tutor_socratic',
          model: 'MiniMax-M3.1-Flash',
          decision: 'blocked',
          reason: 'precheck:prompt_injection',
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/ai/byok')) return json({ keys: [] });
        if (url.includes('/admin/ai/registry')) return json({ entries: [] });
        if (url.includes('/admin/ai/audit')) return json(audit);
        return json({});
      }),
    );

    render(withAuth('super_admin', <AiGovernancePage />));

    expect(await screen.findByText('precheck:prompt_injection')).toBeInTheDocument();
    expect(screen.getAllByText('ai_tutor_chat').length).toBeGreaterThan(0);
    // 摘要卡：近 7 天 3 筆、攔截 1 筆、放行 1 筆、標記 1 筆
    expect(screen.getByText('近 7 天事件').parentElement?.textContent).toContain('3');
    expect(screen.getByText('攔截', { selector: 'p' }).parentElement?.textContent).toContain('1');
    expect(screen.getByText('放行', { selector: 'p' }).parentElement?.textContent).toContain('1');
    expect(screen.getByText('標記', { selector: 'p' }).parentElement?.textContent).toContain('1');
  });

  it('撤銷金鑰需確認並更新狀態', async () => {
    setToken('super-admin-token');
    let revoked = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/ai/byok') && init?.method === 'DELETE') {
          revoked = true;
          return json({ ...BYOK_KEY, status: 'revoked' });
        }
        if (url.includes('/ai/byok')) return json({ keys: [BYOK_KEY] });
        if (url.includes('/admin/ai/registry')) return json({ entries: [] });
        if (url.includes('/admin/ai/audit')) return json(EMPTY_AUDIT);
        return json({});
      }),
    );
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(withAuth('org_admin', <AiGovernancePage />));

    fireEvent.click(await screen.findByRole('button', { name: '撤銷' }));

    await waitFor(() => expect(revoked).toBe(true));
    expect(await screen.findByText('已失效')).toBeInTheDocument();
  });
});
