import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import { ModuleFlagsProvider } from '../components/ui/ModuleGate.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { TeacherAssignmentsPage } from '../pages/teacher/TeacherAssignmentsPage.js';
import { FORBIDDEN_UI_TERMS } from '../lib/assignment-labels.js';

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

function withAuth(role: UserRole, node: ReactNode) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <ModuleFlagsProvider>
          <AuthContext.Provider value={authValue(role)}>{node}</AuthContext.Provider>
        </ModuleFlagsProvider>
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

const LEVELS = [
  { key: 'excellent', label: '優良', score: 4, description: '能完整說明核心概念並主動提出延伸探究問題。' },
  { key: 'proficient', label: '精熟', score: 3, description: '能正確說明核心概念並完成探究任務。' },
  { key: 'basic', label: '基礎', score: 2, description: '能大致說明核心概念，探究步驟仍需引導。' },
  { key: 'needs_improvement', label: '待加強', score: 1, description: '核心概念理解不足，需要教師重新說明與協助。' },
];

const rubricSnapshot = {
  showScoreToStudents: true,
  criteria: [
    { id: 'criterion-understanding', title: '理解與探究', levels: LEVELS },
    { id: 'criterion-application', title: '實作與表達', levels: LEVELS },
    { id: 'criterion-reflection', title: '反思與修正', levels: LEVELS },
  ],
};

const version = {
  id: 'v-1',
  submissionId: 's-1',
  versionNo: 3,
  uploadedBy: 'stu-1',
  fileName: '王小明的觀察紀錄.jpg',
  mimeType: 'image/jpeg',
  fileSizeBytes: 204800,
  contentSha256: 'abc',
  scanStatus: 'ready',
  scannedAt: '2026-12-15T02:00:00.000Z',
  previewText: '觀察紀錄內容',
  studentNote: '我拍了很多照片',
  rotationDeg: 0,
  annotations: [{ id: 'pin-1', xPct: 64, yPct: 38, text: '單位請補上 m/s²' }],
  exifStripped: true,
  createdAt: '2026-12-15T02:00:00.000Z',
};

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    gradeEntryId: 'ge-1',
    studentId: 'stu-1',
    studentName: '王小明',
    groupId: null,
    groupName: null,
    submissionId: 's-1',
    submissionStatus: 'submitted',
    isLate: false,
    submittedAt: '2026-12-14T02:00:00.000Z',
    returnReason: null,
    latestVersion: version,
    versions: [version],
    gradingStatus: 'ungraded',
    rubricSelections: {},
    baseScore: null,
    individualAdjustment: 0,
    finalScore: null,
    teacherComment: '',
    aiPregradeDraft: null,
    gradedAt: null,
    ...overrides,
  };
}

interface ServerOptions {
  pending?: number;
  groupMode?: boolean;
  aiMode?: 'ai' | 'fallback';
  peerSummary?: unknown;
  draftCount?: number;
}

function createServer(options: ServerOptions = {}) {
  const groupMode = options.groupMode ?? false;
  const aiMode = options.aiMode ?? 'ai';
  const calls: Array<{ method: string; path: string; body: unknown }> = [];

  const rows = groupMode
    ? [
        makeRow({
          studentId: 'stu-1',
          studentName: '林小華',
          groupId: 'g-1',
          groupName: '第 2 組',
          submissionId: 's-group',
        }),
        makeRow({
          studentId: 'stu-2',
          studentName: '周小安',
          groupId: 'g-1',
          groupName: '第 2 組',
          submissionId: 's-group',
        }),
      ]
    : [
        makeRow(),
        makeRow({
          gradeEntryId: 'ge-2',
          studentId: 'stu-2',
          studentName: '林小美',
          submissionId: null,
          submissionStatus: null,
          latestVersion: null,
          versions: [],
        }),
      ];

  const counts = {
    all: rows.length,
    pending: options.pending ?? 1,
    graded: 0,
    returned: 0,
    missing: rows.filter((row) => !row.submissionId).length,
  };

  const distribution = {
    id: 'd-1',
    assignmentId: 'a-1',
    courseId: 'c-1',
    courseName: '高一甲',
    dueAt: '2026-12-20T02:00:00.000Z',
    allowLate: true,
    gradesPublishedAt: null,
    peerReviewDueAt: null,
    createdAt: '2026-12-10T02:00:00.000Z',
  };

  const assignment = {
    id: 'a-1',
    orgId: 'org-1',
    teacherId: 'user-teacher',
    lessonId: null,
    title: '潮間帶觀察紀錄',
    unitName: '第三章 海岸生態',
    description: '拍照並記錄潮間帶生物。',
    attachments: [],
    competencyTags: [],
    submissionMode: groupMode ? 'group' : 'individual',
    gradingMode: 'four_level',
    maxScore: 30,
    rubricSnapshot,
    showRubricToStudents: true,
    peerReviewEnabled: true,
    peerReviewCount: 2,
    createdAt: '2026-12-10T02:00:00.000Z',
    updatedAt: '2026-12-10T02:00:00.000Z',
    distributions: [distribution],
  };

  const listItem = {
    id: 'a-1',
    title: '潮間帶觀察紀錄',
    unitName: '第三章 海岸生態',
    description: '拍照並記錄潮間帶生物。',
    submissionMode: groupMode ? 'group' : 'individual',
    gradingMode: 'four_level',
    maxScore: 30,
    showRubricToStudents: true,
    peerReviewEnabled: true,
    peerReviewCount: 2,
    createdAt: '2026-12-10T02:00:00.000Z',
    updatedAt: '2026-12-10T02:00:00.000Z',
    distributions: [
      {
        distribution,
        filterCounts: { all: 3, pending: 2, graded: 0, returned: 0, missing: 1 },
      },
      {
        distribution: { ...distribution, id: 'd-2', courseId: 'c-2', courseName: '高一乙' },
        filterCounts: { all: 2, pending: 1, graded: 1, returned: 0, missing: 0 },
      },
    ],
  };

  const peerSummary =
    options.peerSummary ??
    {
      distributionId: 'd-1',
      validSubmissionCount: 6,
      anonymousScoreHidden: false,
      assignments: [
        {
          id: 'pa-1',
          distributionId: 'd-1',
          blindLabel: '作品 #A1',
          reviewerStudentId: 'stu-9',
          reviewerName: '陳小安',
          targetSubmissionId: 's-9',
          status: 'completed',
          review: {
            id: 'pr-1',
            rubricSelections: {},
            comment: '照片很清楚，可以再補上觀察日期。',
            submittedAt: '2026-12-15T03:00:00.000Z',
            isOutlierFlagged: true,
            isExcluded: false,
            excludedReason: null,
          },
        },
      ],
    };

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, path, body });

    if (path === '/api/v1/me/module-flags') {
      return json({
        defaultModuleFlags: {},
        courseModuleFlags: null,
        effectiveModuleFlags: {
          peer_review: true,
          ai_tutor: true,
          portfolio_draft: true,
          parent_digest: true,
        },
      });
    }
    if (path === '/api/v1/courses') {
      return json([
        { id: 'c-1', name: '高一甲', subject: '生物', gradeBand: '高中', academicTerm: '秋季' },
        { id: 'c-2', name: '高一乙', subject: '生物', gradeBand: '高中', academicTerm: '秋季' },
      ]);
    }
    if (path === '/api/v1/community/groups') {
      return json({ items: [{ id: 'grp-1', name: '高一甲班群' }] });
    }
    if (path === '/api/v1/teacher/assignments') {
      return json({ items: [listItem] });
    }
    if (path === '/api/v1/teacher/distributions/d-1') {
      return json({
        distribution,
        assignment,
        filterCounts: counts,
        draftCount: options.draftCount ?? 0,
        rows,
        groups: groupMode
          ? [{ id: 'g-1', name: '第 2 組', representativeId: 'stu-1', memberIds: ['stu-1', 'stu-2'] }]
          : [],
      });
    }
    if (path === '/api/v1/teacher/distributions/d-1/grades/draft') {
      return json({ distributionId: 'd-1', updatedStudentIds: ['stu-1'], entries: [] });
    }
    if (path.includes('/submissions/') && path.endsWith('/return')) {
      return json({ id: 's-1', status: 'returned', returnReason: body?.reason ?? '', returnedAt: '2026-12-16T00:00:00.000Z' });
    }
    if (path === '/api/v1/teacher/distributions/d-1/publish-grades') {
      return json({ distributionId: 'd-1', gradesPublishedAt: '2026-12-16T00:00:00.000Z', publishedCount: 2 });
    }
    if (path === '/api/v1/teacher/distributions/d-1/remind-missing') {
      return json({
        sentCount: 1,
        targetStudentIds: ['stu-2'],
        lastSentAt: '2026-12-16T00:00:00.000Z',
        cooldownRemainingSeconds: 600,
      });
    }
    if (path === '/api/v1/teacher/distributions/d-1/ai-pregrade') {
      return json({
        mode: aiMode,
        message: aiMode === 'fallback' ? '目前未啟用 AI 模型，請老師依評分規準批改' : null,
        draft: {
          suggestedSelections: { 'criterion-understanding': { levelKey: 'proficient', score: 3 } },
          suggestedComment: '整體表現穩定，請補充觀察結論。',
          confidenceNote: null,
          generatedAt: '2026-12-16T00:00:00.000Z',
        },
      });
    }
    if (path.startsWith('/api/v1/teacher/submission-versions/')) {
      return json(version);
    }
    if (path === '/api/v1/teacher/courses/c-1/gradebook') {
      return json({
        courseId: 'c-1',
        courseName: '高一甲',
        columns: [
          {
            distributionId: 'd-1',
            assignmentId: 'a-1',
            title: '潮間帶觀察紀錄',
            dueAt: '2026-12-20T02:00:00.000Z',
            gradingMode: 'four_level',
            maxScore: 30,
            gradesPublishedAt: null,
          },
        ],
        students: [
          {
            studentId: 'stu-1',
            studentName: '王小明',
            cells: [
              {
                distributionId: 'd-1',
                gradeEntryId: 'ge-1',
                status: 'pending',
                baseScore: null,
                individualAdjustment: 0,
                finalScore: null,
                gradingStatus: 'ungraded',
                isMissing: false,
                isLate: false,
                groupId: null,
                groupName: null,
              },
            ],
            totalScore: 0,
            averageScore: 0,
            submittedCount: 1,
            missingCount: 0,
          },
          {
            studentId: 'stu-2',
            studentName: '林小美',
            cells: [
              {
                distributionId: 'd-1',
                gradeEntryId: 'ge-2',
                status: 'missing',
                baseScore: null,
                individualAdjustment: 0,
                finalScore: null,
                gradingStatus: 'ungraded',
                isMissing: true,
                isLate: false,
                groupId: null,
                groupName: null,
              },
            ],
            totalScore: 0,
            averageScore: null,
            submittedCount: 0,
            missingCount: 1,
          },
        ],
        classAverage: 12.5,
        submissionRate: 0.5,
        auditLogs: [
          {
            id: 'gal-1',
            gradeEntryId: 'ge-1',
            studentId: 'stu-1',
            studentName: '王小明',
            beforeScore: 25,
            afterScore: 28,
            reason: '重新核對答案後修正',
            actorName: '林老師',
            createdAt: '2026-12-15T04:00:00.000Z',
          },
        ],
      });
    }
    if (path === '/api/v1/teacher/courses/c-1/gradebook.csv') {
      return json('studentId,name' + String.fromCharCode(10));
    }
    if (path === '/api/v1/teacher/distributions/d-1/peer-reviews/summary') {
      return json(peerSummary);
    }
    if (path.startsWith('/api/v1/teacher/peer-reviews/')) {
      return json({ id: 'pr-1', isExcluded: true, excludedReason: '內容不符互評規範' });
    }
    if (path === '/api/v1/assignments/ai-draft') {
      return json({
        mode: aiMode,
        message: aiMode === 'fallback' ? '目前未啟用 AI 模型，請直接編輯下方標準模板' : null,
        draft: {
          suggestedTitle: 'AI 草擬：海岸生態觀察',
          suggestedDescription: '請觀察並記錄潮間帶生物。',
          competencyTags: ['生態'],
          rubricSnapshot,
        },
      });
    }
    if (path === '/api/v1/assignments') {
      return json({ ...assignment, id: 'a-new', title: body?.title ?? '新作業' });
    }
    if (path.startsWith('/api/v1/submission-versions/')) {
      return json({ error: { code: 'NOT_FOUND', message: '找不到附件', requestId: 'r' } }, 404);
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });

  return { fetchMock, calls };
}

function expectNoForbiddenTerms() {
  const text = document.body.textContent ?? '';
  for (const term of FORBIDDEN_UI_TERMS) {
    expect(text, `畫面不得出現工程字眼「${term}」`).not.toContain(term);
  }
}

describe('M8.5-A 教師端作業與評量', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('作業列表顯示跨班卡片、待批改與缺交數，並可切換班級', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));

    expect(await screen.findByText('潮間帶觀察紀錄')).toBeInTheDocument();
    expect(screen.getByText('已派發 2 班')).toBeInTheDocument();
    expect(screen.getByText('待批改')).toBeInTheDocument();
    expect(screen.getByText('缺交')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /高一甲、高一乙/ })).toBeInTheDocument();

    expect(screen.getByRole('group', { name: '切換班級' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '高一乙' }));
    expect(screen.getByRole('button', { name: '高一乙' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('指派新作業表單有兩層：必填驗證、4 級制規準表格與 AI 草擬按鈕', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    fireEvent.click(screen.getByRole('button', { name: '＋ 指派新作業' }));
    expect(await screen.findByRole('dialog', { name: '指派新作業' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '指派作業' }));
    expect(await screen.findByText('請填寫作業標題')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '進階設定' }));
    expect(
      screen.getByRole('button', { name: 'AI 依 108 課綱幫我草擬任務與評分規準' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '4 級制評分規準' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getAllByRole('columnheader')).toHaveLength(5);
    expect(screen.getAllByRole('rowheader').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByRole('textbox', { name: /向度名稱/ }).length).toBeGreaterThanOrEqual(3);
  });

  it('AI 草擬按鈕會呼叫草擬端點並帶入標題；降級時仍展開可編輯表格', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');
    fireEvent.click(screen.getByRole('button', { name: '＋ 指派新作業' }));
    await screen.findByRole('dialog', { name: '指派新作業' });
    fireEvent.click(screen.getByRole('button', { name: '進階設定' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'AI 依 108 課綱幫我草擬任務與評分規準' }),
    );

    await waitFor(() =>
      expect(
        server.calls.some((call) => call.path === '/api/v1/assignments/ai-draft'),
      ).toBe(true),
    );
    expect(await screen.findByDisplayValue('AI 草擬：海岸生態觀察')).toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: /向度名稱/ }).length).toBeGreaterThanOrEqual(3);
  });

  it('AI 降級時顯示降級訊息且仍展開可編輯的 4 級表格', async () => {
    setToken('teacher-token');
    const server = createServer({ aiMode: 'fallback' });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');
    fireEvent.click(screen.getByRole('button', { name: '＋ 指派新作業' }));
    await screen.findByRole('dialog', { name: '指派新作業' });
    fireEvent.click(screen.getByRole('button', { name: '進階設定' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'AI 依 108 課綱幫我草擬任務與評分規準' }),
    );

    expect(
      await screen.findByText('目前未啟用 AI 模型，請直接編輯下方標準模板'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: /向度名稱/ }).length).toBeGreaterThanOrEqual(3);
  });

  it('批改工作台有 5 顆篩選膠囊，待批改歸零時顯示引導卡', async () => {
    setToken('teacher-token');
    const server = createServer({ pending: 0 });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    const group = await screen.findByRole('group', { name: '批改狀態篩選' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^全部（/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^待批改（\s*0\s*）/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^已批改（/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^已退回（/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^缺交（/ })).toBeInTheDocument();

    expect(await screen.findByText('本次作業已全數批改完成')).toBeInTheDocument();
  });

  it('旋轉預覽不會改變標記的百分比座標，且標記位於紙張內', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    const { container } = render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    const pin = await waitFor(() => {
      const element = container.querySelector('.annotation-pin');
      expect(element).not.toBeNull();
      return element as HTMLElement;
    });
    expect(pin.closest('.preview-sheet')).not.toBeNull();
    expect(pin.style.left).toBe('64%');
    expect(pin.style.top).toBe('38%');

    fireEvent.click(screen.getByRole('button', { name: '向右旋轉 90 度' }));
    const sheet = container.querySelector('.preview-sheet') as HTMLElement;
    expect(sheet.style.transform).toContain('rotate(90deg)');
    expect(pin.style.left).toBe('64%');
    expect(pin.style.top).toBe('38%');

    fireEvent.click(screen.getByRole('button', { name: '向左旋轉 90 度' }));
    expect((container.querySelector('.preview-sheet') as HTMLElement).style.transform).toContain(
      'rotate(0deg)',
    );
    expect(pin.style.left).toBe('64%');
  });

  it('分組作業可套用全組並對組員個別微調 ±1', async () => {
    setToken('teacher-token');
    const server = createServer({ groupMode: true });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    expect(await screen.findByText(/分組套用：第 2 組/)).toBeInTheDocument();
    const memberRow = screen.getByText('周小安').closest('li') as HTMLElement;
    fireEvent.click(screen.getByRole('button', { name: '增加 1 分：周小安' }));
    await waitFor(() => expect(memberRow.textContent).toContain('+1'));
    fireEvent.click(screen.getByRole('button', { name: '減少 1 分：周小安' }));
    await waitFor(() => expect(memberRow.textContent).not.toContain('+1'));
  });

  it('退回訂正必填訂正說明並呼叫退回端點', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    fireEvent.click(await screen.findByRole('button', { name: '退回訂正' }));
    const dialog = await screen.findByRole('dialog', { name: '退回訂正' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '退回訂正' }));
    expect(await screen.findByText('請填寫訂正說明')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('訂正說明'), { target: { value: '請補上觀察日期' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '退回訂正' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) => call.method === 'POST' && call.path.endsWith('/submissions/s-1/return'),
        ),
      ).toBe(true),
    );
  });

  it('成績冊列出缺交生「未交」並提供校務匯出按鈕', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    fireEvent.click(screen.getByRole('tab', { name: '平時成績冊' }));
    expect(
      await screen.findByText(/平時成績冊與校務系統匯出（全班 2 人完整名單）/),
    ).toBeInTheDocument();
    expect(screen.getAllByText('未交').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('未繳交').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: '匯出校務系統試算表' }),
    ).toBeInTheDocument();
    expect(screen.getByText('成績修改紀錄')).toBeInTheDocument();
    expect(await screen.findByText(/修改者：林老師/)).toBeInTheDocument();
    expect(screen.getByText(/王小明：25 → 28/)).toBeInTheDocument();
  });

  it('同儕互評監控顯示離群警示並可排除', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');

    fireEvent.click(screen.getByRole('tab', { name: '同儕互評監控' }));
    expect(await screen.findByText(/系統偵測之異常互評警示（1 筆）/)).toBeInTheDocument();
    expect(screen.getAllByText('作品 #A1・評閱者 陳小安').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '排除此筆不計參考' }));
    const dialog = await screen.findByRole('dialog', { name: '排除此筆不計參考' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '確認排除' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) => call.method === 'PATCH' && call.path === '/api/v1/teacher/peer-reviews/pr-1/exclude',
        ),
      ).toBe(true),
    );
  });

  it('教師端畫面不得出現工程字眼', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');
    expectNoForbiddenTerms();
  });
  it('P1-6 指派新作業保留 AI 草擬的課綱標籤、分組文案誠實且 CTA 不重複加號圖示', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');
    const cta = screen.getByRole('button', { name: '＋ 指派新作業' });
    expect(cta.querySelector('svg')).toBeNull();

    fireEvent.click(cta);
    const dialog = await screen.findByRole('dialog', { name: '指派新作業' });
    const scope = within(dialog);
    fireEvent.click(scope.getByLabelText('高一甲'));
    fireEvent.change(scope.getByLabelText('截止時間'), {
      target: { value: '2026-12-20T10:00' },
    });
    fireEvent.click(scope.getByRole('button', { name: '進階設定' }));
    fireEvent.click(scope.getByRole('radio', { name: '分組' }));
    expect(
      scope.getByText('分組會沿用課堂分組；自訂組別與成員介面尚未提供，本版僅支援既有分組。'),
    ).toBeInTheDocument();
    fireEvent.click(
      scope.getByRole('button', { name: 'AI 依 108 課綱幫我草擬任務與評分規準' }),
    );
    await screen.findByDisplayValue('AI 草擬：海岸生態觀察');
    fireEvent.click(scope.getByRole('button', { name: '指派作業' }));
    await waitFor(() =>
      expect(
        server.calls.some((call) => call.method === 'POST' && call.path === '/api/v1/assignments'),
      ).toBe(true),
    );
    const createCall = server.calls.find(
      (call) => call.method === 'POST' && call.path === '/api/v1/assignments',
    );
    expect((createCall?.body as { competencyTags?: string[] }).competencyTags).toEqual(['生態']);
  });

  it('P1-6 草稿份數由 API draftCount 提供，不以前端列數自算', async () => {
    setToken('teacher-token');
    const server = createServer({ draftCount: 2 });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');
    expect(await screen.findByText('草稿未曝光（2 份待發布）')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '統一發布已批改成績（2 份）' }),
    ).toBeInTheDocument();
  });

  it('P1-6 切換學生前若有未儲存標記會跳出提示', async () => {
    setToken('teacher-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth('teacher', <TeacherAssignmentsPage />));
    await screen.findByText('潮間帶觀察紀錄');
    await screen.findByRole('group', { name: '批改狀態篩選' });
    fireEvent.click(screen.getByRole('button', { name: /^全部（/ }));
    fireEvent.click(await screen.findByRole('button', { name: '向右旋轉 90 度' }));
    const select = screen.getByLabelText('選擇批改學生') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'stu-2' } });

    const dialog = await screen.findByRole('dialog', { name: '尚有未儲存的標記' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '留在本頁' }));
    expect(select.value).toBe('stu-1');

    fireEvent.change(select, { target: { value: 'stu-2' } });
    const dialogAgain = await screen.findByRole('dialog', { name: '尚有未儲存的標記' });
    fireEvent.click(within(dialogAgain).getByRole('button', { name: '不儲存並切換' }));
    await waitFor(() => expect(select.value).toBe('stu-2'));
  });

});
