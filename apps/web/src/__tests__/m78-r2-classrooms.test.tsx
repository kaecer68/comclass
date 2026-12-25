import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { ProjectedRoomState, UserRole } from '@comclass/contracts';
import {
  addWhiteboardPage,
  applyWhiteboardElements,
  createWhiteboardDoc,
  getActiveWhiteboardPageId,
  listWhiteboardPages,
  readWhiteboardState,
  setActiveWhiteboardPageId,
} from '@comclass/whiteboard-sync';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { StartClassDialog } from '../components/home/StartClassDialog.js';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import { AuditSessionView } from '../pages/AuditSessionPage.js';
import { RecommendedLessonsPanel } from '../components/home/RecommendedLessonsPanel.js';

function authValue(role: UserRole | null): AuthContextValue {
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
    org: { id: 'org-1', slug: 'example', name: '示範學校', plan: 'free_edu', createdAt: '' },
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

function withAuth(role: UserRole | null, node: ReactNode, initialEntries = ['/']) {
  return (
    <MemoryRouter initialEntries={initialEntries}>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

/** 模擬 matchMedia：讓抽屜的預設開關可測。 */
function stubMatchMedia(minWidth1024Matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width: 1024px') ? minWidth1024Matches : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

/** 頁首右側動作列的按鈕順序（用短名稱表示）。 */
function headerActionNames(): string[] {
  const header = screen.getByRole('banner');
  return Array.from(header.querySelectorAll('button')).map((button) => {
    const label = button.getAttribute('aria-label') ?? '';
    if (label.startsWith('班班相聯')) return '班班相聯';
    if (label.startsWith('返回')) return '返回';
    if (label === '切換側邊抽屜') return '抽屜';
    return button.textContent?.trim() ?? '';
  });
}

function makeState(overrides: Partial<ProjectedRoomState> = {}): ProjectedRoomState {
  return {
    sessionId: 's1',
    viewerRole: 'lead',
    status: 'live',
    deliveryMode: 'general',
    auditPolicy: 'enrolled_only',
    version: 1,
    activeBlockId: 'b1',
    activeBlock: {
      id: 'b1',
      type: 'presentation',
      phase: 'in_class',
      order: 0,
      title: '潮間帶觀察',
      curriculumCodes: [],
      payload: { slides: [{ title: '退潮', markdown: '觀察記錄' }] },
    },
    blocksSummary: [
      { id: 'b1', title: '潮間帶觀察', type: 'presentation', phase: 'in_class', order: 0 },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlight: null,
    timer: null,
    observerCount: 0,
    pairingCode: '654321',
    joinCode: 'ABC234',
    participants: [
      {
        participantId: 'stu1',
        displayName: '王小明',
        anonAlias: 'S-01',
        role: 'student',
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
      },
    ],
    ...overrides,
  };
}

describe('M7.8 R2 雙教室、開課串接、白板多頁與旁聽', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('開課對話框：教師選線上教室可設定旁聽政策並帶入 deliveryMode／auditPolicy', async () => {
    const user = userEvent.setup();
    setToken('teacher-token');
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/lessons')) {
        return json([{ id: 'l1', title: '水的循環', subject: '自然', gradeBand: '高一' }]);
      }
      if (url.endsWith('/courses')) return json([]);
      if (url.endsWith('/sessions') && init?.method === 'POST') {
        return json(
          {
            sessionId: 's-online',
            participantId: 'p1',
            joinCode: 'ABC234',
            pairingCode: '654321',
            wsToken: 'lead-token',
            status: 'live',
            activeBlockId: 'b1',
            deliveryMode: 'online',
            auditPolicy: 'code_required',
            auditCode: '482910',
          },
          201,
        );
      }
      return json(null);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      withAuth(
        'teacher',
        <Routes>
          <Route path="/" element={<StartClassDialog open onClose={() => {}} role="teacher" />} />
          <Route path="/sessions/:id/lead" element={<p>授課畫面</p>} />
        </Routes>,
      ),
    );

    await user.click(screen.getByText('線上教室（多方視訊會議）'));
    expect(screen.getByText('旁聽設定')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('選擇教案'), 'l1');
    await user.click(screen.getByText('需旁聽碼'));
    await user.click(screen.getByRole('button', { name: '建立並進入教室' }));

    await waitFor(() => expect(screen.getByText('授課畫面')).toBeInTheDocument());
    const createCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/sessions') && init?.method === 'POST',
    );
    expect(JSON.parse(String(createCall?.[1]?.body))).toMatchObject({
      lessonId: 'l1',
      deliveryMode: 'online',
      auditPolicy: 'code_required',
      startMode: 'live',
    });
    expect(JSON.parse(sessionStorage.getItem('comclass.lead.s-online') ?? '{}')).toMatchObject({
      token: 'lead-token',
      deliveryMode: 'online',
      auditCode: '482910',
    });
  });

  it('開課對話框：一般教室不渲染旁聽設定，且學生嚴格屏蔽教課計畫', async () => {
    const user = userEvent.setup();
    setToken('teacher-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        if (String(input).endsWith('/lessons')) return json([]);
        return json([]);
      }),
    );
    const { unmount } = render(withAuth('teacher', <StartClassDialog open onClose={() => {}} role="teacher" />));
    await user.click(screen.getByText('一般教室（軟體廣播＋LMS）'));
    expect(screen.queryByText('旁聽設定')).not.toBeInTheDocument();
    unmount();

    render(withAuth('student', <StartClassDialog open onClose={() => {}} role="student" />));
    expect(screen.queryByText(/制定教課計畫/)).not.toBeInTheDocument();
    expect(screen.queryByText(/選教案/)).not.toBeInTheDocument();
  });

  it('一般教室：淺色主題、唯一班班相聯按鈕、遠距氣泡與共用白板覆蓋層', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const { container } = render(
      withAuth('teacher', <LeadConsoleView state={makeState()} onSendCommand={vi.fn()} whiteboardToken="tok" whiteboards={{ sessionId: 's1', myGroupId: null, groups: [], documents: [{ blockId: 'session', title: '共用白板', mode: 'class', scope: 'class', scopeId: '', documentName: 'wb:s1:session:class:', readOnly: false }] }} />),
    );
    expect(container.querySelector('[data-theme="online"]')).toBeNull();
    expect(screen.getAllByRole('button', { name: /班班相聯/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /遠距 1 人/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /班班相聯/ }));
    const dialog = screen.getByRole('dialog', { name: '班班相聯' });
    expect(within(dialog).getByText('跨校即時橋接即將推出')).toBeInTheDocument();
    expect(within(dialog).getByText(/尚未建立跨校橋接連線/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/已連線成功/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '關閉' }));

    fireEvent.click(screen.getByRole('button', { name: '開白板' }));
    expect(await screen.findByRole('dialog', { name: '共用電子白板' })).toBeInTheDocument();
  });

  it('線上教室：深色 Dark Focus 主題、唯一班班相聯按鈕、Meet Dock 與右側單一抽屜', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    stubMatchMedia(false);
    const { container } = render(
      withAuth(
        'teacher',
        <LeadConsoleView
          state={makeState({ deliveryMode: 'online', auditPolicy: 'public' })}
          onSendCommand={vi.fn()}
        />,
      ),
    );
    expect(container.querySelector('[data-theme="online"]')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /班班相聯/ })).toHaveLength(1);
    expect(screen.getByRole('toolbar', { name: '線上教室控制列' })).toBeInTheDocument();
    // 小螢幕（< 1024px）預設收合抽屜，首眼看到視訊舞台
    expect(screen.queryByLabelText('線上教室側邊抽屜')).not.toBeInTheDocument();
    // 按【抽屜】才展開右側抽屜
    fireEvent.click(screen.getByRole('button', { name: '切換側邊抽屜' }));
    expect(screen.getByLabelText('線上教室側邊抽屜')).toBeInTheDocument();
  });

  it('線上教室抽屜：< 1024px 預設收合、>= 1024px 預設展開', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));

    stubMatchMedia(false);
    const { unmount } = render(
      withAuth(
        'teacher',
        <LeadConsoleView
          state={makeState({ deliveryMode: 'online', auditPolicy: 'public' })}
          onSendCommand={vi.fn()}
        />,
      ),
    );
    expect(screen.queryByLabelText('線上教室側邊抽屜')).not.toBeInTheDocument();
    unmount();

    stubMatchMedia(true);
    render(
      withAuth(
        'teacher',
        <LeadConsoleView
          state={makeState({ deliveryMode: 'online', auditPolicy: 'public' })}
          onSendCommand={vi.fn()}
        />,
      ),
    );
    expect(screen.getByLabelText('線上教室側邊抽屜')).toBeInTheDocument();
  });

  it('兩類教室頂部右側按鈕順序一致：班班相聯 → 返回教師工作台 → 下課', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));

    const { unmount } = render(
      withAuth(
        'teacher',
        <LeadConsoleView
          state={makeState()}
          onSendCommand={vi.fn()}
          onEndSession={vi.fn()}
          onBackToWorkspace={vi.fn()}
        />,
      ),
    );
    const generalOrder = headerActionNames();
    unmount();

    render(
      withAuth(
        'teacher',
        <LeadConsoleView
          state={makeState({ deliveryMode: 'online', auditPolicy: 'public' })}
          onSendCommand={vi.fn()}
          onEndSession={vi.fn()}
          onBackToWorkspace={vi.fn()}
        />,
      ),
    );
    const onlineOrder = headerActionNames();

    // 線上教室多一顆【抽屜】，但放在【班班相聯】左側，最後三顆順序完全一致
    expect(onlineOrder).toEqual(['抽屜', '班班相聯', '返回', '下課']);
    expect(generalOrder).toEqual(['班班相聯', '返回', '下課']);
    expect(onlineOrder.slice(-3)).toEqual(generalOrder.slice(-3));
  });

  it('旁聽教室：隱藏全部互動控制，僅保留唯讀內容與看白板', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    render(
      withAuth(
        null,
        <AuditSessionView
          state={makeState({ viewerRole: 'observer', deliveryMode: 'online' })}
          anonAlias="觀課-01"
          onLeave={vi.fn()}
        />,
      ),
    );
    expect(screen.getByText(/旁聽・觀課-01/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '離開旁聽' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '看白板' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /鎖定學生畫面/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /舉手求助/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /匯出 PDF/ })).not.toBeInTheDocument();
  });

  it('共用白板多頁 Yjs：新增頁、切換頁與元素隔離', () => {
    const doc = createWhiteboardDoc();
    expect(listWhiteboardPages(doc)).toEqual([{ id: 'page-1', title: '第 1 頁' }]);
    applyWhiteboardElements(doc, [
      { id: 'e1', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, angle: 0, isDeleted: false, updated: 1 },
    ]);
    const page2 = addWhiteboardPage(doc);
    setActiveWhiteboardPageId(doc, page2.id);
    expect(getActiveWhiteboardPageId(doc)).toBe('page-2');
    expect(readWhiteboardState(doc, getActiveWhiteboardPageId(doc)).elements).toHaveLength(0);
    applyWhiteboardElements(
      doc,
      [
        { id: 'e2', type: 'ellipse', x: 5, y: 5, width: 20, height: 20, angle: 0, isDeleted: false, updated: 2 },
      ],
      'page-2',
    );
    expect(readWhiteboardState(doc, 'page-2').elements.map((e) => e.id)).toEqual(['e2']);
    expect(readWhiteboardState(doc, 'page-1').elements.map((e) => e.id)).toEqual(['e1']);
    setActiveWhiteboardPageId(doc, 'page-1');
    expect(getActiveWhiteboardPageId(doc)).toBe('page-1');
  });

  it('推薦公開課：auditRequired=false 直接進旁聽，auditRequired=true 才彈 6 碼框', async () => {
    const user = userEvent.setup();
    setToken('student-token');
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/me/recommended-lessons')) {
        return json({
          items: [
            {
              lessonId: 'l-pub',
              title: '公開物理課',
              subject: '物理',
              gradeBand: '高一',
              contentLicense: 'cc_by',
              teacherDisplayName: '陳老師',
              orgName: '示范高中',
              matchReason: 'same_subject',
              matchLabel: '同學科推薦・物理',
              updatedAt: '2026-12-15T00:00:00Z',
              liveSession: { sessionId: 's-pub', status: 'live', deliveryMode: 'online', auditPolicy: 'public', auditRequired: false },
            },
            {
              lessonId: 'l-lock',
              title: '受限化學課',
              subject: '化學',
              gradeBand: '高二',
              contentLicense: 'cc_by',
              teacherDisplayName: '林老師',
              orgName: '示范高中',
              matchReason: 'same_grade',
              matchLabel: '同年級推薦・高二',
              updatedAt: '2026-12-15T00:00:00Z',
              liveSession: { sessionId: 's-lock', status: 'live', deliveryMode: 'online', auditPolicy: 'code_required', auditRequired: true },
            },
          ],
        });
      }
      if (url.endsWith('/sessions')) return json([]);
      if (url.includes('/sessions/s-pub/audit')) {
        return json({ sessionId: 's-pub', participantId: 'p9', nodeRole: 'observer', anonAlias: '觀課-09', wsToken: 'audit-tok' });
      }
      return json([]);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      withAuth(
        'student',
        <Routes>
          <Route path="/" element={<RecommendedLessonsPanel />} />
          <Route path="/sessions/:id/audit" element={<p>旁聽頁</p>} />
        </Routes>,
      ),
    );

    await user.click(await screen.findByRole('button', { name: '輸入旁聽碼' }));
    expect(screen.getByRole('dialog', { name: '輸入旁聽碼' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '關閉' }));

    await user.click(screen.getByRole('button', { name: '直接旁聽' }));
    await waitFor(() => expect(screen.getByText('旁聽頁')).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sessionStorage.getItem('comclass.audit.s-pub')).toContain('audit-tok');
  });
});
