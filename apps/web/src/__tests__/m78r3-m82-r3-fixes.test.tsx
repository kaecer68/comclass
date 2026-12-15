import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { CommunityGroup, Course, ProjectedRoomState, UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { ModuleFlagsProvider } from '../components/ui/ModuleGate.js';
import { CommunityWorkspace } from '../components/community/CommunityWorkspace.js';
import { MessageItem } from '../components/community/MessageItem.js';
import { PinnedStack } from '../components/community/PinnedStack.js';
import { ChatComposer } from '../components/community/ChatComposer.js';
import { ChatHeader } from '../components/community/ChatHeader.js';
import { CalendarMonthView } from '../components/calendar/CalendarMonthView.js';
import { SchedulePageView } from '../components/schedule/SchedulePageView.js';
import { ScheduleDayList } from '../components/schedule/ScheduleDayList.js';
import { ModuleFlagsPanel } from '../components/module-flags/ModuleFlagsPanel.js';
import { CourseModuleFlagsPanel } from '../components/module-flags/CourseModuleFlagsPanel.js';
import { LeadConsolePage } from '../pages/LeadConsolePage.js';

/**
 * @testing-library/react 的 waitFor 只認得全域 `jest` 物件；
 * vitest 用 `vi`，這裡把兩者接起來，fake timers 的等待才不會卡死。
 */
(globalThis as unknown as { jest: typeof vi }).jest = vi;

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

function makeGroup(id: string, name: string, sortOrder = 0): CommunityGroup {
  return {
    id,
    name,
    kind: 'course',
    courseId: 'course-1',
    sessionId: null,
    mode: 'discussion',
    autoCloseAt: null,
    isClosed: false,
    memberCount: 3,
    myRole: 'teacher',
    unreadCount: 0,
    lastMessage: null,
    pinnedAnnouncement: null,
    prefs: {
      groupId: id,
      sortOrder,
      stickyNoteText: null,
      stickyNoteColor: null,
      updatedAt: '2026-12-15T08:00:00.000Z',
    },
  };
}

const GROUP_A = makeGroup('group-a', '甲群組');
const GROUP_B = makeGroup('group-b', '乙群組');
const GROUP_C = makeGroup('group-c', '丙群組');

const ATTACHMENT_PENDING = {
  id: 'att-1',
  groupId: 'group-a',
  messageId: 'msg-1',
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
  createdAt: '2026-12-15T09:00:00.000Z',
  expiresAt: null,
};

const ATTACHMENT_READY = { ...ATTACHMENT_PENDING, status: 'ready' };

const MESSAGE_WITH_ATTACHMENT = {
  id: 'msg-1',
  groupId: 'group-a',
  senderUserId: 'tea-1',
  senderDisplayName: '林老師',
  senderRole: 'teacher',
  kind: 'message',
  content: '檔案在這裡',
  attachments: [ATTACHMENT_PENDING],
  editedAt: null,
  deletedAt: null,
  createdAt: '2026-12-15T09:00:00.000Z',
  pinId: null,
};

const GROUP_DETAIL = {
  ...GROUP_A,
  pins: [],
  members: [
    { userId: 'tea-1', displayName: '林老師', memberRole: 'teacher' },
    { userId: 'stu-1', displayName: '王小明', memberRole: 'student' },
  ],
};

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

  serverMessage(payload: unknown) {
    this.emit('message', { data: JSON.stringify(payload) });
  }
}

/** 社群 API 的假回應（可覆寫單一路徑） */
function installCommunityFetch(overrides: Record<string, unknown> = {}) {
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
        defaultModuleFlags: ALL_FLAGS,
        courseModuleFlags: null,
        effectiveModuleFlags: ALL_FLAGS,
      });
    }
    if (url.endsWith('/community/groups') && method === 'GET') {
      return json({ enabled: true, groups: [GROUP_A, GROUP_B, GROUP_C] });
    }
    if (url.endsWith('/community/groups') && method === 'POST') {
      return json(GROUP_A);
    }
    if (url.endsWith('/community/groups/group-a') && method === 'GET') {
      return json(GROUP_DETAIL);
    }
    if (url.includes('/community/groups/group-a/messages') && method === 'GET') {
      return json({ messages: [MESSAGE_WITH_ATTACHMENT], hasMore: false });
    }
    if (url.includes('/community/groups/group-a/files') && method === 'GET') {
      return json({ files: [], hasMore: false });
    }
    if (url.includes('/community/attachments/att-1') && method === 'GET') {
      return json({ ...ATTACHMENT_READY, url: null });
    }
    if (url.endsWith('/community/groups/group-a/read') && method === 'POST') {
      return json({ unreadCount: 0 });
    }
    if (url.endsWith('/community/groups/group-a/ws-token') && method === 'POST') {
      return json({ wsToken: 'ws-token-1', expiresInSeconds: 600 });
    }
    if (url.includes('/community/classmates') && method === 'GET') {
      return json({
        contacts: [{ id: 'stu-2', displayName: '王小美', role: 'student' }],
      });
    }
    if (url.endsWith('/api/v1/courses') || url.endsWith('/courses')) {
      return json([{ id: 'course-1', name: '自然課' }]);
    }
    if (url.includes('/admin/module-flags')) {
      return json({ defaultModuleFlags: ALL_FLAGS });
    }
    if (url.includes('/field-assets')) return json([]);
    return json(null);
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

describe('M7.8 R3＋M8.2 驗收回饋修正：權限、版面與互動', () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    setToken('test-token');
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('教師對學生訊息有置頂／撤銷置頂／移除鈕', () => {
    render(
      <MessageItem
        message={{
          id: 'msg-stu',
          groupId: 'group-a',
          senderUserId: 'stu-1',
          senderDisplayName: '王小明',
          senderRole: 'student',
          kind: 'message',
          content: '老師好',
          attachments: [],
          editedAt: null,
          deletedAt: null,
          createdAt: '2026-12-15T09:00:00.000Z',
          pinId: null,
        }}
        currentUserId="tea-1"
        canPin
        canUnpin={false}
        canEdit={false}
        canRecall={false}
        canRemove
      />,
    );

    expect(screen.getByRole('button', { name: '置頂此訊息' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '移除此訊息（保留稽核紀錄）' })).toBeInTheDocument();
  });

  it('自己訊息的氣泡依發言者角色分色', () => {
    const { rerender } = render(
      <MessageItem
        message={{
          id: 'msg-mine',
          groupId: 'group-a',
          senderUserId: 'stu-1',
          senderDisplayName: '王小明',
          senderRole: 'student',
          kind: 'message',
          content: '同學的訊息',
          attachments: [],
          editedAt: null,
          deletedAt: null,
          createdAt: '2026-12-15T09:00:00.000Z',
          pinId: null,
        }}
        currentUserId="stu-1"
        canPin={false}
        canUnpin={false}
        canEdit={false}
        canRecall={false}
        canRemove={false}
      />,
    );

    expect(screen.getByText('同學的訊息').parentElement?.className).toContain('bg-role-student');

    rerender(
      <MessageItem
        message={{
          id: 'msg-mine',
          groupId: 'group-a',
          senderUserId: 'tea-1',
          senderDisplayName: '林老師',
          senderRole: 'teacher',
          kind: 'message',
          content: '同學的訊息',
          attachments: [],
          editedAt: null,
          deletedAt: null,
          createdAt: '2026-12-15T09:00:00.000Z',
          pinId: null,
        }}
        currentUserId="tea-1"
        canPin={false}
        canUnpin={false}
        canEdit={false}
        canRecall={false}
        canRemove={false}
      />,
    );

    expect(screen.getByText('同學的訊息').parentElement?.className).toContain('bg-role-teacher');
  });

  it('行事曆月檢視：日期格、事件列與事件鈕都收斂溢位', () => {
    const { container } = render(
      <CalendarMonthView
        events={[
          {
            id: 'cal-1',
            orgId: 'org-1',
            title: '全校運動會',
            category: 'activity',
            startAt: '2026-12-17T00:00:00.000Z',
            endAt: '2026-12-17T15:59:00.000Z',
            visibility: 'public',
            location: '操場',
          },
        ]}
        month={new Date('2026-12-01T00:00:00.000Z')}
      />,
    );

    const cell = container.querySelector('.grid-cols-7 > div:nth-child(8)');
    expect(cell?.className).toContain('overflow-hidden');
    expect(cell?.className).toContain('min-w-0');

    const eventItem = container.querySelector('li.min-w-0');
    expect(eventItem?.className).toContain('w-full');
    expect(eventItem?.className).toContain('overflow-hidden');

    const eventButton = container.querySelector('li.min-w-0 button');
    expect(eventButton?.className).toContain('w-full');
    expect(eventButton?.className).toContain('overflow-hidden');
  });

  it('群組輸入列：桌機改為 static（不再浮在對話之上）', () => {
    const { container } = render(
      <ChatComposer
        disabled={false}
        onSend={() => undefined}
        onAttachRequest={() => undefined}
        onVoiceStart={() => undefined}
        recording={false}
        onRecordingCancel={() => undefined}
        onRecordingSubmit={() => undefined}
      />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('sticky');
    expect(wrapper.className).toContain('lg:static');
  });

  it('群組排序：上移後以連續索引 0..N-1 PATCH，交換兩個 0 也會換位', async () => {
    const calls = installCommunityFetch();
    const user = userEvent.setup();
    render(withAuth('teacher', <CommunityWorkspace role="teacher" />));

    await user.click(await screen.findByRole('button', { name: /^乙群組/ }));
    await user.click(screen.getByRole('button', { name: '將 乙群組 上移' }));

    await waitFor(() => {
      const prefs = calls.filter(
        (call) => call.method === 'PATCH' && call.url.includes('/community/groups/') && call.url.includes('/prefs'),
      );
      expect(prefs.length).toBeGreaterThan(0);
      const orders = prefs.map((call) => (call.body as { sortOrder: number }).sortOrder);
      expect(orders).toEqual([1, 2]);
    });
  });

  it('教師排課頁會載入可管理班級（新增排課有班級選項）', async () => {
    const calls = installCommunityFetch();
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <SchedulePageView role="teacher" />
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(calls.some((call) => call.url.endsWith('/api/v1/courses'))).toBe(true);
    });

    await user.click(screen.getByRole('button', { name: '新增排課' }));
    const dialog = await screen.findByRole('dialog');
    const select = within(dialog).getByLabelText('班級') as HTMLSelectElement;
    await waitFor(() => {
      expect(within(select).getByRole('option', { name: '自然課' })).toBeInTheDocument();
    });
  });

  it('學生建群直接帶 autoCloseAt，不呼叫僅教師可用的群組 PATCH', async () => {
    const calls = installCommunityFetch();
    const user = userEvent.setup();
    render(withAuth('student', <CommunityWorkspace role="student" />));

    await user.click(await screen.findByRole('button', { name: '發起同班小組討論' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('同班'), 'course-1');
    await user.type(within(dialog).getByLabelText('群組名稱'), '自然課小組');
    await user.click(await within(dialog).findByLabelText('王小美'));
    await user.click(within(dialog).getByRole('button', { name: '建立小組討論群' }));

    await waitFor(() => {
      const post = calls.find(
        (call) => call.method === 'POST' && call.url.endsWith('/community/groups'),
      );
      expect(post).toBeDefined();
      expect(post?.body).toMatchObject({ name: '自然課小組', courseId: 'course-1' });
      expect(typeof (post?.body as { autoCloseAt?: string }).autoCloseAt).toBe('string');
    });

    expect(
      calls.some(
        (call) => call.method === 'PATCH' && /\/community\/groups\/[^/]+$/.test(call.url),
      ),
    ).toBe(false);
  });

  it('班級模組微調只標示實際覆寫的鍵', async () => {
    installCommunityFetch({
      '/courses/course-1/module-flags': {
        defaultModuleFlags: ALL_FLAGS,
        courseModuleFlags: { learning_community: true },
        effectiveModuleFlags: { ...ALL_FLAGS, learning_community: true },
      },
    });
    render(
      <ToastProvider>
        <CourseModuleFlagsPanel
          courses={[{ id: 'course-1', name: '自然課' }] as unknown as Course[]}
        />
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(14));
    expect(screen.getAllByText('本班覆寫')).toHaveLength(1);
    expect(screen.getAllByText('繼承全校預設')).toHaveLength(13);
  });

  it('置頂堆疊：教師公告不列入置頂留言待處理', () => {
    render(
      <PinnedStack
        pinnedAnnouncement={{
          id: 'msg-ann',
          content: '明天交作業',
          senderDisplayName: '林老師',
          createdAt: '2026-12-15T08:00:00.000Z',
        }}
        pins={[
          {
            id: 'pin-ann',
            groupId: 'group-a',
            targetType: 'message',
            targetMessageId: 'msg-ann',
            targetAttachmentId: null,
            pinnedByUserId: 'tea-1',
            pinnedByDisplayName: '林老師',
            pinnedByRole: 'teacher',
            createdAt: '2026-12-15T08:00:00.000Z',
          },
          {
            id: 'pin-stu',
            groupId: 'group-a',
            targetType: 'message',
            targetMessageId: 'msg-stu',
            targetAttachmentId: null,
            pinnedByUserId: 'stu-1',
            pinnedByDisplayName: '王小明',
            pinnedByRole: 'student',
            createdAt: '2026-12-15T08:10:00.000Z',
          },
        ]}
        messages={[
          {
            id: 'msg-ann',
            groupId: 'group-a',
            senderUserId: 'tea-1',
            senderDisplayName: '林老師',
            senderRole: 'teacher',
            kind: 'announcement',
            content: '明天交作業',
            attachments: [],
            editedAt: null,
            deletedAt: null,
            createdAt: '2026-12-15T08:00:00.000Z',
            pinId: 'pin-ann',
          },
          {
            id: 'msg-stu',
            groupId: 'group-a',
            senderUserId: 'stu-1',
            senderDisplayName: '王小明',
            senderRole: 'student',
            kind: 'message',
            content: '同學的問題',
            attachments: [],
            editedAt: null,
            deletedAt: null,
            createdAt: '2026-12-15T08:10:00.000Z',
            pinId: 'pin-stu',
          },
        ]}
        currentUserId={null}
        canManage={false}
      />,
    );

    const region = screen.getByRole('region', { name: '待處理置頂留言' });
    expect(within(region).getByText('置頂留言待處理（1 則）')).toBeInTheDocument();
    expect(within(region).getAllByRole('listitem')).toHaveLength(1);
    expect(within(region).queryByText('明天交作業')).not.toBeInTheDocument();
  });

  it('附件在安全掃描中會自動輪詢並更新狀態', async () => {
    vi.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const calls = installCommunityFetch();
    render(withAuth('teacher', <CommunityWorkspace role="teacher" />));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    await user.click(screen.getByRole('button', { name: /^甲群組/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(screen.getByText('安全掃描中…')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(
      calls.some((call) => call.method === 'GET' && call.url.includes('/community/attachments/att-1')),
    ).toBe(true);
    expect(screen.getByText('已通過安全掃描・365 天有效')).toBeInTheDocument();
  });

  it('課堂結束後可一鍵建立課堂交流群組', async () => {
    const endedState: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'lead',
      status: 'ended',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 3,
      activeBlockId: 'b1',
      activeBlock: null,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: false,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      pairingCode: '654321',
      joinCode: 'ABC234',
      participants: [],
    };

    class FakeSessionSocket extends FakeWebSocket {
      constructor(url: string) {
        super(url);
        queueMicrotask(() => {
          this.serverMessage({ type: 'state.snapshot', state: endedState });
        });
      }
    }
    vi.stubGlobal('WebSocket', FakeSessionSocket as unknown as typeof WebSocket);
    window.sessionStorage.setItem(
      'comclass.lead.s1',
      JSON.stringify({ token: 'ws-token', joinCode: 'ABC234', pairingCode: '654321' }),
    );

    const calls = installCommunityFetch();
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/sessions/s1/lead']}>
          <Routes>
            <Route path="/sessions/:id/lead" element={<LeadConsolePage />} />
            <Route path="/teacher/community" element={<div>教師交流群組頁</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await user.click(await screen.findByRole('button', { name: '建立課堂交流群組' }));

    await waitFor(() => {
      const post = calls.find(
        (call) => call.method === 'POST' && call.url.endsWith('/community/groups'),
      );
      expect(post?.body).toMatchObject({ sessionId: 's1' });
    });
    expect(await screen.findByText('教師交流群組頁')).toBeInTheDocument();
  });

  it('視覺細節：學校端模組開關不標繼承來源、返回鈕桌機隱藏、單日卡片不重複班級名', async () => {
    installCommunityFetch();
    render(
      <ToastProvider>
        <ModuleFlagsPanel />
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole('switch')).toHaveLength(14));
    expect(screen.queryByText('繼承全校預設')).not.toBeInTheDocument();

    const { unmount } = render(
      <ChatHeader
        group={GROUP_A}
        canManage={false}
        onBack={() => undefined}
      />,
    );
    const back = screen.getByRole('button', { name: '返回群組清單' });
    expect(back.className).toContain('lg:hidden');
    unmount();

    render(
      <ScheduleDayList
        items={[
          {
            id: 'sch-1',
            orgId: 'org-1',
            courseId: 'course-1',
            defaultLessonId: null,
            weekday: 1,
            periodNo: 1,
            startTime: '08:00',
            endTime: '08:40',
            roomLabel: '三年二班',
            sessionType: 'general',
            sessionTypeLabel: null,
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z',
            courseName: '自然課',
            subject: '自然',
            gradeBand: '國中',
            teacherDisplayName: '林老師',
            lessonTitle: null,
            courseColorKey: null,
            courseMemoLabel: null,
          },
        ]}
        weekdayLabelText="星期一"
      />,
    );
    expect(screen.getAllByText('自然課')).toHaveLength(1);
  });
});
