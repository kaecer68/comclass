import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setToken } from '../lib/api-client.js';
import { FORBIDDEN_LEARNING_BLOCK_TERMS } from '../lib/learning-blocks-labels.js';
import { FORBIDDEN_UI_TERMS } from '../lib/assignment-labels.js';
import { StudentErrorNotebookPage } from '../pages/student/StudentErrorNotebookPage.js';
import {
  ALL_LEARNING_FLAGS_ON,
  flagsResponse,
  json,
  makeEntry,
  pickFile,
  withAuth,
} from './m85b-helpers.js';

interface CallRecord {
  method: string;
  path: string;
  body: unknown;
  search: string;
}

const ASSESSMENT = {
  id: 'assessment-1',
  courseId: 'course-1',
  subject: '數學',
  unitName: '多項式與三角比',
  title: '多項式單元測驗',
  phase: 'post',
  isPublished: true,
  createdAt: '2026-12-10T02:00:00.000Z',
  questions: [
    {
      id: 'q-1',
      orderIndex: 0,
      conceptTag: '餘式定理',
      stem: '多項式除以 x-1 的餘數是？',
      options: ['1', '2'],
    },
    {
      id: 'q-2',
      orderIndex: 1,
      conceptTag: '因式定理',
      stem: 'x=2 是下列哪個多項式的因式？',
      options: ['3', '4'],
    },
  ],
};

function createServer(options: {
  flags?: Record<string, boolean>;
  entries?: ReturnType<typeof makeEntry>[];
  hintMode?: 'ai' | 'fallback';
} = {}) {
  const calls: CallRecord[] = [];
  let entries = options.entries ?? [
    makeEntry(),
    makeEntry({
      id: 'entry-2',
      subject: '數學',
      unitName: '指數與對數',
      title: '對數換底公式化簡',
      causes: ['計算粗心'],
      solutionNote: '換成以 10 為底再化簡。',
      nextReviewAt: '2027-01-10T00:00:00.000Z',
    }),
    makeEntry({
      id: 'entry-3',
      subject: '物理',
      unitName: '牛頓運動定律',
      title: '斜面上的加速度',
      causes: ['觀念模糊'],
      solutionNote: '先畫受力圖分解重力。',
      nextReviewAt: '2026-01-01T00:00:00.000Z',
    }),
  ];
  const hintCalls: number[] = [];
  let variantCount = 0;

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://upload.example.com')) return json({}, 200);
    const parsed = new URL(url, 'http://localhost');
    const path = parsed.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();
    let body: unknown = null;
    if (init?.body) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        body = init.body;
      }
    }
    calls.push({ method, path, body, search: parsed.search });

    if (path === '/api/v1/me/module-flags') {
      return flagsResponse(options.flags ?? ALL_LEARNING_FLAGS_ON);
    }
    if (path === '/api/v1/student/error-notebook' && method === 'GET') {
      return json({ items: entries });
    }
    if (path === '/api/v1/student/error-notebook' && method === 'POST') {
      const inputBody = body as Record<string, unknown>;
      const created = makeEntry({
        id: 'entry-new',
        subject: String(inputBody.subject),
        unitName: String(inputBody.unitName),
        title: String(inputBody.title),
        causes: inputBody.causes as never,
        rotationDeg: inputBody.rotationDeg as never,
        hasPhoto: true,
        scanStatus: 'pending',
      });
      entries = [created, ...entries];
      return json(created, 201);
    }
    if (path === '/api/v1/student/error-notebook/init-upload') {
      return json(
        {
          uploadId: '01940000-0000-7000-8000-0000000000b2',
          originalKey:
            'quarantine/learning-blocks/org-1/error-notebook/01940000-0000-7000-8000-0000000000b2',
          uploadUrl: 'https://upload.example.com/put-object',
          expiresInSeconds: 900,
        },
        201,
      );
    }
    const printCreate = path === '/api/v1/student/error-notebook/print-export';
    if (printCreate) {
      return json(
        {
          id: 'print-1',
          studentId: 'user-student',
          subject: null,
          unitName: null,
          entryIds: entries.map((entry) => entry.id),
          status: 'ready',
          fileSizeBytes: 512000,
          createdAt: '2026-12-15T02:00:00.000Z',
          completedAt: '2026-12-15T02:01:00.000Z',
        },
        201,
      );
    }
    if (/\/api\/v1\/student\/error-notebook\/print-exports\/[^/]+\/download$/.test(path)) {
      return json({
        url: 'https://s3.example.com/print?X-Amz-Signature=secret',
        fileName: '段考錯題複習卷.pdf',
        expiresInSeconds: 300,
      });
    }
    if (/\/api\/v1\/student\/error-notebook\/[^/]+\/review$/.test(path)) {
      const id = path.split('/')[5]!;
      const outcome = (body as { outcome: 'mastered' | 'needs_practice' }).outcome;
      const current = entries.find((entry) => entry.id === id)!;
      const updated = {
        ...current,
        masteredCount: current.masteredCount + (outcome === 'mastered' ? 1 : 0),
      };
      entries = entries.map((entry) => (entry.id === id ? updated : entry));
      return json({ entry: updated, reviewLogId: 'review-log-1' });
    }
    if (/\/api\/v1\/student\/error-notebook\/[^/]+\/hint$/.test(path)) {
      const inputBody = body as { hintLevel: number; message: string };
      hintCalls.push(inputBody.hintLevel);
      return json({
        reply: `第 ${inputBody.hintLevel} 階引導：先寫下已知條件與要求。`,
        hintLevel: inputBody.hintLevel,
        flagged: false,
        category: null,
        mode: options.hintMode ?? 'fallback',
      });
    }
    if (/\/api\/v1\/student\/error-notebook\/[^/]+\/variant$/.test(path)) {
      variantCount += 1;
      return json({
        question: `變式第 ${variantCount} 題：把已知數字換成另一組再求餘數。`,
        mode: 'fallback',
      });
    }
    if (/\/api\/v1\/student\/error-notebook\/[^/]+$/.test(path) && method === 'PATCH') {
      const id = path.split('/')[5]!;
      const patch = body as Record<string, unknown>;
      const current = entries.find((entry) => entry.id === id)!;
      const updated = { ...current, ...patch } as typeof current;
      entries = entries.map((entry) => (entry.id === id ? updated : entry));
      return json(updated);
    }
    if (/\/api\/v1\/learning-blocks\/error-notebook\/[^/]+\/download$/.test(path)) {
      return json({
        url: 'https://s3.example.com/entry-photo?X-Amz-Signature=secret',
        fileName: '錯題本照片.jpg',
        expiresInSeconds: 300,
      });
    }
    if (path === '/api/v1/student/self-assessments') {
      return json({ items: [ASSESSMENT] });
    }
    if (path === '/api/v1/student/self-assessments/assessment-1/attempts') {
      return json(
        {
          attemptId: 'attempt-1',
          assessmentId: 'assessment-1',
          correctCount: 1,
          totalCount: 2,
          wrongQuestionIds: ['q-2'],
          results: [
            { questionId: 'q-1', selectedIndex: 0, correctIndex: 0, isCorrect: true, explanation: '代入 x=1。' },
            { questionId: 'q-2', selectedIndex: 1, correctIndex: 1, isCorrect: false, explanation: '將 x=2 代入檢查。' },
          ],
        },
        201,
      );
    }
    if (path === '/api/v1/student/self-assessments/assessment-1/import-errors') {
      return json({ importedCount: 1, entries: [makeEntry({ id: 'entry-imported' })] });
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });
  return { fetchMock, calls, hintCalls };
}

describe('M8.5-B 學生端錯題本與自我評測', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('self_assessment_errorlog 旗標關閉時不渲染錯題本也不呼叫端點', async () => {
    setToken('student-token');
    const server = createServer({
      flags: { ...ALL_LEARNING_FLAGS_ON, self_assessment_errorlog: false },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);

    expect(await screen.findByText('錯題本與自測功能尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path === '/api/v1/me/module-flags')).toBe(true),
    );
    expect(server.calls.some((call) => call.path === '/api/v1/student/error-notebook')).toBe(false);
    expect(screen.queryByText('建議今日回顧')).not.toBeInTheDocument();
  });

  it('科目、單元與錯因篩選可縮小範圍並更新符合條件題數', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    expect(await screen.findByText('餘式定理求二次多項式餘式')).toBeInTheDocument();
    expect(screen.getByText('符合條件 3 題')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '數學' }));
    expect(screen.getByText('符合條件 2 題')).toBeInTheDocument();
    const unitSelect = screen.getByLabelText('選擇單元');
    expect(within(unitSelect).getByRole('option', { name: '指數與對數' })).toBeInTheDocument();
    fireEvent.change(unitSelect, { target: { value: '指數與對數' } });
    expect(screen.getByText('符合條件 1 題')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '全部科目' }));
    const causeGroup = screen.getByRole('group', { name: '錯因篩選晶片' });
    fireEvent.click(within(causeGroup).getByRole('button', { name: '觀念模糊' }));
    expect(screen.getByText('符合條件 2 題')).toBeInTheDocument();
    expect(screen.getByText('餘式定理求二次多項式餘式')).toBeInTheDocument();
    expect(screen.queryByText('對數換底公式化簡')).not.toBeInTheDocument();
  });

  it('今日建議回顧顯示 API 題目數，切換只顯示到期與未複習題目', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    const dueButton = screen.getByRole('button', { name: '建議今日回顧 2 題' });
    expect(screen.getByText('建議僅供參考；段考範圍請用上方科目與單元篩選。')).toBeInTheDocument();

    fireEvent.click(dueButton);
    expect(screen.getByText('符合條件 2 題')).toBeInTheDocument();
    expect(
      screen.getByText('包含還沒複習過的題目，以及今天該複習的題目。'),
    ).toBeInTheDocument();
    expect(screen.queryByText('對數換底公式化簡')).not.toBeInTheDocument();
    expect(screen.getByText('餘式定理求二次多項式餘式')).toBeInTheDocument();
    expect(screen.getByText('斜面上的加速度')).toBeInTheDocument();
  });

  it('題目卡預設遮蔽詳解，自己重算後展開並可回報已克服', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');

    // 詳解文字預設不在 DOM
    expect(screen.queryByText('先把 x=1 代入求餘數，再用因式定理檢查。')).not.toBeInTheDocument();
    const revealButtons = screen.getAllByRole('button', { name: '我已自己重算，核對解法' });
    expect(revealButtons.length).toBeGreaterThan(0);
    fireEvent.click(revealButtons[0]!);

    expect(
      screen.getAllByText('先把 x=1 代入求餘數，再用因式定理檢查。').length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('正確解法與自我筆記')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '這次自己寫對了（已克服 +1）' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path === '/api/v1/student/error-notebook/entry-1/review',
        ),
      ).toBe(true),
    );
    expect(await screen.findByText('太棒了！已克服次數更新 ✓')).toBeInTheDocument();
    expect(screen.getByText('已克服 2 次')).toBeInTheDocument();
  });

  it('還需要再練一次會回報並重新遮蔽詳解', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    fireEvent.click(screen.getAllByRole('button', { name: '我已自己重算，核對解法' })[0]!);
    expect(
      screen.getAllByText('先把 x=1 代入求餘數，再用因式定理檢查。').length,
    ).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: '還需要再練一次' }));
    expect(await screen.findByText('已保留在考前衝刺清單中')).toBeInTheDocument();
    expect(screen.queryByText('先把 x=1 代入求餘數，再用因式定理檢查。')).not.toBeInTheDocument();
  });

  it('通過安全檢查的錯題照片可顯示、旋轉 90 度並更新角度', async () => {
    setToken('student-token');
    const entry = makeEntry({
      id: 'entry-photo',
      title: '三角函數圖形題',
      hasPhoto: true,
      photoReady: true,
      scanStatus: 'ready',
      rotationDeg: 90,
    });
    const server = createServer({ entries: [entry] });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    const img = await screen.findByAltText('數學 多項式與三角比 錯題照片');
    expect(img).toHaveAttribute('src', 'https://s3.example.com/entry-photo?X-Amz-Signature=secret');
    expect(document.body.textContent ?? '').not.toContain('X-Amz-Signature');

    fireEvent.click(screen.getByRole('button', { name: '旋轉照片 90 度' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) =>
            call.method === 'PATCH' &&
            call.path === '/api/v1/student/error-notebook/entry-photo',
        ),
      ).toBe(true),
    );
    const patch = server.calls.find((call) => call.method === 'PATCH');
    expect(patch?.body).toEqual({ rotationDeg: 180 });
    expect(await screen.findByText('已旋轉至 180 度')).toBeInTheDocument();
  });

  it('10 秒拍題收錄驗證必填、上傳照片、旋轉並送出綁定與角度', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    fireEvent.click(screen.getByRole('button', { name: '10 秒拍題收錄錯題' }));
    const dialog = await screen.findByRole('dialog', { name: '10 秒拍題收錄（零手打公式）' });
    const scope = within(dialog);

    fireEvent.click(scope.getByRole('button', { name: '題意誤解' }));
    fireEvent.click(scope.getByRole('button', { name: '公式忘記' }));
    expect(scope.getByRole('button', { name: '題意誤解' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.change(scope.getByLabelText('選擇照片或文件'), {
      target: { files: [pickFile('考卷題目.jpg', 'image/jpeg')] },
    });
    await waitFor(() =>
      expect(server.calls.some((call) => call.path.endsWith('/error-notebook/init-upload'))).toBe(true),
    );
    await waitFor(() =>
      expect(scope.getByRole('button', { name: '旋轉照片 90 度' })).not.toBeDisabled(),
    );
    await waitFor(() =>
      expect(scope.getByRole('button', { name: '存進我的錯題本' })).not.toBeDisabled(),
    );

    fireEvent.click(scope.getByRole('button', { name: '存進我的錯題本' }));
    expect(await scope.findByText('請填寫對應單元')).toBeInTheDocument();

    fireEvent.change(scope.getByLabelText(/對應單元/), { target: { value: '三角函數' } });
    fireEvent.change(scope.getByLabelText(/一句話寫題目關鍵字/), {
      target: { value: '正弦定律求邊長' },
    });
    fireEvent.click(scope.getByRole('button', { name: '旋轉照片 90 度' }));
    expect(scope.getByText('已旋轉至 90 度')).toBeInTheDocument();
    fireEvent.click(scope.getByRole('button', { name: '存進我的錯題本' }));

    await waitFor(() =>
      expect(
        server.calls.some(
          (call) => call.method === 'POST' && call.path === '/api/v1/student/error-notebook',
        ),
      ).toBe(true),
    );
    const post = server.calls.find(
      (call) => call.method === 'POST' && call.path === '/api/v1/student/error-notebook',
    );
    expect(post?.body).toMatchObject({
      subject: '數學',
      unitName: '三角函數',
      title: '正弦定律求邊長',
      causes: ['題意誤解', '公式忘記'],
      rotationDeg: 90,
      photo: {
        uploadId: '01940000-0000-7000-8000-0000000000b2',
        fileName: '考卷題目.jpg',
      },
    });
    expect(await screen.findByText('正弦定律求邊長')).toBeInTheDocument();
  });

  it('紙本複習卷預覽題解分離、送出後顯示下載並開啟簽名網址', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    fireEvent.click(screen.getByRole('button', { name: '匯出紙本複習卷（題解分離）' }));
    const dialog = await screen.findByRole('dialog', {
      name: '紙本段考複習卷（題目與詳解自動分頁）',
    });
    const scope = within(dialog);
    expect(scope.getByText('匯出範圍：全部科目｜全部單元・共 3 題')).toBeInTheDocument();
    expect(
      scope.getByText('第 1 頁｜段考衝刺練習題（共 3 題・無答案版）'),
    ).toBeInTheDocument();
    expect(scope.getByText('第 2 頁｜詳解附錄（獨立頁，寫完再翻）')).toBeInTheDocument();

    fireEvent.click(scope.getByRole('button', { name: '匯出紙本複習卷（題解分離）' }));
    expect(await scope.findByText('紙本複習卷已準備好 ✓')).toBeInTheDocument();
    fireEvent.click(scope.getByRole('button', { name: '下載紙本複習卷（PDF）' }));
    await waitFor(() => expect(openSpy).toHaveBeenCalled());
    expect(openSpy).toHaveBeenCalledWith(
      'https://s3.example.com/print?X-Amz-Signature=secret',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('逐步提示助教最多 3 階、降級顯示固定說明且提示不含解法文字', async () => {
    setToken('student-token');
    const server = createServer({ entries: [makeEntry()] });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    expect(await screen.findByText('目前題目：餘式定理求二次多項式餘式')).toBeInTheDocument();
    expect(screen.getByText('只給方向・不直接給答案')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '給我下一步提示（第 1 / 3 階）' }));
    expect(await screen.findByText('第 1 階引導：先寫下已知條件與要求。')).toBeInTheDocument();
    expect(
      screen.getByText('目前未啟用 AI 模型，請先依課本或老師的提示自己推導。'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '給我下一步提示（第 2 / 3 階）' }));
    expect(await screen.findByText('第 2 階引導：先寫下已知條件與要求。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '給我下一步提示（第 3 / 3 階）' }));
    expect(await screen.findByText('第 3 階引導：先寫下已知條件與要求。')).toBeInTheDocument();

    const hintButton = screen.getByRole('button', { name: /給我下一步提示/ });
    expect(hintButton).toBeDisabled();
    expect(hintButton).toHaveAttribute('aria-describedby', 'hint-limit-hint');
    expect(screen.getByText('已提供最多 3 階提示，請先動手算算看。')).toBeInTheDocument();
    expect(server.hintCalls).toEqual([1, 2, 3]);

    const hintArea = screen.getByRole('complementary').textContent ?? '';
    expect(hintArea).not.toContain('先把 x=1 代入求餘數，再用因式定理檢查。');
  });

  it('AI 功能關閉時逐步提示助教與提示入口整塊不渲染', async () => {
    setToken('student-token');
    const server = createServer({
      flags: { ...ALL_LEARNING_FLAGS_ON, ai_tutor: false },
      entries: [makeEntry()],
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    expect(screen.queryByText('逐步提示助教')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '向助教要逐步提示' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /換數字再練一題/ })).not.toBeInTheDocument();
  });

  it('變式練習可重複換題且不附解答', async () => {
    setToken('student-token');
    const server = createServer({ entries: [makeEntry()] });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    fireEvent.click(screen.getByRole('button', { name: '換數字再練一題' }));
    expect(
      await screen.findByText('變式第 1 題：把已知數字換成另一組再求餘數。'),
    ).toBeInTheDocument();
    expect(screen.getByText('同概念變式練習題')).toBeInTheDocument();
    expect(
      screen.getByText('請在紙上或筆記本算一次，再回頭核對原題解法。'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '再換一題' }));
    expect(
      await screen.findByText('變式第 2 題：把已知數字換成另一組再求餘數。'),
    ).toBeInTheDocument();
  });

  it('單元自我評測不預選答案、作答後顯示不計正式成績並可一鍵匯入錯題本', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    fireEvent.click(screen.getByRole('tab', { name: '單元自我評測' }));
    expect(await screen.findByText('多項式單元測驗')).toBeInTheDocument();
    expect(screen.getByText('個人練習・不計入正式成績')).toBeInTheDocument();
    expect(
      screen.getByText(
        '這份練習只給你自己看，不會計入成績，也不會讓家長或老師看到你的每一題。',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /多項式單元測驗/ }));
    expect(await screen.findByText(/多項式除以 x-1 的餘數是？/)).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: '送出自我評測' });
    expect(submit).toBeDisabled();
    expect(screen.getByText('還有 2 題沒有作答')).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    for (const radio of radios) expect(radio).not.toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: '1' }));
    fireEvent.click(screen.getByRole('radio', { name: '4' }));
    expect(screen.getByRole('button', { name: '送出自我評測' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '送出自我評測' }));

    expect(
      await screen.findByText('自我檢核完成：答對 1 / 2 題（本結果不計入正式成績）'),
    ).toBeInTheDocument();
    expect(screen.getByText('答錯')).toBeInTheDocument();
    expect(screen.getByText('將 x=2 代入檢查。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '把答錯題目一鍵收進我的錯題本' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) => call.path === '/api/v1/student/self-assessments/assessment-1/import-errors',
        ),
      ).toBe(true),
    );
    expect(await screen.findByRole('button', { name: '已收進錯題本 ✓' })).toBeDisabled();
    expect(await screen.findByText('已把答錯題目收進「我的錯題本」✓')).toBeInTheDocument();
  });

  it('錯題本畫面無禁用工程字眼與教師端控制項', async () => {
    setToken('student-token');
    const server = createServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentErrorNotebookPage />);
    await screen.findByText('餘式定理求二次多項式餘式');
    const text = document.body.textContent ?? '';
    for (const term of [...FORBIDDEN_LEARNING_BLOCK_TERMS, ...FORBIDDEN_UI_TERMS]) {
      expect(text, `畫面不得出現禁用字眼「${term}」`).not.toContain(term);
    }
    for (const term of ['核准計畫書', '一鍵點撥', '班級匿名概念熱點', '班級排名', '建立自我評測']) {
      expect(text, `學生畫面不得出現教師端控制項「${term}」`).not.toContain(term);
    }
  });
});
