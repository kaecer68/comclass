import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import { CommunityPulseCard } from '../components/home/CommunityPulseCard.js';
import { StartClassDialog } from '../components/home/StartClassDialog.js';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import { setToken } from '../lib/api-client.js';

vi.mock('../components/LazyMediaRoomPanel.js', () => ({
  LazyMediaRoomPanel: () => <div data-testid="media-room-mock">課堂視訊</div>,
}));

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response);
}

function communityGroup(overrides: Record<string, unknown> = {}) {
  return {
    id: 'group-1',
    name: '一年甲班交流群',
    kind: 'course',
    courseId: 'course-1',
    sessionId: null,
    mode: 'discussion',
    autoCloseAt: null,
    isClosed: false,
    memberCount: 28,
    myRole: 'teacher',
    unreadCount: 0,
    lastMessage: null,
    pinnedAnnouncement: null,
    prefs: {
      groupId: 'group-1',
      sortOrder: 0,
      stickyNoteText: null,
      stickyNoteColor: null,
      updatedAt: '2026-12-20T08:00:00.000Z',
    },
    ...overrides,
  };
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
      title: '快速投影簡報',
      curriculumCodes: [],
      payload: { slides: [{ title: '快速無線投影', markdown: '投影教材' }] },
    },
    blocksSummary: [
      { id: 'b1', title: '快速投影簡報', type: 'presentation', phase: 'in_class', order: 0 },
      { id: 'b2', title: '第二單元', type: 'presentation', phase: 'in_class', order: 1 },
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
    bridgeActive: false,
    classGroups: [],
    leadClassGroupId: null,
    ...overrides,
  };
}

function renderPulse(role: 'teacher' | 'student') {
  return render(
    <MemoryRouter>
      <CommunityPulseCard role={role} />
    </MemoryRouter>,
  );
}

function renderStartDialog(role: 'teacher' | 'student') {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<StartClassDialog open onClose={() => undefined} role={role} />} />
          <Route path="/sessions/:id/lead" element={<p>授課畫面</p>} />
          <Route path="/sessions/:id/student" element={<p>學生課堂</p>} />
          <Route path="/teacher/lessons" element={<p>教案管理</p>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function renderConsole(state: ProjectedRoomState, onSendCommand = vi.fn()) {
  const view = render(
    <MemoryRouter>
      <ToastProvider>
        <LeadConsoleView
          state={state}
          onSendCommand={onSendCommand}
          whiteboardToken="whiteboard-token"
          whiteboards={null}
        />
      </ToastProvider>
    </MemoryRouter>,
  );
  return { ...view, onSendCommand };
}

describe('P1-4 學習交流社群（學習版 LINE）顯性化', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('模組關閉時 CommunityPulseCard 回傳 null', async () => {
    setToken('teacher-token');
    const fetchMock = vi.fn(async () => json({ enabled: false, groups: [] }));
    vi.stubGlobal('fetch', fetchMock);
    renderPulse('teacher');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText('學習交流社群（學習版 LINE）')).toBeNull();
  });

  it('顯示未讀總數、最多 3 個群組，未讀優先再依最新時間排序與摘要', async () => {
    setToken('teacher-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({
          enabled: true,
          groups: [
            communityGroup({
              id: 'g-old',
              name: '最新但已讀',
              unreadCount: 0,
              lastMessage: {
                id: 'm1',
                content: '舊訊息',
                senderDisplayName: '老師',
                createdAt: '2026-12-20T07:00:00.000Z',
              },
            }),
            communityGroup({
              id: 'g-unread-new',
              name: '未讀最新',
              unreadCount: 2,
              memberCount: 30,
              lastMessage: {
                id: 'm2',
                content: '明天帶自然課本與學習單',
                senderDisplayName: '林老師',
                createdAt: '2026-12-20T09:00:00.000Z',
              },
            }),
            communityGroup({
              id: 'g-unread-old',
              name: '未讀較舊',
              unreadCount: 1,
              pinnedAnnouncement: {
                id: 'a1',
                content: '期末成果發表注意事項',
                senderDisplayName: '林老師',
                createdAt: '2026-12-19T09:00:00.000Z',
              },
            }),
            communityGroup({
              id: 'g-read-new',
              name: '已讀次新',
              unreadCount: 0,
              pinnedAnnouncement: {
                id: 'a2',
                content: '寒假作業說明',
                senderDisplayName: '林老師',
                createdAt: '2026-12-20T08:30:00.000Z',
              },
            }),
            communityGroup({
              id: 'g-hidden',
              name: '第四名不顯示',
              unreadCount: 0,
            }),
          ],
        }),
      ),
    );
    renderPulse('teacher');
    expect(await screen.findByText('學習交流社群（學習版 LINE）')).toBeInTheDocument();
    expect(screen.getByTestId('community-pulse-unread')).toHaveTextContent('3 則未讀');
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText('未讀最新')).toBeInTheDocument();
    expect(within(items[1]!).getByText('未讀較舊')).toBeInTheDocument();
    expect(within(items[2]!).getByText('已讀次新')).toBeInTheDocument();
    expect(within(items[0]!).getByText('成員 30 人')).toBeInTheDocument();
    expect(within(items[0]!).getByText('2 則未讀')).toBeInTheDocument();
    expect(within(items[0]!).getByText(/最新訊息：明天帶自然課本與學習單/)).toBeInTheDocument();
    expect(within(items[1]!).getByText(/置頂公告：期末成果發表注意事項/)).toBeInTheDocument();
    expect(screen.queryByText('第四名不顯示')).toBeNull();
    const link = screen.getByRole('link', { name: '前往學習交流社群' });
    expect(link).toHaveAttribute('href', '/teacher/community');
    expect(link.className).toContain('min-h-12');
  });

  it('教師與學生空狀態分別顯示引導文案並導向各自社群頁', async () => {
    setToken('teacher-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ enabled: true, groups: [] })),
    );
    const teacherView = renderPulse('teacher');
    expect(
      await screen.findByText(
        '課後自動延續班級群組，集中討論、傳檔、發公告，也可直接從群組一鍵開課。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往學習交流社群' })).toHaveAttribute(
      'href',
      '/teacher/community',
    );
    teacherView.unmount();

    setToken('student-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ enabled: true, groups: [] })),
    );
    renderPulse('student');
    expect(
      await screen.findByText('課後提問、檔案與老師公告集中處，不用另外加群組也不怕漏掉訊息。'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往學習交流社群' })).toHaveAttribute(
      'href',
      '/student/community',
    );
  });
});

describe('P1-4 初學者快速無線投影開課模式', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('教師端保留原有選項並新增快速無線投影；有教案自動預選第一筆且寫入 quickPresentation true', async () => {
    setToken('teacher-token');
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/lessons')) {
        return json([
          { id: 'l1', title: '水的循環', subject: '自然', gradeBand: '國中' },
          { id: 'l2', title: '力的平衡', subject: '自然', gradeBand: '國中' },
        ]);
      }
      if (url.endsWith('/courses')) return json([]);
      if (url.endsWith('/sessions') && init?.method === 'POST') {
        return json(
          {
            sessionId: 's-quick',
            participantId: 'p1',
            joinCode: 'ABC234',
            pairingCode: '654321',
            wsToken: 'lead-token',
            status: 'live',
            activeBlockId: 'b1',
            deliveryMode: 'general',
            auditPolicy: 'enrolled_only',
            auditCode: null,
          },
          201,
        );
      }
      return json(null);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderStartDialog('teacher');

    expect(screen.getByText('一般教室（軟體廣播＋LMS）')).toBeInTheDocument();
    expect(screen.getByText('線上教室（多方視訊會議）')).toBeInTheDocument();
    expect(screen.getByText('制定教課計畫・選教案')).toBeInTheDocument();
    expect(screen.getByText('快速無線投影（極簡簡報）')).toBeInTheDocument();
    expect(
      screen.getByText('免複雜控台，立即投影教材與白板，課中可一鍵展開完整翻轉功能'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText('快速無線投影（極簡簡報）'));
    expect(screen.getByText('快速無線投影開課設定')).toBeInTheDocument();
    const select = screen.getByLabelText('選擇教案') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('l1'));
    fireEvent.click(screen.getByRole('button', { name: '開始快速無線投影' }));
    await waitFor(() => expect(screen.getByText('授課畫面')).toBeInTheDocument());
    const sessionCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/sessions') && init?.method === 'POST',
    );
    expect(JSON.parse(String(sessionCall?.[1]?.body))).toMatchObject({
      lessonId: 'l1',
      startMode: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
    });
    expect(JSON.parse(sessionStorage.getItem('comclass.lead.s-quick') ?? '{}')).toMatchObject({
      quickPresentation: true,
      deliveryMode: 'general',
    });
  });

  it('無教案時可一鍵建立空白 presentation 教案並直接開課', async () => {
    setToken('teacher-token');
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/lessons') && init?.method === 'POST') {
        return json({ id: 'l-blank', title: '快速無線投影簡報' }, 201);
      }
      if (url.endsWith('/lessons')) return json([]);
      if (url.endsWith('/courses')) return json([]);
      if (url.endsWith('/sessions') && init?.method === 'POST') {
        return json(
          {
            sessionId: 's-blank',
            participantId: 'p1',
            joinCode: 'ABC234',
            pairingCode: '654321',
            wsToken: 'lead-token',
            status: 'live',
            activeBlockId: 'b1',
            deliveryMode: 'general',
            auditPolicy: 'enrolled_only',
            auditCode: null,
          },
          201,
        );
      }
      return json(null);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderStartDialog('teacher');

    fireEvent.click(screen.getByText('快速無線投影（極簡簡報）'));
    const createBlank = await screen.findByRole('button', {
      name: '建立空白快速簡報並直接進教室',
    });
    fireEvent.click(createBlank);
    await waitFor(() => expect(screen.getByText('授課畫面')).toBeInTheDocument());
    const lessonCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/lessons') && init?.method === 'POST',
    );
    const lessonBody = JSON.parse(String(lessonCall?.[1]?.body));
    expect(lessonBody.title).toBe('快速無線投影簡報');
    expect(lessonBody.ast.blocks[0].type).toBe('presentation');
    expect(lessonBody.ast.blocks[0].phase).toBe('in_class');
    expect(lessonBody.ast.blocks[0].payload.slides[0].markdown).toContain(
      '展開完整翻轉控台',
    );
    const sessionCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).endsWith('/sessions') && init?.method === 'POST',
    );
    expect(JSON.parse(String(sessionCall?.[1]?.body))).toMatchObject({
      lessonId: 'l-blank',
      startMode: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
    });
    expect(JSON.parse(sessionStorage.getItem('comclass.lead.s-blank') ?? '{}')).toMatchObject({
      quickPresentation: true,
    });
  });

  it('一般教室仍寫入 quickPresentation false，學生端看不到快速無線投影', async () => {
    setToken('teacher-token');
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/lessons')) {
        return json([{ id: 'l1', title: '水的循環', subject: '自然', gradeBand: '國中' }]);
      }
      if (url.endsWith('/courses')) return json([]);
      if (url.endsWith('/sessions') && init?.method === 'POST') {
        return json(
          {
            sessionId: 's-general',
            participantId: 'p1',
            joinCode: 'ABC234',
            pairingCode: '654321',
            wsToken: 'lead-token',
            status: 'live',
            activeBlockId: 'b1',
            deliveryMode: 'general',
            auditPolicy: 'enrolled_only',
            auditCode: null,
          },
          201,
        );
      }
      return json(null);
    });
    vi.stubGlobal('fetch', fetchMock);
    const view = renderStartDialog('teacher');
    fireEvent.click(screen.getByText('一般教室（軟體廣播＋LMS）'));
    const select = screen.getByLabelText('選擇教案') as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1));
    fireEvent.change(select, { target: { value: 'l1' } });
    fireEvent.click(screen.getByRole('button', { name: '建立並進入教室' }));
    await waitFor(() => expect(screen.getByText('授課畫面')).toBeInTheDocument());
    expect(JSON.parse(sessionStorage.getItem('comclass.lead.s-general') ?? '{}')).toMatchObject({
      quickPresentation: false,
    });
    view.unmount();

    setToken('student-token');
    renderStartDialog('student');
    expect(screen.queryByText(/快速無線投影/)).toBeNull();
    expect(screen.queryByText('一般教室（軟體廣播＋LMS）')).toBeNull();
    expect(screen.queryByText('線上教室（多方視訊會議）')).toBeNull();
  });
});

describe('P1-4 極簡投影模式（LeadBridgeLayout）', () => {
  beforeEach(() => {
    setToken('teacher-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const url = String(input);
        if (url.includes('/field-assets')) return json([]);
        if (url.includes('/field-guest')) return json({ invites: [], guests: [] });
        if (url.includes('/community/groups')) return json({ enabled: false, groups: [] });
        if (url.includes('/remote-roster')) return json({ students: [] });
        if (url.includes('/remote/waiting')) return json({ waiting: [] });
        if (url.includes('/speaking')) return json({ pending: [], allowed: [] });
        if (url.includes('/attendance')) return json({ attendance: [] });
        if (url.includes('/recordings')) return json({ recordings: [] });
        if (url.includes('/ai-settings')) return json({ enabled: false, maxHintLevel: 1 });
        if (url.includes('/sessions') && !url.includes('/enter')) return json([]);
        return json(null);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('未帶 quickPresentation 時維持完整三欄與九宮格，並提供極簡投影模式切換', () => {
    renderConsole(makeState());
    expect(screen.getByText('授課主舞台')).toBeInTheDocument();
    expect(screen.getByText('本班小組九宮格')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^外景/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上一單元' })).toBeNull();
    const toggle = screen.getByRole('button', { name: '極簡投影模式' });
    expect(toggle.className).toContain('min-h-12');
  });

  it('quickPresentation true 單班時顯示極簡投影列、不渲染九宮格，可展開完整控台並再切回', async () => {
    window.sessionStorage.setItem(
      'comclass.lead.s1',
      JSON.stringify({ sessionId: 's1', token: 'lead-token', quickPresentation: true }),
    );
    const { onSendCommand } = renderConsole(makeState());
    expect(screen.getByText('第 1 / 2 單元')).toBeInTheDocument();
    const previous = screen.getByRole('button', { name: '上一單元' });
    const next = screen.getByRole('button', { name: '下一單元' });
    expect(previous).toBeDisabled();
    expect(next).not.toBeDisabled();
    fireEvent.click(next);
    expect(onSendCommand).toHaveBeenCalledWith('control.goto_block', { blockId: 'b2' });

    expect(screen.getByRole('button', { name: '開啟共用白板' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展開完整翻轉控台' })).toBeInTheDocument();
    expect(screen.queryByText('本班小組九宮格')).toBeNull();
    expect(screen.queryByText('授課主舞台')).toBeNull();
    expect(screen.queryByText('教學時間軸')).toBeNull();
    expect(screen.queryByText('本班即時動態')).toBeNull();
    const mediaNode = screen.getByTestId('media-room-mock');

    fireEvent.click(screen.getByRole('button', { name: '展開完整翻轉控台' }));
    expect(screen.getByText('授課主舞台')).toBeInTheDocument();
    expect(screen.getByText('本班小組九宮格')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上一單元' })).toBeNull();
    expect(screen.getByTestId('media-room-mock')).toBe(mediaNode);
    expect(JSON.parse(sessionStorage.getItem('comclass.lead.s1') ?? '{}').quickPresentation).toBe(
      false,
    );

    fireEvent.click(screen.getByRole('button', { name: '極簡投影模式' }));
    expect(screen.getByText('第 1 / 2 單元')).toBeInTheDocument();
    expect(screen.queryByText('本班小組九宮格')).toBeNull();
    expect(screen.getByTestId('media-room-mock')).toBe(mediaNode);
    expect(JSON.parse(sessionStorage.getItem('comclass.lead.s1') ?? '{}').quickPresentation).toBe(
      true,
    );
  });

  it('isBridge true 時自動展開完整三欄控台', async () => {
    window.sessionStorage.setItem(
      'comclass.lead.s1',
      JSON.stringify({ sessionId: 's1', token: 'lead-token', quickPresentation: true }),
    );
    const state = makeState({
      bridgeActive: true,
      leadClassGroupId: 'c1',
      classGroups: [
        {
          classGroupId: 'c1',
          memberOrgId: 'org-1',
          classLabel: '高一甲',
          scope: 'same_school',
          isCurrentLead: true,
          isOriginHost: true,
          micActive: false,
          speakRequested: false,
          localPracticePaused: false,
          studentsLocked: false,
          connectedCount: 1,
        },
        {
          classGroupId: 'c2',
          memberOrgId: 'org-2',
          classLabel: '花蓮鳳林一年忠班',
          scope: 'cross_school',
          isCurrentLead: false,
          isOriginHost: false,
          micActive: false,
          speakRequested: false,
          localPracticePaused: false,
          studentsLocked: false,
          connectedCount: 2,
        },
      ],
    });
    renderConsole(state);
    expect(screen.getByText('授課主舞台')).toBeInTheDocument();
    expect(screen.getByText('本班小組九宮格')).toBeInTheDocument();
    expect(screen.queryByText('第 1 / 2 單元')).toBeNull();
    await waitFor(() =>
      expect(JSON.parse(sessionStorage.getItem('comclass.lead.s1') ?? '{}').quickPresentation).toBe(
        false,
      ),
    );
  });
});
