import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { UserRole } from '@comclass/contracts';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { setToken } from '../lib/api-client.js';
import { FORBIDDEN_UI_TERMS } from '../lib/assignment-labels.js';
import { StudentAssignmentsPage } from '../pages/student/StudentAssignmentsPage.js';
import { StudentAssignmentDetailPage } from '../pages/student/StudentAssignmentDetailPage.js';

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

function withAuth(node: ReactNode) {
  return (
    <MemoryRouter>
      <ToastProvider>
        <AuthContext.Provider value={authValue('student')}>{node}</AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>
  );
}

function renderDetailPage(distributionId = 'dist-1') {
  return render(
    <MemoryRouter initialEntries={[`/student/assignments/${distributionId}`]}>
      <ToastProvider>
        <AuthContext.Provider value={authValue('student')}>
          <Routes>
            <Route
              path="/student/assignments/:distributionId"
              element={<StudentAssignmentDetailPage />}
            />
          </Routes>
        </AuthContext.Provider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const LEVELS = [
  { key: 'excellent', label: '優良', score: 4, description: '能完整說明核心概念並延伸探究。' },
  { key: 'proficient', label: '精熟', score: 3, description: '能正確說明核心概念並完成任務。' },
  { key: 'basic', label: '基礎', score: 2, description: '能大致說明核心概念，仍需引導。' },
  {
    key: 'needs_improvement',
    label: '待加強',
    score: 1,
    description: '核心概念理解不足，需要教師協助。',
  },
];

const rubricSnapshot = {
  showScoreToStudents: true,
  criteria: [
    { id: 'criterion-design', title: '實驗設計與變因', levels: LEVELS },
    { id: 'criterion-expression', title: '結論表達與生活應用', levels: LEVELS },
  ],
};

function makeVersion(overrides: Record<string, unknown> = {}) {
  return {
    id: 'version-3',
    submissionId: 'submission-1',
    versionNo: 3,
    uploadedBy: 'user-student',
    fileName: '潮間帶觀察.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 204800,
    contentSha256: 'abcdef0123456789',
    scanStatus: 'ready',
    scannedAt: '2026-12-15T02:30:00.000Z',
    previewText: null,
    studentNote: null,
    rotationDeg: 0,
    annotations: [],
    exifStripped: true,
    createdAt: '2026-12-15T02:29:00.000Z',
    ...overrides,
  };
}

const submittedVersion = makeVersion();

const submittedItem = {
  distributionId: 'dist-1',
  assignmentId: 'assign-1',
  courseId: 'course-1',
  courseName: '高一甲',
  title: '潮間帶觀察紀錄',
  unitName: '第五單元 海岸生態',
  description: '請觀察潮間帶生物並完成觀察紀錄。',
  dueAt: '2026-12-20T01:00:00.000Z',
  allowLate: true,
  isLate: false,
  published: false,
  gradesPublishedAt: null,
  submissionStatus: 'submitted',
  isMissing: false,
  returnReason: null,
  showRubricToStudents: true,
  rubricSnapshot,
  peerReviewEnabled: true,
  finalScore: null,
  teacherComment: null,
  latestVersion: submittedVersion,
};

const missingItem = {
  ...submittedItem,
  distributionId: 'dist-2',
  title: '光的折射小報告',
  unitName: '第三單元 光與色',
  submissionStatus: null,
  isMissing: true,
  latestVersion: null,
};

const returnedItem = {
  ...submittedItem,
  distributionId: 'dist-3',
  title: '洋流與季風',
  submissionStatus: 'returned',
  returnReason: '請補充你觀察到的溫度變化數據。',
};

const publishedItem = {
  ...submittedItem,
  distributionId: 'dist-4',
  published: true,
  gradesPublishedAt: '2026-12-15T03:00:00.000Z',
  finalScore: 27,
  teacherComment: '你的觀察紀錄很仔細，下次記得補上單位。',
  maxScore: 30,
};

const peerReviewAssignments = [
  {
    id: 'peer-assign-1',
    distributionId: 'dist-1',
    blindLabel: '作品 #A1',
    status: 'pending',
    versionId: 'version-peer-1',
    versionMimeType: 'application/pdf',
    versionFileSizeBytes: 1048576,
    anonymousScoreHidden: true,
    assignedAt: '2026-12-15T02:40:00.000Z',
    submittedAt: null,
  },
  {
    id: 'peer-assign-2',
    distributionId: 'dist-1',
    blindLabel: '作品 #A4',
    status: 'pending',
    versionId: 'version-peer-2',
    versionMimeType: 'image/jpeg',
    versionFileSizeBytes: 524288,
    anonymousScoreHidden: true,
    assignedAt: '2026-12-15T02:41:00.000Z',
    submittedAt: null,
  },
];

interface ServerOptions {
  items?: unknown[];
  detail?: unknown;
  peerReviews?: unknown;
  scanStatus?: 'pending' | 'scanning' | 'ready';
  moduleFlags?: Record<string, boolean>;
}

function createServer(options: ServerOptions = {}) {
  const items = options.items ?? [submittedItem];
  const detail =
    options.detail ??
    {
      item: submittedItem,
      attachments: [],
      competencyTags: [],
      versions: [submittedVersion],
      publishedGrade: null,
    };
  const peerReviews =
    options.peerReviews ?? {
      distributionId: 'dist-1',
      peerReviewEnabled: true,
      anonymousScoreHidden: true,
      assignments: peerReviewAssignments,
    };
  const moduleFlags = options.moduleFlags ?? { peer_review: true, portfolio_draft: true };
  const calls: string[] = [];
  let scanStatus = options.scanStatus ?? 'ready';

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${path}`);

    if (method === 'PUT') return json({}, 200);

    if (path === '/api/v1/me/module-flags') {
      return json({
        defaultModuleFlags: {},
        courseModuleFlags: null,
        effectiveModuleFlags: moduleFlags,
      });
    }
    if (path === '/api/v1/student/assignments') {
      return json({ items });
    }
    if (/^\/api\/v1\/student\/distributions\/[^/]+\/submissions\/init-upload$/.test(path)) {
      return json({
        versionId: 'version-new',
        submissionId: 'submission-1',
        uploadUrl: 'https://upload.example.com/put-object',
        expiresInSeconds: 900,
        version: makeVersion({ id: 'version-new', versionNo: 4, scanStatus: 'pending' }),
      });
    }
    if (path === '/api/v1/student/submission-versions/version-new/finalize') {
      scanStatus = 'ready';
      return json({
        id: 'version-new',
        status: 'scanning',
        version: makeVersion({ id: 'version-new', versionNo: 4, scanStatus: 'scanning' }),
        enqueue: true,
      });
    }
    if (/^\/api\/v1\/student\/distributions\/[^/]+\/peer-reviews$/.test(path)) {
      return json(peerReviews);
    }
    if (/^\/api\/v1\/submission-versions\/[^/]+\/download$/.test(path)) {
      return json({
        url: 'https://s3.example.com/signed-download?X-Amz-Signature=1',
        expiresInSeconds: 300,
        fileName: '匿名作品.pdf',
      });
    }
    if (/^\/api\/v1\/student\/peer-reviews\/[^/]+$/.test(path)) {
      return json({
        id: 'peer-review-1',
        peerReviewAssignmentId: 'peer-assign-1',
        isOutlierFlagged: false,
        status: 'completed',
      });
    }
    if (/^\/api\/v1\/student\/distributions\/[^/]+\/export-portfolio$/.test(path)) {
      return json({ artifactId: 'artifact-1', mode: 'created' });
    }
    if (path.startsWith('/api/v1/student/distributions/')) {
      return json({
        ...detail,
        item: {
          ...(detail as { item: Record<string, unknown> }).item,
          latestVersion: makeVersion({ scanStatus }),
        },
      });
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });

  return { fetchMock, calls };
}

function pickFile() {
  return new File(['潮間帶觀察內容'], '潮間帶觀察.pdf', { type: 'application/pdf' });
}

describe('M8.5-A 學生端作業', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('作業列表顯示狀態膠囊、截止時間與整張可點的作業卡', async () => {
    setToken('student-token');
    const server = createServer({ items: [submittedItem, missingItem] });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth(<StudentAssignmentsPage />));

    expect(await screen.findByText('潮間帶觀察紀錄')).toBeInTheDocument();
    expect(screen.getByText('第五單元 海岸生態')).toBeInTheDocument();
    expect(screen.getByText('你的任務：已繳交 v3 ✓')).toBeInTheDocument();
    expect(screen.getAllByText('教師進度：批改中（發布後會通知）').length).toBe(2);
    expect(screen.getByText('尚未繳交')).toBeInTheDocument();
    // 互評進度需等模組開關載入後才會補上
    expect((await screen.findAllByText('同儕互評：待完成 0/2')).length).toBe(2);

    const card = screen.getByRole('link', { name: /潮間帶觀察紀錄/ });
    expect(card).toHaveAttribute('href', '/student/assignments/dist-1');
  });

  it('沒有作業時顯示空狀態說明', async () => {
    setToken('student-token');
    const server = createServer({ items: [] });
    vi.stubGlobal('fetch', server.fetchMock);

    render(withAuth(<StudentAssignmentsPage />));

    expect(await screen.findByText('目前沒有作業')).toBeInTheDocument();
    expect(screen.getByText('老師指派作業後會出現在這裡。')).toBeInTheDocument();
  });

  it(
    '上傳三段流程：初始化上傳、PUT 檔案、完成上傳後輪詢到安全檢查通過',
    async () => {
      setToken('student-token');
      const server = createServer({ scanStatus: 'pending' });
      vi.stubGlobal('fetch', server.fetchMock);

      renderDetailPage();

      const input = await screen.findByLabelText('選擇繳交檔案');
      fireEvent.change(input, { target: { files: [pickFile()] } });

      await waitFor(
        () =>
          expect(server.calls).toContain(
            'POST /api/v1/student/distributions/dist-1/submissions/init-upload',
          ),
        { timeout: 5000 },
      );
      await waitFor(
        () =>
          expect(server.calls).toContain(
            'POST /api/v1/student/submission-versions/version-new/finalize',
          ),
        { timeout: 5000 },
      );
      expect(server.calls).toContain('PUT /put-object');

      expect(
        await screen.findByText('檔案已安全上傳 ✓', undefined, { timeout: 8000 }),
      ).toBeInTheDocument();
      expect(
        server.calls.filter((call) => call === 'GET /api/v1/student/distributions/dist-1').length,
      ).toBeGreaterThan(0);
    },
    20000,
  );

  it('繳交證明只顯示檔名與台灣格式時間，不出現雜湊或下載網址', async () => {
    setToken('student-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage();

    expect(await screen.findByText('繳交證明（已收件）')).toBeInTheDocument();
    expect(
      screen.getByText(
        /目前批改依據：潮間帶觀察\.pdf・已於 \d{2}\/\d{2} \d{2}:\d{2} 確認檔案已安全上傳 ✓/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '預覽老師看到的畫面' })).toBeInTheDocument();

    const text = document.body.textContent ?? '';
    expect(text).not.toContain('abcdef0123456789');
    expect(text).not.toContain('https://');
    expect(text).not.toContain('2026-12-15T02:30:00.000Z');
  });

  it('老師請你訂正時顯示訂正說明，繳交新版後顯示安全上傳完成', async () => {
    setToken('student-token');
    const server = createServer({
      detail: {
        item: returnedItem,
        attachments: [],
        competencyTags: [],
        versions: [],
        publishedGrade: null,
      },
      scanStatus: 'pending',
    });
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage('dist-3');

    expect(await screen.findByText('老師請你訂正')).toBeInTheDocument();
    expect(screen.getByText(/請補充你觀察到的溫度變化數據/)).toBeInTheDocument();

    const input = screen.getByLabelText('選擇繳交檔案');
    fireEvent.change(input, { target: { files: [pickFile()] } });

    expect(
      await screen.findByText('檔案已安全上傳 ✓', undefined, { timeout: 8000 }),
    ).toBeInTheDocument();
    expect(server.calls).toContain(
      'POST /api/v1/student/distributions/dist-3/submissions/init-upload',
    );
  });

  it('雙盲互評只出現匿名代號，送出後顯示完成標記', async () => {
    setToken('student-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage();

    expect(await screen.findByText('雙盲同儕互評｜作品 #A1')).toBeInTheDocument();
    expect(screen.getByText('班級人數達 5 人以上才會呈現匿名回饋摘要，避免猜測。')).toBeInTheDocument();

    const task = screen.getByText('雙盲同儕互評｜作品 #A1').closest('article');
    expect(task).not.toBeNull();
    const scope = within(task as HTMLElement);
    expect(scope.getByLabelText('亮點 1')).toBeInTheDocument();
    expect(scope.getByLabelText('亮點 2')).toBeInTheDocument();
    expect(scope.getByLabelText('1 個具體建議')).toBeInTheDocument();
    expect(scope.getByPlaceholderText('請寫出具體建議（至少 5 字）')).toBeInTheDocument();

    const text = document.body.textContent ?? '';
    expect(text).not.toContain('王小明');
    expect(text).not.toContain('student-id');

    fireEvent.change(scope.getByLabelText('1 個具體建議'), {
      target: { value: '建議補上每天的觀察時間' },
    });
    fireEvent.click(scope.getByRole('button', { name: '送出互評回饋' }));

    expect(await screen.findByText('你已完成作品 #A1 的互評回饋 ✓')).toBeInTheDocument();
    expect(server.calls).toContain('POST /api/v1/student/peer-reviews/peer-assign-1');
  });

  it('尚未發布時看不到分數與老師評語', async () => {
    setToken('student-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage();

    expect(await screen.findByText('潮間帶觀察紀錄')).toBeInTheDocument();
    expect(screen.queryByText('老師給你的具體回饋（優先顯示）')).not.toBeInTheDocument();
    expect(screen.queryByText('27 / 30')).not.toBeInTheDocument();
    expect(screen.queryByText('27 分')).not.toBeInTheDocument();
    expect(screen.queryByText('各向度等第明細')).not.toBeInTheDocument();
  });

  it('發布後顯示等第、分數與老師評語', async () => {
    setToken('student-token');
    const server = createServer({
      detail: {
        item: publishedItem,
        attachments: [],
        competencyTags: [],
        versions: [submittedVersion],
        publishedGrade: {
          rubricSelections: {
            'criterion-design': { levelKey: 'excellent', score: 27 },
            'criterion-expression': { levelKey: 'proficient', score: 20 },
          },
          baseScore: 27,
          individualAdjustment: 0,
          finalScore: 27,
          teacherComment: '你的觀察紀錄很仔細，下次記得補上單位。',
          gradedAt: '2026-12-15T03:00:00.000Z',
        },
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage('dist-4');

    expect(await screen.findByText('老師給你的具體回饋（優先顯示）')).toBeInTheDocument();
    expect(screen.getByText('你的觀察紀錄很仔細，下次記得補上單位。')).toBeInTheDocument();
    expect(screen.getByText('27 / 30')).toBeInTheDocument();
    expect(screen.getAllByText('優良').length).toBeGreaterThan(0);
    expect(screen.getAllByText('精熟').length).toBeGreaterThan(0);
    expect(screen.getByText('各向度等第明細')).toBeInTheDocument();
  });

  it('加入學習歷程草稿成功後按鈕變成完成狀態', async () => {
    setToken('student-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage();

    const button = await screen.findByRole('button', { name: '加入學習歷程草稿' });
    fireEvent.click(button);

    const done = await screen.findByRole('button', { name: '已加入學習歷程草稿 ✓' });
    expect(done).toBeDisabled();
    expect(server.calls).toContain('POST /api/v1/student/distributions/dist-1/export-portfolio');
  });

  it('學生端畫面沒有禁用工程字眼與教師端控制項', async () => {
    setToken('student-token');
    const server = createServer({
      detail: {
        item: publishedItem,
        attachments: [],
        competencyTags: [],
        versions: [submittedVersion],
        publishedGrade: {
          rubricSelections: { 'criterion-design': { levelKey: 'excellent', score: 27 } },
          baseScore: 27,
          individualAdjustment: 0,
          finalScore: 27,
          teacherComment: '你的觀察紀錄很仔細。',
          gradedAt: '2026-12-15T03:00:00.000Z',
        },
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage('dist-4');

    await screen.findByText('老師給你的具體回饋（優先顯示）');

    const text = document.body.textContent ?? '';
    for (const term of FORBIDDEN_UI_TERMS) {
      expect(text, `學生端不得出現「${term}」`).not.toContain(term);
    }
    expect(text).not.toContain('評分規準');
    expect(text).toContain('評分標準');
    for (const teacherOnly of ['退回訂正', '統一發布', '催繳', '排除此筆', '修改分數', 'AI 初評']) {
      expect(text, `學生端不得出現教師控制項「${teacherOnly}」`).not.toContain(teacherOnly);
    }
  });
  it('P1-5 互評可匿名檢視作品，圖片以匿名代號呈現且下載檔名匿名', async () => {
    setToken('student-token');
    const server = createServer({});
    vi.stubGlobal('fetch', server.fetchMock);

    renderDetailPage();

    expect(await screen.findByText('雙盲同儕互評｜作品 #A1')).toBeInTheDocument();
    const pdfTask = screen.getByText('雙盲同儕互評｜作品 #A1').closest('article') as HTMLElement;
    fireEvent.click(within(pdfTask).getByRole('button', { name: '檢視匿名作品' }));
    expect(
      await within(pdfTask).findByRole('link', { name: '開啟匿名作品（PDF）' }),
    ).toBeInTheDocument();
    expect(server.calls).toContain('GET /api/v1/submission-versions/version-peer-1/download');

    const imageTask = screen.getByText('雙盲同儕互評｜作品 #A4').closest('article') as HTMLElement;
    fireEvent.click(within(imageTask).getByRole('button', { name: '檢視匿名作品' }));
    const image = await within(imageTask).findByAltText('作品 #A4 的匿名作品');
    expect(image).toHaveAttribute('src', expect.stringContaining('signed-download'));
    expect(server.calls).toContain('GET /api/v1/submission-versions/version-peer-2/download');
    expect(document.body.textContent ?? '').not.toContain('王小明');
  });

  it('P1-5 已發布回饋會載入作品原圖並疊加唯讀紅圈', async () => {
    setToken('student-token');
    const imageVersion = makeVersion({
      id: 'version-image',
      mimeType: 'image/jpeg',
      rotationDeg: 90,
      annotations: [{ id: 'pin-1', xPct: 12.5, yPct: 88.25, text: '這裡要補充' }],
    });
    const server = createServer({
      detail: {
        item: publishedItem,
        attachments: [],
        competencyTags: [],
        versions: [imageVersion],
        publishedGrade: {
          rubricSelections: { 'criterion-design': { levelKey: 'excellent', score: 27 } },
          baseScore: 27,
          individualAdjustment: 0,
          finalScore: 27,
          teacherComment: '你的觀察紀錄很仔細。',
          gradedAt: '2026-12-15T03:00:00.000Z',
        },
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    const { container } = renderDetailPage('dist-4');
    expect(await screen.findByAltText('已發布作品原圖')).toBeInTheDocument();
    expect(server.calls).toContain('GET /api/v1/submission-versions/version-image/download');
    const sheet = container.querySelector('.preview-sheet') as HTMLElement;
    expect(sheet.style.transform).toContain('rotate(90deg)');
    const pin = container.querySelector('.annotation-pin') as HTMLElement;
    expect(pin).not.toBeNull();
    expect(pin.closest('.preview-sheet')).not.toBeNull();
    expect(pin.style.left).toBe('12.5%');
    expect(pin.style.top).toBe('88.25%');
    expect(screen.getByTitle('這裡要補充')).toBeInTheDocument();
  });

});
