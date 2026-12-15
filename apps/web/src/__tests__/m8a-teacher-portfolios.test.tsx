import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { AiArtifactStatus, ArtifactDetail, UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { TeacherPortfoliosPage } from '../pages/teacher/TeacherPortfoliosPage.js';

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
  aiDialogueCount: 2,
  guidedCount: 1,
  selfRevisionCount: 3,
  explanations: {
    dialogue: '本堂課與 AI 助教對話 2 次。',
    guided: '其中有 1 次由 AI 引導思考步驟。',
    revision: '你自主修改答案 3 次。',
  },
};

const sessions = [
  {
    id: 'session-live',
    lessonId: 'lesson-2',
    lessonTitle: '進行中的課',
    courseId: null,
    courseName: null,
    status: 'live',
    joinCode: 'LIVE01',
    activeBlockId: null,
    scheduledAt: null,
    startedAt: '2026-12-15T03:00:00.000Z',
    endedAt: null,
    createdAt: '2026-12-15T03:00:00.000Z',
  },
  {
    id: 'session-1',
    lessonId: 'lesson-1',
    lessonTitle: '密度與浮力',
    courseId: 'course-1',
    courseName: '一年甲班',
    status: 'ended',
    joinCode: 'ABC123',
    activeBlockId: null,
    scheduledAt: null,
    startedAt: '2026-12-15T01:00:00.000Z',
    endedAt: '2026-12-15T01:50:00.000Z',
    createdAt: '2026-12-15T01:00:00.000Z',
  },
];

function baseDetail(
  id: string,
  artifactType: ArtifactDetail['artifactType'],
  overrides: Partial<ArtifactDetail> = {},
): ArtifactDetail {
  const now = '2026-12-15T02:00:00.000Z';
  const content =
    artifactType === 'parent_report'
      ? {
          version: 1,
          childDisplayName: '王小明',
          periodLabel: '12/15 課堂',
          weekTheme: '密度與浮力',
          inquiryTopics: ['浮力'],
          representativeWorks: [
            { kind: 'quiz', title: '隨堂檢核', excerpt: '選出浮力方向' },
          ],
          growthHighlights: ['完成課堂作答'],
          transparency,
        }
      : artifactType === 'portfolio_draft'
        ? {
            version: 1,
            title: '密度與浮力學習歷程',
            lessonTitle: '密度與浮力',
            subject: '自然科學',
            gradeBand: '國中',
            curriculumCodes: [],
            summary: '觀察物體在水中的浮沉。',
            inquiryTopics: ['浮力'],
            representativeWorks: [],
            sharedClassWorks: [],
            reflectionExcerpts: [],
            makeupCompletion: [],
          }
        : {
            version: 1,
            criteria: [
              { code: null, label: '觀察', evidence: '提出觀察記錄', descriptiveLevel: 'emerging' },
            ],
            summary: '完成課堂觀察。',
          };
  return {
    id,
    sessionId: 'session-1',
    courseId: 'course-1',
    studentUserId: 'stu-1',
    studentDisplayName: '王小明',
    artifactType,
    status: 'draft',
    generationMode: 'template_fallback',
    model: null,
    transparencyHidden: false,
    approvedAt: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    content,
    transparency: artifactType === 'parent_report' ? transparency : null,
    ...overrides,
  };
}

function createServer(initialOverrides: Partial<Record<string, Partial<ArtifactDetail>>> = {}) {
  const artifacts = new Map<string, ArtifactDetail>();
  artifacts.set('p1', baseDetail('p1', 'portfolio_draft', initialOverrides.p1));
  artifacts.set('r1', baseDetail('r1', 'rubric_assessment', initialOverrides.r1));
  artifacts.set('pr1', baseDetail('pr1', 'parent_report', initialOverrides.pr1));
  const exportsByArtifact = new Map<string, Array<Record<string, unknown>>>();
  const exportStore: Array<Record<string, unknown>> = [];
  let patchError: { status: number; message: string } | null = null;
  let patchGate: Promise<void> | null = null;
  let exportSeq = 0;
  const calls: Array<{ path: string; method: string; body: unknown }> = [];

  function listItem(detail: ArtifactDetail) {
    const { content: _content, transparency: _transparency, ...item } = detail;
    return item;
  }

  function toExport(detail: Record<string, unknown>) {
    return detail;
  }

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ path, method, body });

    if (path === '/api/v1/me/module-flags') {
      return json({
        defaultModuleFlags: {},
        courseModuleFlags: null,
        effectiveModuleFlags: { portfolio_draft: false, parent_digest: false },
      });
    }
    if (path === '/api/v1/sessions' && method === 'GET') {
      return json(sessions);
    }
    const sessionArtifacts = path.match(/^\/api\/v1\/sessions\/([^/]+)\/artifacts$/);
    if (sessionArtifacts && method === 'GET') {
      return json({
        sessionId: sessionArtifacts[1],
        artifacts: [...artifacts.values()].map(listItem),
      });
    }
    const generate = path.match(/^\/api\/v1\/sessions\/([^/]+)\/portfolio\/generate$/);
    if (generate && method === 'POST') {
      return json({ sessionId: generate[1], status: 'queued' }, 202);
    }
    const action = path.match(/^\/api\/v1\/artifacts\/([^/]+)\/(approve|return|publish)$/);
    if (action && method === 'POST') {
      const detail = artifacts.get(action[1]!);
      if (!detail) return json({ error: { code: 'NOT_FOUND', message: '找不到學習歷程', requestId: 'r' } }, 404);
      if (action[2] === 'approve') {
        if (detail.status !== 'draft') return json({ error: { code: 'CONFLICT', message: '僅草稿狀態可核准', requestId: 'r' } }, 409);
        detail.status = 'teacher_approved';
        detail.approvedAt = '2026-12-15T02:10:00.000Z';
      } else if (action[2] === 'publish') {
        if (detail.status !== 'teacher_approved') return json({ error: { code: 'CONFLICT', message: '需先核准', requestId: 'r' } }, 409);
        detail.status = 'published';
        detail.publishedAt = '2026-12-15T02:20:00.000Z';
      } else if (action[2] === 'return') {
        if (detail.status === 'teacher_approved') {
          detail.status = 'draft';
          detail.approvedAt = null;
        }
      }
      return json(detail);
    }
    const exportsPost = path.match(/^\/api\/v1\/artifacts\/([^/]+)\/exports$/);
    if (exportsPost && method === 'POST') {
      exportSeq += 1;
      const item = {
        id: `exp-${exportSeq}`,
        artifactId: exportsPost[1],
        format: body.format,
        status: 'queued',
        sizeBytes: 0,
        downloadUrl: null,
        createdAt: '2026-12-15T02:30:00.000Z',
        updatedAt: '2026-12-15T02:30:00.000Z',
      };
      const list = exportsByArtifact.get(exportsPost[1]!) ?? [];
      list.unshift(item);
      exportsByArtifact.set(exportsPost[1]!, list);
      exportStore.push(item);
      return json(item, 202);
    }
    if (exportsPost && method === 'GET') {
      return json({
        artifactId: exportsPost[1],
        exports: (exportsByArtifact.get(exportsPost[1]!) ?? []).map(toExport),
      });
    }
    const download = path.match(/^\/api\/v1\/artifact-exports\/([^/]+)\/download$/);
    if (download && method === 'GET') {
      return json({ url: `https://example.test/download/${download[1]}`, expiresInSeconds: 300 });
    }
    const artifactIdMatch = path.match(/^\/api\/v1\/artifacts\/([^/]+)$/);
    if (artifactIdMatch) {
      const detail = artifacts.get(artifactIdMatch[1]!);
      if (!detail) return json({ error: { code: 'NOT_FOUND', message: '找不到學習歷程', requestId: 'r' } }, 404);
      if (method === 'GET') return json(detail);
      if (method === 'PATCH') {
        if (patchGate) await patchGate;
        if (patchError) {
          return json(
            { error: { code: 'VALIDATION_ERROR', message: patchError.message, requestId: 'r' } },
            patchError.status,
          );
        }
        if (detail.status === 'published') {
          return json({ error: { code: 'FORBIDDEN', message: '已發布的學習歷程不可編輯', requestId: 'r' } }, 403);
        }
        if (body.content !== undefined) {
          detail.content = body.content as Record<string, unknown>;
          if (detail.status === 'teacher_approved') {
            detail.status = 'draft';
            detail.approvedAt = null;
          }
        }
        if (body.transparencyHidden !== undefined) {
          detail.transparencyHidden = Boolean(body.transparencyHidden);
        }
        return json(detail);
      }
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${method} ${path}`, requestId: 'r' } }, 404);
  });

  return {
    fetchMock,
    artifacts,
    exportsByArtifact,
    calls,
    setPatchError(value: { status: number; message: string } | null) {
      patchError = value;
    },
    setPatchGate(value: Promise<void> | null) {
      patchGate = value;
    },
  };
}

describe('M8A 教師學習歷程審核頁', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('列出課堂（已結束優先）與學生三類草案、狀態徽章、透明度與範本提示', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));

    expect(await screen.findByText('王小明')).toBeInTheDocument();
    const select = screen.getByLabelText('選擇課堂') as HTMLSelectElement;
    expect(select.value).toBe('session-1');
    expect(screen.getByRole('article', { name: '學習歷程草稿' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'AI 規準評量草稿' })).toBeInTheDocument();
    const parentCard = screen.getByRole('article', { name: '家長白話報告草稿' });
    expect(within(parentCard).getByText('草稿')).toBeInTheDocument();
    expect(
      screen.getAllByText('AI 暫時無法使用，已用範本產生草稿').length,
    ).toBeGreaterThan(0);
    expect(within(parentCard).getByText(/對話次數\s*2/)).toBeInTheDocument();
    expect(within(parentCard).getByText('本堂課與 AI 助教對話 2 次。')).toBeInTheDocument();
  });

  it('核准後變成待發布（已核准），再發布後不可編輯或退回', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });

    fireEvent.click(within(parentCard).getByRole('button', { name: '核准' }));
    await waitFor(() =>
      expect(within(parentCard).getByText('待發布（已核准）')).toBeInTheDocument(),
    );
    fireEvent.click(within(parentCard).getByRole('button', { name: '發布' }));
    await waitFor(() => expect(within(parentCard).getByText('已發布')).toBeInTheDocument());
    expect(within(parentCard).queryByRole('button', { name: '編輯' })).not.toBeInTheDocument();
    expect(within(parentCard).queryByRole('button', { name: '退回' })).not.toBeInTheDocument();
    expect(within(parentCard).getByText(/已發布內容為固定版本/)).toBeInTheDocument();
  });

  it('已核准草稿可填原因退回成草稿', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    fireEvent.click(within(parentCard).getByRole('button', { name: '核准' }));
    await waitFor(() =>
      expect(within(parentCard).getByText('待發布（已核准）')).toBeInTheDocument(),
    );
    fireEvent.change(within(parentCard).getByLabelText('退回原因'), {
      target: { value: '請補上探究主題' },
    });
    fireEvent.click(within(parentCard).getByRole('button', { name: '退回' }));
    await waitFor(() => expect(within(parentCard).getByText('草稿')).toBeInTheDocument());
    const returnCall = server.calls.find(
      (call) => call.method === 'POST' && call.path.endsWith('/artifacts/pr1/return'),
    );
    expect(returnCall?.body).toEqual({ note: '請補上探究主題' });
  });

  it('已核准草稿編輯時顯示重新核准提示，儲存後合併完整內容並退回草稿', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    fireEvent.click(within(parentCard).getByRole('button', { name: '核准' }));
    await waitFor(() =>
      expect(within(parentCard).getByText('待發布（已核准）')).toBeInTheDocument(),
    );
    fireEvent.click(within(parentCard).getByRole('button', { name: '編輯' }));
    expect(
      within(parentCard).getByText('儲存後將退回草稿重新核准'),
    ).toBeInTheDocument();
    fireEvent.change(within(parentCard).getByLabelText('本週探究主題'), {
      target: { value: '浮力與密度' },
    });
    fireEvent.change(within(parentCard).getByLabelText('探究主題（每行一項）'), {
      target: { value: '浮力\n密度' },
    });
    fireEvent.change(within(parentCard).getByLabelText('進步亮點（每行一項）'), {
      target: { value: '完成課堂作答\n完成反思' },
    });
    fireEvent.click(within(parentCard).getByRole('button', { name: '儲存' }));

    await waitFor(() => expect(within(parentCard).getByText('草稿')).toBeInTheDocument());
    const patchCall = server.calls.find(
      (call) => call.method === 'PATCH' && call.path.endsWith('/artifacts/pr1'),
    );
    const sent = patchCall?.body as { content: Record<string, unknown> };
    expect(sent.content.weekTheme).toBe('浮力與密度');
    expect(sent.content.inquiryTopics).toEqual(['浮力', '密度']);
    expect(sent.content.growthHighlights).toEqual(['完成課堂作答', '完成反思']);
    // 原始欄位完整保留
    expect(sent.content.representativeWorks).toHaveLength(1);
    expect(sent.content.transparency).toBeTruthy();
  });

  it('編輯送出 400 驗證錯誤時顯示錯誤訊息並保留表單', async () => {
    setToken('teacher-token');
    const server = createServer();
    server.setPatchError({ status: 400, message: '內容格式不符：摘要含評價性詞彙：依賴' });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    fireEvent.click(within(parentCard).getByRole('button', { name: '編輯' }));
    fireEvent.click(within(parentCard).getByRole('button', { name: '儲存' }));
    expect(
      await screen.findByText('內容格式不符：摘要含評價性詞彙：依賴'),
    ).toBeInTheDocument();
    expect(within(parentCard).getByRole('button', { name: '儲存' })).toBeInTheDocument();
  });

  it('可切換隱藏透明度與重新產生草稿', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    const toggle = within(parentCard).getByLabelText('隱藏透明度指標') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.checked).toBe(true));
    const patchCall = server.calls.find(
      (call) => call.method === 'PATCH' && call.path.endsWith('/artifacts/pr1'),
    );
    expect(patchCall?.body).toEqual({ transparencyHidden: true });

    fireEvent.click(screen.getByRole('button', { name: '重新產生草稿' }));
    await waitFor(() =>
      expect(screen.getByText(/已送出重新產生草稿請求/)).toBeInTheDocument(),
    );
    expect(
      server.calls.some(
        (call) =>
          call.method === 'POST' &&
          call.path === '/api/v1/sessions/session-1/portfolio/generate',
      ),
    ).toBe(true);
  });

  it('隱藏透明度切換在 API 尚未回應時立即保持勾選，失敗時還原', async () => {
    setToken('teacher-token');
    const server = createServer();
    let release!: () => void;
    server.setPatchGate(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    const toggle = within(parentCard).getByLabelText('隱藏透明度指標') as HTMLInputElement;

    fireEvent.click(toggle);
    // 即使 PATCH 還在進行中，受控 checkbox 也不得被舊 props 彈回未勾選
    expect(toggle.checked).toBe(true);
    await waitFor(() => expect(toggle.checked).toBe(true));

    server.setPatchError({ status: 400, message: '模擬儲存失敗' });
    release();
    expect(await screen.findByText('模擬儲存失敗')).toBeInTheDocument();
    await waitFor(() => expect(toggle.checked).toBe(false));
  });

  it('匯出請求與匯出紀錄（ready 可下載）', async () => {
    setToken('teacher-token');
    const server = createServer();
    server.exportsByArtifact.set('pr1', [
      {
        id: 'exp-ready',
        artifactId: 'pr1',
        format: 'pdf',
        status: 'ready',
        sizeBytes: 100,
        downloadUrl: 'https://example.test/pdf',
        createdAt: '2026-12-15T02:00:00.000Z',
        updatedAt: '2026-12-15T02:00:00.000Z',
      },
      {
        id: 'exp-queued',
        artifactId: 'pr1',
        format: 'markdown',
        status: 'queued',
        sizeBytes: 0,
        downloadUrl: null,
        createdAt: '2026-12-15T02:01:00.000Z',
        updatedAt: '2026-12-15T02:01:00.000Z',
      },
      {
        id: 'exp-failed',
        artifactId: 'pr1',
        format: 'image_pack',
        status: 'failed',
        sizeBytes: 0,
        downloadUrl: null,
        createdAt: '2026-12-15T02:02:00.000Z',
        updatedAt: '2026-12-15T02:02:00.000Z',
      },
    ]);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    fireEvent.click(within(parentCard).getByRole('button', { name: /匯出.*教育部摘要/ }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) => call.method === 'POST' && call.path === '/api/v1/artifacts/pr1/exports',
        ),
      ).toBe(true),
    );
    const exportCall = server.calls.find(
      (call) => call.method === 'POST' && call.path === '/api/v1/artifacts/pr1/exports',
    );
    expect(exportCall?.body).toEqual({ format: 'moe_summary' });

    fireEvent.click(within(parentCard).getByRole('button', { name: '匯出紀錄' }));
    await waitFor(() =>
      expect(within(parentCard).getByText('PDF：可下載')).toBeInTheDocument(),
    );
    expect(within(parentCard).getByText('Markdown：排隊中')).toBeInTheDocument();
    expect(within(parentCard).getByText('圖片包：失敗')).toBeInTheDocument();

    fireEvent.click(within(parentCard).getByRole('button', { name: '下載' }));
    await waitFor(() =>
      expect(openSpy).toHaveBeenCalledWith(
        'https://example.test/download/exp-ready',
        '_blank',
        'noopener,noreferrer',
      ),
    );
  });

  it('已發布 artifact 不提供編輯與退回', async () => {
    setToken('teacher-token');
    const server = createServer({
      pr1: { status: 'published' as AiArtifactStatus, publishedAt: '2026-12-15T02:20:00.000Z' },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherPortfoliosPage />));
    const parentCard = await screen.findByRole('article', { name: '家長白話報告草稿' });
    expect(within(parentCard).getByText('已發布')).toBeInTheDocument();
    expect(within(parentCard).queryByRole('button', { name: '編輯' })).not.toBeInTheDocument();
    expect(within(parentCard).queryByRole('button', { name: '退回' })).not.toBeInTheDocument();
    expect(within(parentCard).queryByRole('button', { name: '核准' })).not.toBeInTheDocument();
    expect(within(parentCard).getByText(/已發布內容為固定版本/)).toBeInTheDocument();
  });
});
