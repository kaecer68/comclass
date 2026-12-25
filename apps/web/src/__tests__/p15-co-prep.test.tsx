import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import { LessonASTSchema } from '@comclass/contracts';
import type { CommunityGroup, CommunityMessage, Lesson } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { ModuleFlagsProvider } from '../components/ui/ModuleGate.js';
import { StartClassDialog } from '../components/home/StartClassDialog.js';
import { TeacherCoPrepPage } from '../pages/teacher/TeacherCoPrepPage.js';

const apiMocks = vi.hoisted(() => ({
  listLessons: vi.fn(),
  getLesson: vi.fn(),
  updateLesson: vi.fn(),
  createLesson: vi.fn(),
  listCourses: vi.fn(),
  listCommunityGroups: vi.fn(),
  listCommunityMessages: vi.fn(),
  createCommunityMessage: vi.fn(),
  startCommunityClass: vi.fn(),
  getMyModuleFlags: vi.fn(),
}));

const hubMocks = vi.hoisted(() => ({
  listResources: vi.fn(),
  bridgeFork: vi.fn(),
}));

vi.mock('../lib/api-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api-client.js')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      ...apiMocks,
    },
  };
});

vi.mock('../lib/hub-api-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/hub-api-client.js')>();
  return {
    ...actual,
    hubApi: {
      ...actual.hubApi,
      ...hubMocks,
    },
  };
});

const teacherAuth: AuthContextValue = {
  user: {
    id: 'user-teacher',
    orgId: 'org-1',
    email: 'teacher@example.tw',
    displayName: '林老師',
    role: 'teacher',
  },
  org: { id: 'org-1', slug: 'example', name: '示範學校', plan: 'free_edu', createdAt: '' },
  loading: false,
  error: null,
  refresh: async () => {},
  logout: vi.fn(),
};

const lessonA: Lesson = {
  id: 'lesson-1',
  orgId: 'org-1',
  authorId: 'user-teacher',
  title: '潮間帶探究',
  subject: '自然科學',
  gradeBand: '國中',
  visibility: 'private',
  contentLicense: 'cc_by_sa',
  version: 1,
  ast: {
    schemaVersion: 1,
    blocks: [
      {
        id: 'b1',
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '潮間帶觀察',
        curriculumCodes: [],
        payload: {
          slides: [{ id: 'slide-1', title: '潮間帶', markdown: '原本的投影片正文' }],
        },
      },
      {
        id: 'b2',
        type: 'quiz',
        phase: 'in_class',
        order: 1,
        title: '潮間帶測驗',
        curriculumCodes: [],
        payload: {
          showResultAfterSubmit: true,
          questions: [
            {
              id: 'q1',
              kind: 'single_choice',
              prompt: '哪一種是潮間帶生物？',
              options: ['寄居蟹', '駱駝'],
              correctIndex: 0,
            },
          ],
        },
      },
    ],
  },
  forkedFromId: null,
  createdAt: '2026-12-20T08:00:00.000Z',
  updatedAt: '2026-12-20T08:00:00.000Z',
};

const forkedLesson: Lesson = {
  ...lessonA,
  id: 'forked-lesson-1',
  title: '恐龍化石互動課',
  forkedFromId: 'hub-version-1',
  ast: {
    schemaVersion: 1,
    blocks: [
      {
        id: 'forked-b1',
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '化石證據',
        curriculumCodes: [],
        payload: {
          slides: [{ id: 'forked-slide-1', title: '恐龍化石', markdown: '一起觀察化石證據' }],
        },
      },
    ],
  },
};

const group1: CommunityGroup = {
  id: '11111111-1111-7111-8111-111111111111',
  name: '夜間共備小隊',
  kind: 'custom',
  courseId: null,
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
    groupId: '11111111-1111-7111-8111-111111111111',
    sortOrder: 0,
    stickyNoteText: null,
    stickyNoteColor: null,
    updatedAt: '2026-12-20T08:00:00.000Z',
  },
};

const group2: CommunityGroup = {
  ...group1,
  id: '22222222-2222-7222-8222-222222222222',
  name: '自然領域共備',
  memberCount: 5,
};

const message1: CommunityMessage = {
  id: '33333333-3333-7333-8333-333333333333',
  groupId: group1.id,
  senderUserId: 'user-teacher',
  senderDisplayName: '林老師',
  senderRole: 'teacher',
  kind: 'message',
  content: '今晚一起改教案',
  attachments: [],
  editedAt: null,
  deletedAt: null,
  createdAt: '2026-12-20T11:00:00.000Z',
  pinId: null,
};

const hubResource = {
  id: 'hub-resource-1',
  authorId: 'hub-author',
  slug: 'dino',
  resourceType: 'interactive_video',
  title: '恐龍化石探究課',
  summary: '',
  subject: '自然科學',
  gradeBand: '國中',
  durationBucket: '15 分鐘',
  hardwareTier: 'projector_only',
  trustTier: 'ai_draft',
  aiProvenance: '',
  licenseType: 'cc_by',
  visibility: 'public' as const,
  commerceEligible: false,
  latestVersionId: 'hub-version-1',
  forkCount: 0,
  adoptedSchoolsCount: 0,
  adoptedCountiesCount: 0,
  status: 'active',
};

const hubResourceNoVersion = {
  ...hubResource,
  id: 'hub-resource-2',
  title: '尚未更新版本的資源',
  latestVersionId: null,
};

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="loc">{location.pathname}</p>;
}

function renderPrep(initialEntry = '/teacher/co-prep') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <AuthContext.Provider value={teacherAuth}>
          <Routes>
            <Route path="/teacher/co-prep" element={<TeacherCoPrepPage />} />
            <Route path="/teacher/co-prep/:lessonId" element={<TeacherCoPrepPage />} />
            <Route path="/sessions/:id/lead" element={<LocationProbe />} />
          </Routes>
        </AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function renderStart(role: 'teacher' | 'student', node?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/teacher']}>
      <ToastProvider>
        <AuthContext.Provider value={teacherAuth}>
          <ModuleFlagsProvider>
            <Routes>
              <Route
                path="/teacher"
                element={node ?? <StartClassDialog open onClose={vi.fn()} role={role} />}
              />
              <Route path="/teacher/co-prep" element={<LocationProbe />} />
            </Routes>
          </ModuleFlagsProvider>
        </AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  setToken('school-token');
  apiMocks.listLessons.mockResolvedValue([lessonA]);
  apiMocks.getLesson.mockResolvedValue(lessonA);
  apiMocks.updateLesson.mockImplementation(async (id: string, input: Partial<Lesson>) => ({
    ...lessonA,
    ...input,
    id,
  }));
  apiMocks.createLesson.mockResolvedValue({ id: 'created-1', title: '新共備教案' });
  apiMocks.listCourses.mockResolvedValue([]);
  apiMocks.listCommunityGroups.mockResolvedValue({ enabled: true, groups: [group1, group2] });
  apiMocks.listCommunityMessages.mockResolvedValue({ messages: [message1], hasMore: false });
  apiMocks.createCommunityMessage.mockResolvedValue({
    ...message1,
    id: '44444444-4444-7444-8444-444444444444',
    content: '我們先從匯入活教案開始',
  });
  apiMocks.startCommunityClass.mockResolvedValue({
    sessionId: 'sess-99',
    participantId: 'participant-99',
    joinCode: 'ABC234',
    pairingCode: '654321',
    wsToken: 'ws-token-99',
    status: 'live',
    activeBlockId: null,
    deliveryMode: 'online',
    auditPolicy: 'enrolled_only',
    auditCode: 'AUD9',
  });
  apiMocks.getMyModuleFlags.mockResolvedValue({
    effectiveModuleFlags: { remote_video: true, learning_community: true },
  });
  hubMocks.listResources.mockResolvedValue({
    items: [hubResource, hubResourceNoVersion],
    total: 2,
  });
  hubMocks.bridgeFork.mockResolvedValue({
    lessonId: forkedLesson.id,
    title: forkedLesson.title,
    licenseType: 'cc_by',
    forkedFromHubVersionId: 'hub-version-1',
  });
});

afterEach(() => {
  sessionStorage.clear();
});

describe('P1-5 Slice 2 課後居家遠距協同共備室', () => {
  it('載入既有教案、新增積木、上下重排並儲存呼叫 updateLesson（order 遞增且符合課程內容規格）', async () => {
    renderPrep();
    await waitFor(() => expect(apiMocks.listLessons).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('選擇校內既有教案'), {
      target: { value: 'lesson-1' },
    });
    expect(screen.getByLabelText('教案標題')).toHaveValue('潮間帶探究');

    fireEvent.click(screen.getByRole('button', { name: '探究任務' }));
    await waitFor(() =>
      expect(within(screen.getByTestId('co-prep-blocks')).getAllByRole('listitem')).toHaveLength(3),
    );
    let items = within(screen.getByTestId('co-prep-blocks')).getAllByRole('listitem');
    fireEvent.click(within(items[0]!).getByRole('button', { name: '下移' }));
    items = within(screen.getByTestId('co-prep-blocks')).getAllByRole('listitem');
    fireEvent.click(within(items[2]!).getByRole('button', { name: '上移' }));

    const presentationCard = screen.getByTestId('co-prep-block-b1');
    fireEvent.change(within(presentationCard).getByLabelText('投影片正文'), {
      target: { value: '更新後的投影片正文' },
    });
    fireEvent.click(screen.getByRole('button', { name: '儲存共備教案' }));

    await waitFor(() => expect(apiMocks.updateLesson).toHaveBeenCalledTimes(1));
    const [id, payload, token] = apiMocks.updateLesson.mock.calls[0] as [
      string,
      {
        title: string;
        visibility: string;
        contentLicense: string;
        ast: unknown;
      },
      string,
    ];
    expect(id).toBe('lesson-1');
    expect(token).toBe('school-token');
    expect(payload.title).toBe('潮間帶探究');
    expect(payload.visibility).toBe('private');
    expect(payload.contentLicense).toBe('cc_by_sa');
    const parsed = LessonASTSchema.parse(payload.ast);
    expect(parsed.blocks.map((block) => block.order)).toEqual([0, 1, 2]);
    expect(parsed.blocks.map((block) => block.type)).toEqual([
      'quiz',
      'inquiry_task',
      'presentation',
    ]);
    const presentation = parsed.blocks[2]!;
    expect(presentation.type).toBe('presentation');
    if (presentation.type === 'presentation') {
      expect(presentation.payload.slides[0]?.markdown).toBe('更新後的投影片正文');
    }
  });

  it('Learn Hub 活教案一鍵二創匯入呼叫 bridgeFork 並切換編輯新教案', async () => {
    apiMocks.listLessons
      .mockResolvedValueOnce([lessonA])
      .mockResolvedValueOnce([lessonA, forkedLesson]);
    renderPrep();
    const hubCard = await screen.findByTestId('hub-resource-hub-resource-1');
    const noVersionCard = screen.getByTestId('hub-resource-hub-resource-2');
    expect(within(noVersionCard).getByRole('button', { name: '一鍵二創匯入' })).toBeDisabled();
    expect(within(noVersionCard).getByText('此資源尚無可用版本，暫不可匯入。')).toBeInTheDocument();

    fireEvent.click(within(hubCard).getByRole('button', { name: '一鍵二創匯入' }));
    await waitFor(() =>
      expect(hubMocks.bridgeFork).toHaveBeenCalledWith({ hubVersionId: 'hub-version-1' }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('教案標題')).toHaveValue('恐龍化石互動課'),
    );
    expect(screen.getByText('已二創匯入校內教案')).toBeInTheDocument();
  });

  it('右側共備視訊條可收折展開、顯示訊息、冪等傳送並開啟共備視訊室', async () => {
    renderPrep();
    expect(await screen.findByTestId('coprep-video-strip')).toBeInTheDocument();
    expect(
      await screen.findByRole('option', { name: '夜間共備小隊（3 人）' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('今晚一起改教案')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '收折視訊條' }));
    expect(screen.queryByTestId('coprep-video-strip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '展開共備視訊條' }));
    expect(await screen.findByTestId('coprep-video-strip')).toBeInTheDocument();

    const messageInput = screen.getByLabelText('共備訊息');
    fireEvent.change(messageInput, { target: { value: '我們先從匯入活教案開始' } });
    fireEvent.click(screen.getByRole('button', { name: '傳送共備訊息' }));
    await waitFor(() =>
      expect(apiMocks.createCommunityMessage).toHaveBeenCalledWith(
        group1.id,
        expect.objectContaining({
          content: '我們先從匯入活教案開始',
          clientMutationId: expect.any(String),
        }),
        'school-token',
      ),
    );
    expect(messageInput).toHaveValue('');
    expect(await screen.findByText('我們先從匯入活教案開始')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '開啟共備視訊室' }));
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/sessions/sess-99/lead'));
    expect(
      JSON.parse(sessionStorage.getItem('comclass.lead.sess-99') ?? '{}'),
    ).toEqual({
      token: 'ws-token-99',
      deliveryMode: 'online',
      auditCode: 'AUD9',
    });
  });

  it('StartClassDialog 教師端新增課後遠距共備室並保留全部既有選項；學生端仍屏蔽', async () => {
    const teacherRender = renderStart('teacher');
    expect(await screen.findByText('課後遠距共備室')).toBeInTheDocument();
    expect(screen.getByText('一般教室（軟體廣播＋LMS）')).toBeInTheDocument();
    expect(screen.getByText('快速無線投影（極簡簡報）')).toBeInTheDocument();
    expect(screen.getByText('線上教室（多方視訊會議）')).toBeInTheDocument();
    expect(screen.getByText('制定教課計畫・選教案')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /課後遠距共備室/ }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/teacher/co-prep');
    teacherRender.unmount();

    renderStart('student');
    expect(screen.getByText('小組教室投影展示')).toBeInTheDocument();
    expect(screen.getByText('發起同學線上討論室')).toBeInTheDocument();
    expect(screen.queryByText('課後遠距共備室')).toBeNull();
    expect(screen.queryByText(/制定教課計畫/)).toBeNull();
  });
});
