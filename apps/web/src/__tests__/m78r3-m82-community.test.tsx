import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { ModuleFlagsProvider } from '../components/ui/ModuleGate.js';
import { CommunityWorkspace } from '../components/community/CommunityWorkspace.js';

const ALL_FLAGS = {
  remote_video: true,
  recording_makeup: true,
  ai_tutor: true,
  field_capture: true,
  learning_community: true,
  student_group_start: true,
  content_market: true,
  student_open_resources: true,
  portfolio_draft: false,
  parent_digest: false,
  self_assessment_errorlog: false,
  self_directed_plan: true,
  peer_review: false,
  hub_commerce: false,
};

function authValue(role: UserRole): AuthContextValue {
  return {
    user: {
      id: role === 'student' ? 'stu-1' : 'tea-1',
      orgId: 'org-1',
      email: `${role}@example.tw`,
      displayName: role === 'student' ? '王小明' : '林老師',
      role,
    },
    org: { id: 'org-1', slug: 'example', name: '示範學校', plan: 'free_edu', createdAt: '' },
    loading: false,
    error: null,
    refresh: async () => {},
    logout: vi.fn(),
  };
}

function withAuth(role: UserRole, node: ReactNode) {
  return (
    <MemoryRouter initialEntries={['/teacher/community']}>
      <ToastProvider>
        <AuthContext.Provider value={authValue(role)}>
          <ModuleFlagsProvider>{node}</ModuleFlagsProvider>
        </AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    blob: async () => new Blob([JSON.stringify(body)]),
  } as unknown as Response);
}

const GROUP = {
  id: 'group-1',
  name: '測試班級交流群',
  kind: 'course',
  courseId: 'course-1',
  sessionId: null,
  mode: 'discussion',
  autoCloseAt: null,
  isClosed: false,
  memberCount: 3,
  myRole: 'teacher',
  unreadCount: 2,
  lastMessage: {
    id: 'm1',
    content: '上週的作業呢？',
    senderDisplayName: '王小明',
    createdAt: '2026-12-15T08:00:00.000Z',
  },
  pinnedAnnouncement: null,
  prefs: {
    groupId: 'group-1',
    sortOrder: 0,
    stickyNoteText: null,
    stickyNoteColor: null,
    updatedAt: '2026-12-15T08:00:00.000Z',
  },
};

const GROUP_DETAIL = {
  ...GROUP,
  pins: [],
  members: [
    { userId: 'tea-1', displayName: '林老師', memberRole: 'teacher' },
    { userId: 'stu-1', displayName: '王小明', memberRole: 'student' },
  ],
};

/** 可控的假 WebSocket */
class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 1;
  sent: string[] = [];
  private listeners = new Map<string, ((event: unknown) => void)[]>();

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.emit('open', {}));
  }

  addEventListener(type: string, handler: (event: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, handler: (event: unknown) => void) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item !== handler),
    );
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.emit('close', {});
  }

  private emit(type: string, event: unknown) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }

  /** 模擬伺服器事件 */
  serverMessage(payload: unknown) {
    this.emit('message', { data: JSON.stringify(payload) });
  }
}

function installFetch(overrides: Record<string, unknown> = {}, flags: Record<string, boolean> = ALL_FLAGS) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const mock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({
      url,
      method,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    for (const [pattern, body] of Object.entries(overrides)) {
      if (url.includes(pattern)) return json(body);
    }
    if (url.endsWith('/me/module-flags')) {
      return json({
        defaultModuleFlags: flags,
        courseModuleFlags: null,
        effectiveModuleFlags: flags,
      });
    }
    if (url.endsWith('/community/groups') && method === 'GET') {
      return json({ enabled: true, groups: [GROUP] });
    }
    if (url.endsWith('/community/groups/group-1') && method === 'GET') {
      return json(GROUP_DETAIL);
    }
    if (url.includes('/community/groups/group-1/messages') && method === 'GET') {
      return json({ messages: [], hasMore: false });
    }
    if (url.includes('/community/groups/group-1/files') && method === 'GET') {
      return json({ files: [], hasMore: false });
    }
    if (url.endsWith('/community/groups/group-1/read') && method === 'POST') {
      return json({ unreadCount: 0 });
    }
    if (url.endsWith('/community/groups/group-1/ws-token') && method === 'POST') {
      return json({ wsToken: 'ws-token-1', expiresInSeconds: 600 });
    }
    if (url.includes('/community/groups/group-1/messages') && method === 'POST') {
      return json({
        id: 'msg-new',
        groupId: 'group-1',
        senderUserId: 'tea-1',
        senderDisplayName: '林老師',
        senderRole: 'teacher',
        kind: 'message',
        content: '收到',
        attachments: [],
        editedAt: null,
        deletedAt: null,
        createdAt: '2026-12-15T09:00:00.000Z',
        pinId: null,
      });
    }
    return json(null);
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

describe('M8.2 學習交流社群：權限裁切、WS 事件與附件流程', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    setToken('test-token');
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('教師視角渲染教師控制項', async () => {
    installFetch();
    const user = userEvent.setup();
    render(withAuth('teacher', <CommunityWorkspace role="teacher" />));

    await user.click(await screen.findByRole('button', { name: /^測試班級交流群/ }));

    await waitFor(() => expect(screen.getByText('群組立即開課')).toBeInTheDocument());
    expect(screen.getByText('發布置頂公告')).toBeInTheDocument();
    expect(screen.getByText('公告模式')).toBeInTheDocument();
    expect(screen.getByText('延長／設定關閉時間')).toBeInTheDocument();
    expect(screen.getByText('通訊錄選員建群')).toBeInTheDocument();
  });

  it('學生視角的 DOM 完全沒有教師控制項', async () => {
    installFetch();
    const user = userEvent.setup();
    render(withAuth('student', <CommunityWorkspace role="student" />));

    await user.click(await screen.findByRole('button', { name: /^測試班級交流群/ }));

    await waitFor(() => expect(screen.getByText('即時對話')).toBeInTheDocument());
    expect(screen.queryByText('群組立即開課')).not.toBeInTheDocument();
    expect(screen.queryByText('發布置頂公告')).not.toBeInTheDocument();
    expect(screen.queryByText('公告模式')).not.toBeInTheDocument();
    expect(screen.queryByText('延長／設定關閉時間')).not.toBeInTheDocument();
    expect(screen.queryByText('通訊錄選員建群')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toContain('立即開課');
    expect(document.body.textContent ?? '').not.toContain('公告派發');
  });

  it('WS 事件會插入新訊息，送出訊息會帶冪等鍵', async () => {
    const calls = installFetch();
    const user = userEvent.setup();
    render(withAuth('teacher', <CommunityWorkspace role="teacher" />));

    await user.click(await screen.findByRole('button', { name: /^測試班級交流群/ }));
    await waitFor(() => expect(FakeWebSocket.instances.length).toBeGreaterThan(0));

    const socket = FakeWebSocket.instances[0]!;
    expect(socket.url).toContain('/ws/community/group-1?token=ws-token-1');
    expect(socket.url).not.toContain('test-token');

    act(() => {
      socket.serverMessage({
        type: 'community.message.created',
        message: {
          id: 'msg-ws',
          groupId: 'group-1',
          senderUserId: 'stu-1',
          senderDisplayName: '王小明',
          senderRole: 'student',
          kind: 'message',
          content: '老師好，請問作業是第幾頁？',
          attachments: [],
          editedAt: null,
          deletedAt: null,
          createdAt: '2026-12-15T09:10:00.000Z',
          pinId: null,
        },
      });
    });

    await waitFor(() =>
      expect(screen.getByText('老師好，請問作業是第幾頁？')).toBeInTheDocument(),
    );

    await user.type(screen.getByLabelText('輸入群組訊息'), '收到，謝謝');
    await user.click(screen.getByRole('button', { name: '送出訊息' }));

    await waitFor(() => {
      const send = calls.find(
        (call) => call.method === 'POST' && call.url.endsWith('/community/groups/group-1/messages'),
      );
      expect(send).toBeDefined();
      expect(send?.body).toMatchObject({ content: '收到，謝謝' });
      expect(String((send?.body as { clientMutationId?: string }).clientMutationId)).toMatch(
        /^[0-9a-f-]{36}$/,
      );
    });
  });

  it('learning_community 關閉時只渲染說明卡，不渲染社群功能', async () => {
    installFetch({}, { ...ALL_FLAGS, learning_community: false });
    render(withAuth('teacher', <CommunityWorkspace role="teacher" />));

    expect(
      await screen.findByText('目前學校已關閉學習交流社群'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('群組清單')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '附加檔案' })).not.toBeInTheDocument();
  });

  it('student_group_start 關閉時學生沒有發起小組討論入口，開啟時才有', async () => {
    const user = userEvent.setup();
    installFetch({}, { ...ALL_FLAGS, student_group_start: false });
    const first = render(withAuth('student', <CommunityWorkspace role="student" />));
    await screen.findByText('交流群組');
    expect(screen.queryByRole('button', { name: '發起同班小組討論' })).not.toBeInTheDocument();
    first.unmount();

    installFetch({}, { ...ALL_FLAGS, student_group_start: true });
    render(withAuth('student', <CommunityWorkspace role="student" />));
    expect(
      await screen.findByRole('button', { name: '發起同班小組討論' }),
    ).toBeInTheDocument();
    void user;
  });

  it('附件上傳流程：建立附件 → PUT 上傳 → finalize → 送出訊息', async () => {
    const calls = installFetch({
      '/community/groups/group-1/attachments': {
        attachment: {
          id: 'att-1',
          groupId: 'group-1',
          messageId: null,
          uploaderUserId: 'tea-1',
          uploaderDisplayName: '林老師',
          kind: 'file',
          fileName: 'note.txt',
          mimeType: 'text/plain',
          sizeBytes: 12,
          durationMs: null,
          status: 'pending',
          exifStripped: false,
          pinId: null,
          createdAt: '2026-12-15T09:20:00.000Z',
          expiresAt: null,
        },
        uploadUrl: 'https://upload.example/att-1',
        expiresInSeconds: 300,
      },
      '/attachments/att-1/finalize': { id: 'att-1', status: 'scanning' },
    });
    const user = userEvent.setup();
    render(withAuth('teacher', <CommunityWorkspace role="teacher" />));

    await user.click(await screen.findByRole('button', { name: /^測試班級交流群/ }));
    await waitFor(() => expect(screen.getByLabelText('輸入群組訊息')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: '附加檔案' }));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByLabelText('選擇要上傳的檔案');
    const file = new File(['hello world!'], 'note.txt', { type: 'text/plain' });
    await user.upload(input, file);
    await user.click(within(dialog).getByRole('button', { name: '開始上傳' }));

    await waitFor(() => {
      const finalize = calls.find((call) => call.url.includes('/attachments/att-1/finalize'));
      expect(finalize).toBeDefined();
    });
    expect(calls.some((call) => call.method === 'PUT' && call.url === 'https://upload.example/att-1')).toBe(
      true,
    );
    await waitFor(() => {
      const send = calls.find(
        (call) => call.method === 'POST' && call.url.endsWith('/community/groups/group-1/messages'),
      );
      expect(send?.body).toMatchObject({ attachmentIds: ['att-1'] });
    });
  });
});
