import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { EVALUATIVE_TERMS } from '@comclass/contracts';
import type { TeacherSelfDirectedPlan } from '@comclass/contracts';
import { setToken } from '../lib/api-client.js';
import { FORBIDDEN_LEARNING_BLOCK_TERMS } from '../lib/learning-blocks-labels.js';
import { FORBIDDEN_UI_TERMS } from '../lib/assignment-labels.js';
import { DEFAULT_MODULE_FLAGS } from '../lib/module-flags.js';
import { spaceChips, spaceForPath } from '../lib/nav-items.js';
import { TeacherSelfDirectedPage } from '../pages/teacher/TeacherSelfDirectedPage.js';
import { ParentReportsPage } from '../pages/parent/ParentReportsPage.js';
import {
  ALL_LEARNING_FLAGS_ON,
  flagsResponse,
  json,
  makeLog,
  makeRevision,
  makeTeacherPlan,
  withAuth,
} from './m85b-helpers.js';

interface CallRecord {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

function baseTeacherPlans(): TeacherSelfDirectedPlan[] {
  return [
    makeTeacherPlan({
      id: 'plan-pending',
      studentId: 'stu-pending',
      studentName: '陳怡君',
      title: '自學日語會話練習',
      status: 'pending_approval',
      approvedAt: null,
      approvedBy: null,
      totalHours: 0,
      logs: [],
      revisions: [],
      latestLogAt: null,
      latestLogSummary: null,
      latestMood: null,
    }),
    makeTeacherPlan({
      id: 'plan-stuck',
      studentId: 'stu-stuck',
      studentName: '周小安',
      title: '科學實驗探究',
      latestMood: 'stuck',
      latestLogAt: '2026-12-14T02:00:00.000Z',
      latestLogSummary: '實驗器材還沒借到，卡住了。',
    }),
    makeTeacherPlan({
      id: 'plan-stale',
      studentId: 'stu-stale',
      studentName: '王小明',
      title: '人文田野走訪',
      latestLogAt: '2026-11-01T02:00:00.000Z',
      latestLogSummary: '兩週前記過一次走訪。',
    }),
    makeTeacherPlan({
      id: 'plan-smooth',
      studentId: 'stu-smooth',
      studentName: '林佳穎',
      title: '做一個解決生活問題的小工具',
      latestLogAt: '2026-12-14T02:00:00.000Z',
      latestLogSummary: '完成第一個可執行的查詢小工具。',
      logs: [
        makeLog({
          id: 'log-smooth',
          planId: 'plan-smooth',
          weekNo: 6,
          hoursSpent: 3,
          summary: '完成第一個可執行的查詢小工具。',
          hasPhoto: true,
          photoReady: true,
          scanStatus: 'ready',
          mimeType: 'image/jpeg',
          fileSizeBytes: 2048,
          createdAt: '2026-12-14T02:00:00.000Z',
        }),
      ],
    }),
  ];
}

function createTeacherServer(options: {
  flags?: Record<string, boolean>;
  plans?: TeacherSelfDirectedPlan[];
  courses?: Array<{ id: string; name: string }>;
  assessments?: unknown[];
  stats?: () => unknown;
} = {}) {
  const calls: CallRecord[] = [];
  let plans = options.plans ?? baseTeacherPlans();
  const counts = {
    all: plans.length,
    needs_approval: plans.filter((plan) => plan.status === 'pending_approval').length,
    stuck: 2,
    smooth: 1,
  };
  const courses = options.courses ?? [{ id: 'c-1', name: '高一甲', subject: '數學', gradeBand: '高中', academicTerm: '上學期', memberCount: 30 }];
  const assessments = options.assessments ?? [
    {
      id: 'assessment-a',
      courseId: 'c-1',
      subject: '數學',
      unitName: '多項式與三角比',
      title: '多項式單元測驗',
      phase: 'post',
      isPublished: true,
      createdAt: '2026-12-10T02:00:00.000Z',
      createdBy: 'user-teacher',
      questions: [
        {
          id: 'q-1',
          orderIndex: 0,
          conceptTag: '餘式定理',
          stem: '多項式除以 x-1 的餘數是？',
          options: ['1', '2'],
          correctIndex: 0,
          explanation: '代入 x=1。',
        },
      ],
    },
  ];

  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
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
    calls.push({ method, path, search: parsed.search, body });

    if (path === '/api/v1/me/module-flags') {
      return flagsResponse(options.flags ?? ALL_LEARNING_FLAGS_ON);
    }
    if (path === '/api/v1/teacher/self-directed/plans' && method === 'GET') {
      const status = parsed.searchParams.get('status') ?? 'all';
      let items = plans;
      if (status === 'needs_approval') items = plans.filter((plan) => plan.status === 'pending_approval');
      if (status === 'stuck') {
        items = plans.filter((plan) => {
          if (plan.status !== 'active') return false;
          if (!plan.latestLogAt) return true;
          if (plan.latestMood === 'stuck') return true;
          const days = (Date.now() - new Date(plan.latestLogAt).getTime()) / 86400000;
          return days > 14;
        });
      }
      if (status === 'smooth') {
        items = plans.filter((plan) => plan.status === 'active' && plan.latestMood !== 'stuck' && !!plan.latestLogAt && (Date.now() - new Date(plan.latestLogAt).getTime()) / 86400000 <= 14);
      }
      return json({ items, counts });
    }
    if (/\/api\/v1\/teacher\/self-directed\/plans\/[^/]+\/feedback$/.test(path)) {
      const id = path.split('/')[6]!;
      const message = String((body as { message: string }).message);
      const current = plans.find((plan) => plan.id === id)!;
      const updated: TeacherSelfDirectedPlan = {
        ...current,
        revisions: [
          ...current.revisions,
          makeRevision({
            id: `rev-feedback-${current.revisions.length + 1}`,
            planId: id,
            actorId: 'user-teacher',
            actorName: '林志明',
            revisionType: 'teacher_feedback',
            reason: message,
            snapshotBefore: null,
            snapshotAfter: null,
            createdAt: '2026-12-15T03:00:00.000Z',
          }),
        ],
        guidanceCount: current.guidanceCount + 1,
      };
      plans = plans.map((plan) => (plan.id === id ? updated : plan));
      return json(updated);
    }
    if (/\/api\/v1\/teacher\/self-directed\/plans\/[^/]+\/approve$/.test(path)) {
      const id = path.split('/')[6]!;
      const note = (body as { note?: string }).note;
      const current = plans.find((plan) => plan.id === id)!;
      const updated: TeacherSelfDirectedPlan = {
        ...current,
        status: 'active',
        approvedAt: '2026-12-15T04:00:00.000Z',
        approvedBy: 'user-teacher',
        revisions: [
          ...current.revisions,
          makeRevision({
            id: 'rev-approve',
            planId: id,
            actorId: 'user-teacher',
            revisionType: 'approval',
            reason: note?.trim() || '教師已核准計畫書',
            snapshotBefore: null,
            snapshotAfter: null,
            createdAt: '2026-12-15T04:00:00.000Z',
          }),
        ],
      };
      plans = plans.map((plan) => (plan.id === id ? updated : plan));
      return json(updated);
    }
    if (/\/api\/v1\/learning-blocks\/self-directed\/logs\/[^/]+\/download$/.test(path)) {
      return json({
        url: 'https://s3.example.com/log-photo?X-Amz-Signature=secret',
        fileName: '自主學習週誌-第6週.jpg',
        expiresInSeconds: 300,
      });
    }
    if (path === '/api/v1/courses') {
      return json(courses);
    }
    if (/\/api\/v1\/teacher\/courses\/[^/]+\/self-assessments$/.test(path)) {
      if (method === 'POST') {
        const inputBody = body as Record<string, unknown>;
        return json(
          {
            id: 'assessment-new',
            courseId: 'c-1',
            subject: inputBody.subject,
            unitName: inputBody.unitName,
            title: inputBody.title,
            phase: inputBody.phase,
            isPublished: true,
            createdAt: '2026-12-15T05:00:00.000Z',
            createdBy: 'user-teacher',
            questions: (inputBody.questions as Array<Record<string, unknown>>).map((q, index) => ({
              id: `q-new-${index}`,
              orderIndex: index,
              conceptTag: q.conceptTag,
              stem: q.stem,
              options: q.options,
              correctIndex: q.correctIndex,
              explanation: q.explanation,
            })),
          },
          201,
        );
      }
      return json({ items: assessments });
    }
    if (/\/api\/v1\/teacher\/courses\/[^/]+\/self-assessments\/[^/]+\/concept-stats$/.test(path)) {
      return json(
        options.stats
          ? options.stats()
          : { assessmentId: 'assessment-a', totalParticipants: 0, privacyThresholdMet: false, stats: [] },
      );
    }
    if (path === '/api/v1/parent/overview') {
      return json({
        children: [
          {
            studentUserId: 'stu-1',
            displayName: '王小明',
            courses: [],
            recentSessions: [],
          },
        ],
      });
    }
    if (path === '/api/v1/parent/reports') {
      return json({ enabled: true, items: [] });
    }
    if (path === '/api/v1/parent/children/stu-1/assignments') {
      return json({ studentId: 'stu-1', studentName: '王小明', items: [] });
    }
    if (path === '/api/v1/parent/children/stu-1/learning-blocks') {
      return json(
        (options as { digest?: unknown }).digest ?? {
          studentId: 'stu-1',
          selfDirectedHours: 12,
          targetHours: 18,
          loggedThisWeek: true,
          weeklyReviewedErrors: 8,
          weeklyMasteredErrors: 5,
          errorTitle: '不該出現的單題錯題',
          ranking: 1,
        },
      );
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });
  return { fetchMock, calls, plans: () => plans };
}

function expectNoForbidden() {
  const text = document.body.textContent ?? '';
  for (const term of [...FORBIDDEN_LEARNING_BLOCK_TERMS, ...FORBIDDEN_UI_TERMS, ...EVALUATIVE_TERMS]) {
    expect(text, `畫面不得出現禁用字眼「${term}」`).not.toContain(term);
  }
}

describe('M8.5-B 教師端自主學習指導', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('自主學習指導旗標關閉時不渲染雷達也不呼叫端點', async () => {
    setToken('teacher-token');
    const server = createTeacherServer({
      flags: { ...ALL_LEARNING_FLAGS_ON, self_directed_plan: false },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);

    expect(await screen.findByText('自主學習指導功能尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path === '/api/v1/me/module-flags')).toBe(true),
    );
    expect(server.calls.some((call) => call.path === '/api/v1/teacher/self-directed/plans')).toBe(false);
    expect(screen.queryByText('班級學生進度名單')).not.toBeInTheDocument();
  });

  it('指導雷達顯示 API 計數與狀態標籤，篩選膠囊向後端取對應名單', async () => {
    setToken('teacher-token');
    const server = createTeacherServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);

    expect(await screen.findByText('班級學生進度名單')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '全部（4）' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '待審核計畫書（1）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '卡關／兩週未紀錄（2）' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '進行順利（1）' })).toBeInTheDocument();
    expect(
      screen.getByText('超過 14 天沒有新紀錄的學生也會出現在「卡關／兩週未紀錄」。'),
    ).toBeInTheDocument();

    const listSection = screen.getByRole('heading', { name: '班級學生進度名單' }).closest('div') as HTMLElement;
    expect(within(listSection).getByText('待審核計畫書')).toBeInTheDocument();
    expect(within(listSection).getByText('卡關求助')).toBeInTheDocument();
    expect(within(listSection).getByText('兩週未紀錄')).toBeInTheDocument();
    expect(within(listSection).getByText('進行順利')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '卡關／兩週未紀錄（2）' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) =>
            call.path === '/api/v1/teacher/self-directed/plans' && call.search === '?status=stuck',
        ),
      ).toBe(true),
    );
    expect(await screen.findByText('周小安')).toBeInTheDocument();
    expect(screen.queryByText('陳怡君')).not.toBeInTheDocument();
    // 計數恆為全體，不因篩選改變
    expect(screen.getByRole('button', { name: '全部（4）' })).toBeInTheDocument();

    expectNoForbidden();
  });

  it('學生詳情顯示里程碑、每週紀錄與照片下載，一鍵點撥片語立即送出回饋', async () => {
    setToken('teacher-token');
    const server = createTeacherServer();
    vi.stubGlobal('fetch', server.fetchMock);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    withAuth('teacher', <TeacherSelfDirectedPage />);
    await screen.findByText('班級學生進度名單');
    fireEvent.click(screen.getByRole('button', { name: /林佳穎/ }));

    expect(await screen.findByRole('heading', { name: '林佳穎：做一個解決生活問題的小工具' })).toBeInTheDocument();
    expect(screen.getByText('最新學生動態')).toBeInTheDocument();
    expect(screen.getAllByText(/完成第一個可執行的查詢小工具/).length).toBeGreaterThan(0);
    expect(screen.getByText(/階段一｜第 1–3 週：環境安裝與基礎語法/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下載照片' }));
    await waitFor(() => expect(openSpy).toHaveBeenCalled());
    expect(openSpy).toHaveBeenCalledWith(
      'https://s3.example.com/log-photo?X-Amz-Signature=secret',
      '_blank',
      'noopener,noreferrer',
    );

    fireEvent.click(screen.getByRole('button', { name: '建議縮小主題範圍' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) =>
            call.path === '/api/v1/teacher/self-directed/plans/plan-smooth/feedback' &&
            call.method === 'POST',
        ),
      ).toBe(true),
    );
    const feedbackCall = server.calls.find(
      (call) => call.path === '/api/v1/teacher/self-directed/plans/plan-smooth/feedback',
    );
    expect(feedbackCall?.body).toEqual({ message: '建議縮小主題範圍' });
    expect(await screen.findByText('已點撥 林佳穎：建議縮小主題範圍')).toBeInTheDocument();
    expect(screen.getByText('已送出指導回饋（1）')).toBeInTheDocument();
    expect(screen.getAllByText('建議縮小主題範圍').length).toBeGreaterThanOrEqual(2);
  });

  it('自由回饋空白時擋下，填寫後送出並清空輸入框', async () => {
    setToken('teacher-token');
    const server = createTeacherServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);
    await screen.findByText('班級學生進度名單');
    fireEvent.click(screen.getByRole('button', { name: /林佳穎/ }));
    await screen.findByRole('heading', { name: '林佳穎：做一個解決生活問題的小工具' });

    fireEvent.click(screen.getByRole('button', { name: '送出回饋' }));
    expect(await screen.findByText('請填寫回饋內容')).toBeInTheDocument();
    expect(server.calls.some((call) => call.path.endsWith('/feedback'))).toBe(false);

    const textarea = screen.getByLabelText('給學生的具體回饋');
    fireEvent.change(textarea, { target: { value: '請補上實作照片讓進度更完整。' } });
    fireEvent.click(screen.getByRole('button', { name: '送出回饋' }));
    expect(await screen.findByText('已送出回饋給 林佳穎')).toBeInTheDocument();
    expect((screen.getByLabelText('給學生的具體回饋') as HTMLTextAreaElement).value).toBe('');
  });

  it('核准計畫書需經確認彈窗，核准後狀態更新為已核准', async () => {
    setToken('teacher-token');
    const server = createTeacherServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);
    await screen.findByText('班級學生進度名單');
    fireEvent.click(screen.getByRole('button', { name: /陳怡君/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: '核准計畫書（進入執行階段）' }),
    );
    const dialog = await screen.findByRole('dialog', { name: '核准計畫書' });
    const scope = within(dialog);
    fireEvent.change(scope.getByLabelText('給學生的話（選填）'), {
      target: { value: '主題明確，請按進度執行。' },
    });
    fireEvent.click(scope.getByRole('button', { name: '核准計畫書' }));

    await waitFor(() =>
      expect(
        server.calls.some(
          (call) =>
            call.path === '/api/v1/teacher/self-directed/plans/plan-pending/approve' &&
            call.method === 'POST',
        ),
      ).toBe(true),
    );
    const approveCall = server.calls.find(
      (call) => call.path === '/api/v1/teacher/self-directed/plans/plan-pending/approve',
    );
    expect(approveCall?.body).toEqual({ note: '主題明確，請按進度執行。' });
    expect(await screen.findByText('已核准 陳怡君 的自主學習計畫')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '已核准計畫書 ✓' })).toBeDisabled();
    expect(screen.getByText('這份計畫書已經核准')).toBeInTheDocument();
  });

  it('概念自我評測分頁：匿名熱點未滿 5 人時整塊統計不渲染', async () => {
    setToken('teacher-token');
    const server = createTeacherServer({
      stats: () => ({
        assessmentId: 'assessment-a',
        totalParticipants: 3,
        privacyThresholdMet: false,
        stats: [],
      }),
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);
    await screen.findByText('班級學生進度名單');
    fireEvent.click(screen.getByRole('tab', { name: '概念自我評測' }));

    expect(
      await screen.findByText('老師看得到全班哪個觀念最易卡關，但永遠看不到個人單題錯誤。'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('作答人數未滿 5 人：暫不顯示班級概念分布'),
    ).toBeInTheDocument();
    expect(screen.getByText('人數達 5 人以上才會呈現，避免從統計猜到個人。')).toBeInTheDocument();
    expect(screen.queryByText('餘式定理')).not.toBeInTheDocument();
    expect(screen.queryByText(/已練習 \d+ 人/)).not.toBeInTheDocument();
    expect(screen.queryByText('陳怡君')).not.toBeInTheDocument();
    expect(screen.queryByText('林佳穎')).not.toBeInTheDocument();
  });

  it('概念自我評測分頁：達匿名門檻顯示概念錯誤率與錯因，不顯示個別學生', async () => {
    setToken('teacher-token');
    const server = createTeacherServer({
      stats: () => ({
        assessmentId: 'assessment-a',
        totalParticipants: 6,
        privacyThresholdMet: true,
        stats: [
          {
            conceptTag: '餘式定理',
            wrongCount: 3,
            totalCount: 5,
            wrongRate: 0.6,
            causes: [{ cause: '觀念模糊', count: 3 }],
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);
    await screen.findByText('班級學生進度名單');
    fireEvent.click(screen.getByRole('tab', { name: '概念自我評測' }));
    expect(await screen.findByText('已練習 6 人（達匿名門檻 ✓）')).toBeInTheDocument();
    expect(screen.getByText('餘式定理')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
    expect(screen.getByText('錯因集中：觀念模糊 60%')).toBeInTheDocument();
    expect(screen.getByText('可作為講解參考')).toBeInTheDocument();
    expect(screen.queryByText('陳怡君')).not.toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('stu-pending');
    expect(text).not.toContain('stu-smooth');
  });

  it('教師可建立概念自我評測並送出題目、正解與概念標籤', async () => {
    setToken('teacher-token');
    const server = createTeacherServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('teacher', <TeacherSelfDirectedPage />);
    await screen.findByText('班級學生進度名單');
    fireEvent.click(screen.getByRole('tab', { name: '概念自我評測' }));
    await screen.findByRole('button', { name: /多項式單元測驗/ });
    fireEvent.click(await screen.findByRole('button', { name: '＋ 新增自我評測' }));
    const dialog = await screen.findByRole('dialog', { name: '新增概念自我評測' });
    const scope = within(dialog);

    fireEvent.change(scope.getByLabelText(/科目（必填）/), { target: { value: '數學' } });
    fireEvent.change(scope.getByLabelText(/單元（必填）/), { target: { value: '三角比' } });
    fireEvent.change(scope.getByLabelText(/標題（必填）/), { target: { value: '三角比小測驗' } });
    fireEvent.change(scope.getByLabelText(/題幹（必填）/), {
      target: { value: '30 度角的正弦值是多少？' },
    });
    fireEvent.change(scope.getByLabelText('選項 1（必填）'), { target: { value: '1/2' } });
    fireEvent.change(scope.getByLabelText('選項 2（必填）'), { target: { value: '1' } });
    fireEvent.click(scope.getByRole('radio', { name: '第 1 題正解（選項 1）' }));
    fireEvent.change(scope.getByLabelText(/概念標籤（必填）/), { target: { value: '特殊角三角函數' } });
    fireEvent.change(scope.getByLabelText(/詳解（選填）/), { target: { value: '記住特殊角對照表。' } });

    fireEvent.click(scope.getByRole('button', { name: '建立自我評測' }));
    await waitFor(() =>
      expect(
        server.calls.some(
          (call) =>
            call.method === 'POST' &&
            call.path === '/api/v1/teacher/courses/c-1/self-assessments',
        ),
      ).toBe(true),
    );
    const createCall = server.calls.find(
      (call) =>
        call.method === 'POST' && call.path === '/api/v1/teacher/courses/c-1/self-assessments',
    );
    expect(createCall?.body).toMatchObject({
      subject: '數學',
      unitName: '三角比',
      title: '三角比小測驗',
      phase: 'post',
      questions: [
        {
          conceptTag: '特殊角三角函數',
          stem: '30 度角的正弦值是多少？',
          options: ['1/2', '1'],
          correctIndex: 0,
          explanation: '記住特殊角對照表。',
        },
      ],
    });
    expect(await screen.findByText('已建立自我評測，學生作答後才會出現匿名熱點')).toBeInTheDocument();
  });

  it('導覽晶片與路徑空間依旗標切換', () => {
    const on = { ...DEFAULT_MODULE_FLAGS, selfDirectedPlan: true, selfAssessmentErrorlog: true };
    const studentOn = spaceChips('student', 'space', on).map((chip) => chip.label);
    expect(studentOn).toEqual(expect.arrayContaining(['自主學習', '錯題本與自測']));
    const flagsOff = { ...DEFAULT_MODULE_FLAGS, selfDirectedPlan: false, selfAssessmentErrorlog: false };
    const studentOff = spaceChips('student', 'space', flagsOff).map((chip) => chip.label);
    expect(studentOff).not.toContain('自主學習');
    expect(studentOff).not.toContain('錯題本與自測');
    const teacherOn = spaceChips('teacher', 'space', on).map((chip) => chip.label);
    expect(teacherOn).toContain('自主學習指導');
    expect(spaceChips('teacher', 'space', flagsOff).map((chip) => chip.label)).not.toContain(
      '自主學習指導',
    );
    expect(spaceForPath('/student/self-directed', 'student')).toBe('space');
    expect(spaceForPath('/student/error-notebook', 'student')).toBe('space');
    expect(spaceForPath('/teacher/self-directed', 'teacher')).toBe('space');
  });
});

describe('M8.5-B 家長端正向自主學習摘要', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('顯示累計時數與目標、本週有無紀錄與本週複習與已克服題數', async () => {
    setToken('parent-token');
    const server = createTeacherServer();
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('parent', <ParentReportsPage />);

    const section = await screen.findByRole('region', { name: '孩子自主學習與複習進度' });
    const scope = within(section);
    expect(scope.getByText('孩子自主學習與複習進度')).toBeInTheDocument();
    expect(
      scope.getByText('只呈現投入與正向進度；不顯示每一題對錯、成績或班級比較。'),
    ).toBeInTheDocument();
    expect(scope.getByText('12 / 18 小時')).toBeInTheDocument();
    expect(scope.getByText('自主學習累計時數')).toBeInTheDocument();
    expect(scope.getByText('本週已有紀錄')).toBeInTheDocument();
    expect(scope.getByText('8 題')).toBeInTheDocument();
    expect(scope.getByText('本週自主複習題數')).toBeInTheDocument();
    expect(scope.getByText('5 題')).toBeInTheDocument();
    expect(scope.getByText('本週已克服題數')).toBeInTheDocument();
    expect(scope.getByText('複習紀錄只呈現題數，不顯示題目內容。')).toBeInTheDocument();
    const progress = scope.getByRole('progressbar', { name: '自主學習時數' });
    expect(progress).toHaveAttribute('aria-valuetext', '累計 12 小時，目標 18 小時');
    // 只呈現正向數字，不提供任何動作或單題資訊
    expect(scope.queryByRole('button')).not.toBeInTheDocument();
    expect(scope.queryByRole('link')).not.toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('不該出現的單題錯題');
    expect(text).not.toContain('ranking');
    for (const term of [...FORBIDDEN_LEARNING_BLOCK_TERMS, ...FORBIDDEN_UI_TERMS, ...EVALUATIVE_TERMS]) {
      expect(text, `家長畫面不得出現禁用字眼「${term}」`).not.toContain(term);
    }
  });

  it('本週尚未紀錄時使用中性提示，不顯示催促文字', async () => {
    setToken('parent-token');
    const server = createTeacherServer();
    // 以自訂回應覆寫 digest
    const originalFetch = server.fetchMock;
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/parent/children/stu-1/learning-blocks')) {
        return json({
          studentId: 'stu-1',
          selfDirectedHours: 4,
          targetHours: 18,
          loggedThisWeek: false,
          weeklyReviewedErrors: 0,
          weeklyMasteredErrors: 0,
        });
      }
      return originalFetch(input, init);
    });
    vi.stubGlobal('fetch', fetchMock);

    withAuth('parent', <ParentReportsPage />);
    const section = await screen.findByRole('region', { name: '孩子自主學習與複習進度' });
    const scope = within(section);
    expect(scope.getByText('本週尚未紀錄')).toBeInTheDocument();
    expect(scope.queryByText('本週已有紀錄')).not.toBeInTheDocument();
    expect(scope.getByText('4 / 18 小時')).toBeInTheDocument();
  });

  it('沒有任何自主學習紀錄時顯示空狀態，不顯示 0 進度條', async () => {
    setToken('parent-token');
    const server = createTeacherServer();
    const originalFetch = server.fetchMock;
    const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/parent/children/stu-1/learning-blocks')) {
        return json({
          studentId: 'stu-1',
          selfDirectedHours: 0,
          targetHours: 0,
          loggedThisWeek: false,
          weeklyReviewedErrors: 0,
          weeklyMasteredErrors: 0,
        });
      }
      return originalFetch(input, init);
    });
    vi.stubGlobal('fetch', fetchMock);

    withAuth('parent', <ParentReportsPage />);
    expect(await screen.findByText('還沒有自主學習紀錄')).toBeInTheDocument();
    expect(screen.getByText('孩子開始每週紀錄後，這裡會顯示投入進度。')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar', { name: '自主學習時數' })).not.toBeInTheDocument();
  });

  it('parent_digest 旗標關閉時不渲染摘要也不呼叫摘要端點', async () => {
    setToken('parent-token');
    const server = createTeacherServer({
      flags: { ...ALL_LEARNING_FLAGS_ON, parent_digest: false },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('parent', <ParentReportsPage />);
    expect(await screen.findByText('家長報告尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path === '/api/v1/me/module-flags')).toBe(true),
    );
    expect(
      server.calls.some((call) => call.path === '/api/v1/parent/children/stu-1/learning-blocks'),
    ).toBe(false);
    expect(screen.queryByText('孩子自主學習與複習進度')).not.toBeInTheDocument();
  });
});
