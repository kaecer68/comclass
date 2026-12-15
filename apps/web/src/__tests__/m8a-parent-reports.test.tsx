import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import { EVALUATIVE_TERMS } from '@comclass/contracts';
import type { ParentReportDto, UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { ParentReportsPage } from '../pages/parent/ParentReportsPage.js';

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

const transparency = {
  policyVersion: 'transparency-v1',
  aiDialogueCount: 3,
  guidedCount: 2,
  selfRevisionCount: 1,
  explanations: {
    dialogue: '本堂課與 AI 助教對話 3 次。',
    guided: '其中有 2 次由 AI 引導思考步驟。',
    revision: '你自主修改答案 1 次。',
  },
};

const reportWithTransparency: ParentReportDto = {
  id: 'report-1',
  studentUserId: 'stu-1',
  childDisplayName: '王小明',
  lessonTitle: '潮間帶觀察',
  publishedAt: '2026-12-15T02:00:00.000Z',
  weekTheme: '潮間帶的生物怎麼適應環境',
  inquiryTopics: ['潮汐變化', '寄居蟹的保護'],
  representativeWorks: [
    { kind: 'quiz', title: '潮間帶小測驗', excerpt: '說明退潮時生物的位置' },
    { kind: 'whiteboard_export', title: '全班潮間帶地圖', excerpt: '課堂共同整理的觀察筆記' },
  ],
  growthHighlights: ['完成 2 次課堂作答', '完成 1 則反思記錄'],
  transparency,
};

const reportWithoutTransparency: ParentReportDto = {
  id: 'report-2',
  studentUserId: 'stu-2',
  childDisplayName: '林小美',
  lessonTitle: '光的折射',
  publishedAt: '2026-12-15T02:30:00.000Z',
  weekTheme: '光從空氣進入水裡的變化',
  inquiryTopics: ['折射現象'],
  representativeWorks: [{ kind: 'reflection', title: '折射觀察筆記', excerpt: '記錄筷子在水中的樣子' }],
  growthHighlights: ['完成 1 則反思記錄'],
};

function createServer(options: {
  parentDigest?: boolean;
  children?: Array<{ studentUserId: string; displayName: string }>;
  reportsByStudent?: Record<string, ParentReportDto[]>;
}) {
  const parentDigest = options.parentDigest ?? true;
  const children = options.children ?? [
    { studentUserId: 'stu-1', displayName: '王小明' },
    { studentUserId: 'stu-2', displayName: '林小美' },
  ];
  const reportsByStudent = options.reportsByStudent ?? {
    'stu-1': [reportWithTransparency],
    'stu-2': [reportWithoutTransparency],
  };
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    calls.push(`${path}${parsed.search}`);
    if (path === '/api/v1/me/module-flags') {
      return json({
        defaultModuleFlags: {},
        courseModuleFlags: null,
        effectiveModuleFlags: { parent_digest: parentDigest },
      });
    }
    if (path === '/api/v1/parent/overview') {
      return json({
        children: children.map((child) => ({
          studentUserId: child.studentUserId,
          displayName: child.displayName,
          courses: [],
          recentSessions: [],
        })),
      });
    }
    if (path === '/api/v1/parent/reports') {
      const studentUserId = parsed.searchParams.get('studentUserId') ?? '';
      return json({ enabled: parentDigest, items: reportsByStudent[studentUserId] ?? [] });
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });
  return { fetchMock, calls };
}

function expectNoEvaluativeTerms() {
  const text = document.body.textContent ?? '';
  for (const term of EVALUATIVE_TERMS) {
    expect(text, `頁面不得出現評價性詞彙「${term}」`).not.toContain(term);
  }
}

describe('M8A 家長手機端學習報告', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('顯示孩子切換、報告欄位、共用作品標示與透明度卡，且無評價性詞彙', async () => {
    setToken('parent-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('潮間帶的生物怎麼適應環境')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '王小明' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('潮汐變化')).toBeInTheDocument();
    expect(screen.getByText('潮間帶小測驗')).toBeInTheDocument();
    expect(screen.getByText('說明退潮時生物的位置')).toBeInTheDocument();
    expect(screen.getByText('全班潮間帶地圖')).toBeInTheDocument();
    expect(screen.getByText('課堂共用作品')).toBeInTheDocument();
    expect(screen.getByText('完成 2 次課堂作答')).toBeInTheDocument();
    expect(screen.getByText('AI 協作透明度')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('本堂課與 AI 助教對話 3 次。')).toBeInTheDocument();
    expectNoEvaluativeTerms();

    fireEvent.click(screen.getByRole('button', { name: '林小美' }));
    expect(await screen.findByText('光從空氣進入水裡的變化')).toBeInTheDocument();
    expect(screen.queryByText('AI 協作透明度')).not.toBeInTheDocument();
    expect(screen.queryByText('已隱藏')).not.toBeInTheDocument();
    expectNoEvaluativeTerms();
  });

  it('只有一位孩子仍顯示姓名；無 transparency 時該卡完全不存在', async () => {
    setToken('parent-token');
    const server = createServer({
      children: [{ studentUserId: 'stu-2', displayName: '林小美' }],
      reportsByStudent: { 'stu-2': [reportWithoutTransparency] },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('光從空氣進入水裡的變化')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '林小美' })).toBeInTheDocument();
    expect(screen.queryByText('AI 協作透明度')).not.toBeInTheDocument();
    expect(screen.queryByText('已隱藏')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toContain('AI 協作透明度');
    expectNoEvaluativeTerms();
  });

  it('parent_digest 旗標關閉時不載入報告，也不顯示任何報告內容', async () => {
    setToken('parent-token');
    const server = createServer({ parentDigest: false });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('家長報告尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.startsWith('/api/v1/me/module-flags'))).toBe(true),
    );
    expect(server.calls.some((call) => call.startsWith('/api/v1/parent/overview'))).toBe(false);
    expect(server.calls.some((call) => call.startsWith('/api/v1/parent/reports'))).toBe(false);
    expect(screen.queryByText('潮間帶的生物怎麼適應環境')).not.toBeInTheDocument();
    expect(screen.queryByText('AI 協作透明度')).not.toBeInTheDocument();
  });

  it('沒有已發布報告時顯示空狀態', async () => {
    setToken('parent-token');
    const server = createServer({
      children: [{ studentUserId: 'stu-1', displayName: '王小明' }],
      reportsByStudent: { 'stu-1': [] },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('parent', <ParentReportsPage />));

    expect(await screen.findByText('尚無教師已發布的報告')).toBeInTheDocument();
  });
});
