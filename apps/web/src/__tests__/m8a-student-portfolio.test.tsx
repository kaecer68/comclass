import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { StudentPortfolioResponse, UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { StudentPortfolioPage } from '../pages/student/StudentPortfolioPage.js';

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

const portfolioResponse: StudentPortfolioResponse = {
  enabled: true,
  items: [
    {
      id: 'item-1',
      lessonTitle: '潮間帶觀察',
      publishedAt: '2026-12-15T02:00:00.000Z',
      content: {
        version: 1,
        title: '我的潮間帶學習歷程',
        lessonTitle: '潮間帶觀察',
        subject: '自然科學',
        gradeBand: '國中',
        curriculumCodes: ['INa-IV-1'],
        summary: '這堂課我觀察了潮間帶的生物與環境。',
        inquiryTopics: ['潮汐變化', '生物保護方式'],
        representativeWorks: [
          { kind: 'quiz', blockId: 'b1', title: '隨堂檢核', excerpt: '說明退潮時生物的位置', assetId: null },
        ],
        sharedClassWorks: [
          {
            kind: 'whiteboard_export',
            assetId: '01940000-0000-7000-8000-0000000000a1',
            title: '全班潮間帶白板',
            caption: '課堂共同整理的觀察筆記',
          },
        ],
        reflectionExcerpts: ['我學會觀察寄居蟹如何移動。'],
        makeupCompletion: [
          {
            recordingId: '01940000-0000-7000-8000-0000000000b1',
            title: '潮間帶補課影片',
            status: 'completed',
            watchedSeconds: 300,
            requiredSeconds: 300,
            completedAt: '2026-12-15T01:30:00.000Z',
          },
        ],
      },
      rubric: {
        version: 1,
        criteria: [
          {
            code: null,
            label: '觀察紀錄',
            evidence: '能記錄三種生物的位置與特徵',
            descriptiveLevel: 'developing',
          },
        ],
        summary: '能整理觀察重點並提出問題。',
      },
    },
  ],
};

function createServer(options: { portfolioDraft?: boolean } = {}) {
  const portfolioDraft = options.portfolioDraft ?? true;
  const calls: Array<{ path: string; method: string }> = [];
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    const method = init?.method ?? 'GET';
    calls.push({ path, method });
    if (path === '/api/v1/me/module-flags') {
      return json({
        defaultModuleFlags: {},
        courseModuleFlags: null,
        effectiveModuleFlags: { portfolio_draft: portfolioDraft },
      });
    }
    if (path === '/api/v1/me/portfolio') {
      return json(portfolioResponse);
    }
    if (path === '/api/v1/artifacts/item-1/exports') {
      return json({
        artifactId: 'item-1',
        exports: [
          {
            id: 'exp-1',
            artifactId: 'item-1',
            format: 'pdf',
            status: 'ready',
            sizeBytes: 1024,
            downloadUrl: 'https://example.test/pdf',
            createdAt: '2026-12-15T02:10:00.000Z',
            updatedAt: '2026-12-15T02:11:00.000Z',
          },
          {
            id: 'exp-2',
            artifactId: 'item-1',
            format: 'markdown',
            status: 'queued',
            sizeBytes: 0,
            downloadUrl: null,
            createdAt: '2026-12-15T02:12:00.000Z',
            updatedAt: '2026-12-15T02:12:00.000Z',
          },
        ],
      });
    }
    if (path === '/api/v1/artifact-exports/exp-1/download') {
      return json({ url: 'https://example.test/download/exp-1', expiresInSeconds: 300 });
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${method} ${path}`, requestId: 'r' } }, 404);
  });
  return { fetchMock, calls };
}

describe('M8A 學生個人學習歷程頁', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('portfolio_draft 旗標關閉時不呼叫歷程 API、不渲染內容', async () => {
    setToken('student-token');
    const server = createServer({ portfolioDraft: false });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('student', <StudentPortfolioPage />));

    expect(await screen.findByText('個人學習歷程尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path === '/api/v1/me/module-flags')).toBe(true),
    );
    expect(server.calls.some((call) => call.path === '/api/v1/me/portfolio')).toBe(false);
    expect(screen.queryByText('我的潮間帶學習歷程')).not.toBeInTheDocument();
  });

  it('顯示已發布歷程、共用作品、rubric 與匯出下載', async () => {
    setToken('student-token');
    const server = createServer({ portfolioDraft: true });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('student', <StudentPortfolioPage />));

    expect(await screen.findByText('我的潮間帶學習歷程')).toBeInTheDocument();
    expect(screen.getByText(/這堂課我觀察了潮間帶的生物與環境。/)).toBeInTheDocument();
    expect(screen.getByText('潮汐變化')).toBeInTheDocument();
    expect(screen.getByText('隨堂檢核')).toBeInTheDocument();
    expect(screen.getByText('課堂共用作品')).toBeInTheDocument();
    expect(screen.getByText('全班潮間帶白板')).toBeInTheDocument();
    expect(screen.getByText('課堂共同整理的觀察筆記')).toBeInTheDocument();
    expect(screen.getByText('我學會觀察寄居蟹如何移動。')).toBeInTheDocument();
    expect(screen.getByText('補課完成度')).toBeInTheDocument();
    expect(screen.getByText('潮間帶補課影片')).toBeInTheDocument();
    expect(screen.getByText(/已完成.*300.*300/)).toBeInTheDocument();
    expect(screen.getByText('觀察紀錄')).toBeInTheDocument();
    expect(screen.getByText('能記錄三種生物的位置與特徵')).toBeInTheDocument();
    expect(screen.getByText('發展中')).toBeInTheDocument();
    expect(screen.getByText('能整理觀察重點並提出問題。')).toBeInTheDocument();

    expect(await screen.findByText('PDF：可下載')).toBeInTheDocument();
    expect(screen.getByText('Markdown：排隊中')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下載' }));
    await waitFor(() =>
      expect(openSpy).toHaveBeenCalledWith(
        'https://example.test/download/exp-1',
        '_blank',
        'noopener,noreferrer',
      ),
    );
  });

  it('沒有已發布歷程時顯示空狀態', async () => {
    setToken('student-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.endsWith('/me/module-flags')) {
          return json({
            defaultModuleFlags: {},
            courseModuleFlags: null,
            effectiveModuleFlags: { portfolio_draft: true },
          });
        }
        if (url.endsWith('/me/portfolio')) return json({ enabled: true, items: [] });
        return json({});
      }),
    );

    render(withAuth('student', <StudentPortfolioPage />));

    expect(await screen.findByText('尚無已發布的學習歷程')).toBeInTheDocument();
  });
});
