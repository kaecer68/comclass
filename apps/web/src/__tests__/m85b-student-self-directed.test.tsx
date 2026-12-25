import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setToken } from '../lib/api-client.js';
import { FORBIDDEN_LEARNING_BLOCK_TERMS } from '../lib/learning-blocks-labels.js';
import { FORBIDDEN_UI_TERMS } from '../lib/assignment-labels.js';
import { StudentSelfDirectedPage } from '../pages/student/StudentSelfDirectedPage.js';
import { MilestoneList } from '../components/learning-blocks/MilestoneList.js';
import {
  ALL_LEARNING_FLAGS_ON,
  flagsResponse,
  json,
  makeLog,
  makeMilestones,
  makePlan,
  makeRevision,
  pickFile,
  withAuth,
} from './m85b-helpers.js';

interface CallRecord {
  method: string;
  path: string;
  body: unknown;
}

function createServer(handlers: {
  flags?: Record<string, boolean>;
  getPlans?: () => unknown;
  postPlan?: (body: Record<string, unknown>) => unknown;
  postLog?: (body: Record<string, unknown>) => unknown;
  postRevision?: (body: Record<string, unknown>) => unknown;
  postExport?: (body: Record<string, unknown>) => unknown;
  postSplit?: () => unknown;
  putUpload?: () => void;
} = {}) {
  const calls: CallRecord[] = [];
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://upload.example.com')) {
      handlers.putUpload?.();
      calls.push({ method: (init?.method ?? 'GET').toUpperCase(), path: url, body: null });
      return json({}, 200);
    }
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
    calls.push({ method, path, body });

    if (path === '/api/v1/me/module-flags') {
      return flagsResponse(handlers.flags ?? ALL_LEARNING_FLAGS_ON);
    }
    if (path === '/api/v1/student/self-directed/plans' && method === 'GET') {
      return json({ items: handlers.getPlans ? handlers.getPlans() : [] });
    }
    if (path === '/api/v1/student/self-directed/plans' && method === 'POST') {
      return json(
        handlers.postPlan
          ? handlers.postPlan(body as Record<string, unknown>)
          : makePlan({ status: 'pending_approval', logs: [], revisions: [] }),
        201,
      );
    }
    if (path === '/api/v1/student/self-directed/logs/init-upload') {
      return json(
        {
          uploadId: '01940000-0000-7000-8000-0000000000a1',
          originalKey:
            'quarantine/learning-blocks/org-1/self-directed/01940000-0000-7000-8000-0000000000a1',
          uploadUrl: 'https://upload.example.com/put-object',
          expiresInSeconds: 900,
        },
        201,
      );
    }
    if (/\/api\/v1\/student\/self-directed\/plans\/[^/]+\/logs$/.test(path)) {
      return json(
        handlers.postLog
          ? handlers.postLog(body as Record<string, unknown>)
          : {
              log: makeLog(),
              plan: makePlan(),
            },
        201,
      );
    }
    if (/\/api\/v1\/student\/self-directed\/plans\/[^/]+\/revisions$/.test(path)) {
      return json(
        handlers.postRevision
          ? handlers.postRevision(body as Record<string, unknown>)
          : { plan: makePlan(), revision: makeRevision() },
      );
    }
    if (/\/api\/v1\/student\/self-directed\/plans\/[^/]+\/ai-split$/.test(path)) {
      return json(
        handlers.postSplit
          ? handlers.postSplit()
          : { mode: 'fallback', milestones: makeMilestones(), message: '不該顯示的後端訊息' },
      );
    }
    if (/\/api\/v1\/student\/self-directed\/plans\/[^/]+\/export-pdf$/.test(path)) {
      return json(
        handlers.postExport
          ? handlers.postExport(body as Record<string, unknown>)
          : {
              export: {
                id: 'export-1',
                planId: 'plan-1',
                reflection: '',
                status: 'ready',
                fileSizeBytes: 1887436,
                within4mbLimit: true,
                errorMessage: null,
                createdAt: '2026-12-15T02:00:00.000Z',
                completedAt: '2026-12-15T02:01:00.000Z',
              },
              portfolioArtifactId: null,
              portfolioMode: null,
            },
        201,
      );
    }
    if (/\/api\/v1\/student\/self-directed\/exports\/[^/]+\/download$/.test(path)) {
      return json({
        url: 'https://s3.example.com/signed?X-Amz-Signature=secret',
        fileName: '自主學習多元表現報告.pdf',
        expiresInSeconds: 300,
      });
    }
    if (/\/api\/v1\/student\/self-directed\/plans\/[^/]+$/.test(path) && method === 'GET') {
      return json(makePlan());
    }
    if (/\/api\/v1\/learning-blocks\/self-directed\/logs\/[^/]+\/download$/.test(path)) {
      return json({
        url: 'https://s3.example.com/photo?X-Amz-Signature=secret',
        fileName: '自主學習週誌-第3週.jpg',
        expiresInSeconds: 300,
      });
    }
    return json({ error: { code: 'NOT_FOUND', message: `unexpected ${path}`, requestId: 'r' } }, 404);
  });
  return { fetchMock, calls };
}

function expectNoForbidden() {
  const text = document.body.textContent ?? '';
  for (const term of [...FORBIDDEN_LEARNING_BLOCK_TERMS, ...FORBIDDEN_UI_TERMS]) {
    expect(text, `畫面不得出現禁用字眼「${term}」`).not.toContain(term);
  }
}

describe('M8.5-B 學生端自主學習計畫', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('沒有計畫時顯示空狀態與新增計畫書按鈕', async () => {
    setToken('student-token');
    const server = createServer({ getPlans: () => [] });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);

    expect(await screen.findByText('還沒有自主學習計畫')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '＋ 新增計畫書（3 分鐘範本）' })).toBeInTheDocument();
    expect(server.calls.some((call) => call.path === '/api/v1/student/self-directed/plans')).toBe(true);
  });

  it('計畫主卡顯示狀態、時數進度、API 里程碑與可展開的微調歷史，且無禁用字眼', async () => {
    setToken('student-token');
    const plan = makePlan({
      revisions: [
        makeRevision({ id: 'rev-1', reason: '第一次調整原因', createdAt: '2026-12-11T02:00:00.000Z' }),
        makeRevision({ id: 'rev-2', reason: '第二次調整原因', createdAt: '2026-12-12T02:00:00.000Z' }),
      ],
      logs: [
        makeLog({ id: 'log-2', weekNo: 4, hoursSpent: 2, createdAt: '2026-12-12T02:00:00.000Z' }),
        makeLog({ id: 'log-1', weekNo: 3, hoursSpent: 2 }),
      ],
      totalHours: 4,
    });
    const server = createServer({ getPlans: () => [plan] });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);

    expect(await screen.findByText('做一個解決生活問題的小工具')).toBeInTheDocument();
    expect(screen.getByText('執行中（指導老師已核准）')).toBeInTheDocument();
    expect(
      screen.getByText('類型：程式實作｜指導老師：林志明｜學期：114 學年度第 1 學期'),
    ).toBeInTheDocument();
    expect(screen.getByText('累計執行時數：4 / 18 小時')).toBeInTheDocument();
    expect(
      screen.getByText('再完成 14 小時即可達標，彙整上傳學習歷程多元表現'),
    ).toBeInTheDocument();
    const progress = screen.getByRole('progressbar', { name: '自主學習時數進度' });
    expect(progress).toHaveAttribute('aria-valuetext', '累計 4 小時，目標 18 小時');

    // 里程碑來自 API（不寫死），第一階段已完成、第二階段待進行
    expect(screen.getByText(/階段一｜第 1–3 週：環境安裝與基礎語法/)).toBeInTheDocument();
    expect(screen.getByText('已完成・4 小時')).toBeInTheDocument();
    expect(screen.getByText('待進行・預計 5 小時')).toBeInTheDocument();
    expect(screen.getByText('4 階段進度・可隨時微調')).toBeInTheDocument();

    // 微調歷史預設只顯示最近 1 筆，可展開全部
    expect(screen.getByText('第二次調整原因')).toBeInTheDocument();
    expect(screen.queryByText('第一次調整原因')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看全部微調紀錄（共 2 筆）' }));
    expect(screen.getByText('第一次調整原因')).toBeInTheDocument();
    expect(screen.getAllByText('調整前').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('調整後').length).toBeGreaterThanOrEqual(1);

    // 最近每週紀錄
    expect(screen.getByText('第 4 週・2 小時')).toBeInTheDocument();
    expect(screen.getByText('第 3 週・2 小時')).toBeInTheDocument();

    expectNoForbidden();
  });

  it('自主學習旗標關閉時整頁功能隱藏且不呼叫計畫端點', async () => {
    setToken('student-token');
    const server = createServer({
      flags: { ...ALL_LEARNING_FLAGS_ON, self_directed_plan: false },
      getPlans: () => [makePlan()],
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);

    expect(await screen.findByText('自主學習功能尚未開啟')).toBeInTheDocument();
    await waitFor(() =>
      expect(server.calls.some((call) => call.path === '/api/v1/me/module-flags')).toBe(true),
    );
    expect(server.calls.some((call) => call.path === '/api/v1/student/self-directed/plans')).toBe(false);
    expect(screen.queryByText('階段里程碑')).not.toBeInTheDocument();
  });

  it('新增計畫書可從起步範本帶入內容並送出審核', async () => {
    setToken('student-token');
    let createdBody: Record<string, unknown> | null = null;
    const server = createServer({
      getPlans: () => [],
      postPlan: (body) => {
        createdBody = body;
        return makePlan({
          title: String(body.title),
          status: 'pending_approval',
          logs: [],
          revisions: [],
        });
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);
    fireEvent.click(await screen.findByRole('button', { name: '＋ 新增計畫書（3 分鐘範本）' }));
    expect(await screen.findByRole('dialog', { name: '新增 18 週自主學習計畫書' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '程式實作' }));
    const titleInput = screen.getByLabelText(/學習主題名稱/) as HTMLInputElement;
    expect(titleInput.value).toBe('做一個解決生活問題的小工具');
    fireEvent.change(titleInput, { target: { value: '我的天氣小工具' } });

    fireEvent.click(screen.getByRole('button', { name: '送出計畫書給老師審核' }));
    await waitFor(() => expect(createdBody).not.toBeNull());
    expect(createdBody).toMatchObject({
      title: '我的天氣小工具',
      category: 'coding',
      targetHours: 18,
      submit: true,
    });
    expect((createdBody as unknown as { milestones: unknown[] } | null)?.milestones).toHaveLength(4);
    expect(await screen.findByText('我的天氣小工具')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('每週微紀錄未預設狀態並逐項驗證，送出後累計時數更新', async () => {
    setToken('student-token');
    const basePlan = makePlan({ logs: [], totalHours: 4, revisions: [] });
    const newLog = makeLog({ id: 'log-new', weekNo: 4, hoursSpent: 2, moodStatus: 'smooth' });
    let submittedBody: Record<string, unknown> | null = null;
    const server = createServer({
      getPlans: () => [basePlan],
      postLog: (body) => {
        submittedBody = body;
        return { log: newLog, plan: { ...basePlan, totalHours: 6, logs: [newLog] } };
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);
    await screen.findByText('做一個解決生活問題的小工具');

    expect(screen.getByRole('button', { name: '進行順利' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '卡關求助' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '微調方向' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('本次時數（小時）')).toHaveAttribute('placeholder', '例：2');

    fireEvent.change(screen.getByLabelText('本次時數（小時）'), { target: { value: '0.2' } });
    fireEvent.click(screen.getByRole('button', { name: '送出本週紀錄並累計時數' }));
    expect(
      await screen.findByText('請輸入 0.5 到 12 之間的時數（以 0.5 小時為單位）'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('本次時數（小時）'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '送出本週紀錄並累計時數' }));
    expect(await screen.findByText('請填寫一句話紀錄')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/一句話記錄本週完成或卡住的地方/), {
      target: { value: '完成第一個小程式並修好錯誤。' },
    });
    expect(screen.getByLabelText('週次')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '送出本週紀錄並累計時數' }));
    await waitFor(() => expect(submittedBody).not.toBeNull());
    expect(submittedBody).toMatchObject({
      hoursSpent: 2,
      moodStatus: 'smooth',
      summary: '完成第一個小程式並修好錯誤。',
    });
    expect(await screen.findByText('累計執行時數：6 / 18 小時')).toBeInTheDocument();
    expect(screen.getByText('第 4 週・2 小時')).toBeInTheDocument();
  });

  it('每週微紀錄照片走預簽名上傳並帶入送出，送出後顯示安全檢查中', async () => {
    setToken('student-token');
    const basePlan = makePlan({ logs: [], totalHours: 4, revisions: [] });
    const pendingLog = makeLog({
      id: 'log-photo',
      weekNo: 5,
      hoursSpent: 1,
      hasPhoto: true,
      scanStatus: 'pending',
      mimeType: 'image/jpeg',
      fileSizeBytes: 1024,
    });
    let logBody: Record<string, unknown> | null = null;
    const server = createServer({
      getPlans: () => [basePlan],
      postLog: (body) => {
        logBody = body;
        return { log: pendingLog, plan: { ...basePlan, totalHours: 5, logs: [pendingLog] } };
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);
    await screen.findByText('做一個解決生活問題的小工具');

    fireEvent.click(screen.getByRole('button', { name: '進行順利' }));
    fireEvent.change(screen.getByLabelText('本次時數（小時）'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/一句話記錄本週完成或卡住的地方/), {
      target: { value: '畫出流程圖並貼上實作照片。' },
    });

    const input = screen.getByLabelText('選擇照片或文件');
    fireEvent.change(input, { target: { files: [pickFile()] } });

    await waitFor(() =>
      expect(server.calls.some((call) => call.path.endsWith('/logs/init-upload'))).toBe(true),
    );
    expect(server.calls.some((call) => call.method === 'PUT')).toBe(true);
    expect(await screen.findByText('已上傳，送出後進行安全檢查')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '送出本週紀錄並累計時數' })).not.toBeDisabled(),
    );

    fireEvent.click(screen.getByRole('button', { name: '送出本週紀錄並累計時數' }));
    await waitFor(() => expect(logBody).not.toBeNull());
    expect(logBody).toMatchObject({
      photo: {
        uploadId: '01940000-0000-7000-8000-0000000000a1',
        fileName: '實作照片.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 4,
      },
    });
    expect(await screen.findByText('安全檢查中…')).toBeInTheDocument();
  });

  it('AI 拆解降級時顯示固定說明與可編輯階段，套用後送出期中調整', async () => {
    setToken('student-token');
    const plan = makePlan({ status: 'draft', logs: [], totalHours: 0, revisions: [] });
    let revisionBody: Record<string, unknown> | null = null;
    const server = createServer({
      getPlans: () => [plan],
      postSplit: () => ({
        mode: 'fallback',
        milestones: makeMilestones(),
        message: '不該顯示的後端訊息',
      }),
      postRevision: (body) => {
        revisionBody = body;
        return { plan: { ...plan, milestones: makeMilestones() }, revision: makeRevision() };
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);
    await screen.findByText('草稿（尚未送出）');
    fireEvent.click(screen.getByRole('button', { name: 'AI 幫我把點子拆成 18 週進度' }));

    expect(
      await screen.findByText('目前未啟用 AI 模型，已先給你標準 4 階段模板，可以直接修改。'),
    ).toBeInTheDocument();
    expect(screen.queryByText('不該顯示的後端訊息')).not.toBeInTheDocument();
    expect(await screen.findByLabelText('階段一 目標')).toHaveValue('環境安裝與基礎語法');

    fireEvent.click(screen.getByRole('button', { name: '套用到我的計畫' }));
    await waitFor(() => expect(revisionBody).not.toBeNull());
    expect(revisionBody).toMatchObject({ reason: '依 AI 拆解草稿調整階段進度' });
    expect((revisionBody as unknown as { milestones: unknown[] } | null)?.milestones).toHaveLength(4);
  });

  it('AI 功能關閉時不顯示 AI 拆解按鈕', async () => {
    setToken('student-token');
    const server = createServer({
      flags: { ...ALL_LEARNING_FLAGS_ON, ai_tutor: false },
      getPlans: () => [makePlan({ status: 'draft', logs: [], totalHours: 0, revisions: [] })],
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);
    await screen.findByText('草稿（尚未送出）');
    expect(screen.queryByRole('button', { name: 'AI 幫我把點子拆成 18 週進度' })).not.toBeInTheDocument();
  });

  it('成果報告預覽顯示摘要、4 MB 檢核與下載，不把網址印在畫面上', async () => {
    setToken('student-token');
    const plan = makePlan({
      courseId: 'course-1',
      logs: [
        makeLog({ id: 'log-1', hasPhoto: true, photoReady: true, scanStatus: 'ready' }),
        makeLog({ id: 'log-2', weekNo: 4, hasPhoto: true, scanStatus: 'pending' }),
      ],
      revisions: [makeRevision()],
    });
    let exportBody: Record<string, unknown> | null = null;
    const server = createServer({
      getPlans: () => [plan],
      postExport: (body) => {
        exportBody = body;
        return {
          export: {
            id: 'export-1',
            planId: plan.id,
            reflection: String(body.reflection),
            status: 'ready',
            fileSizeBytes: 1887436,
            within4mbLimit: true,
            errorMessage: null,
            createdAt: '2026-12-15T02:00:00.000Z',
            completedAt: '2026-12-15T02:01:00.000Z',
          },
          portfolioArtifactId: 'artifact-1',
          portfolioMode: 'created',
        };
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    withAuth('student', <StudentSelfDirectedPage />);
    await screen.findByText('做一個解決生活問題的小工具');
    fireEvent.click(screen.getByRole('button', { name: '彙整成果報告' }));
    expect(await screen.findByRole('dialog', { name: '學習歷程多元表現報告預覽' })).toBeInTheDocument();
    expect(screen.getByText('已收錄 2 則每週紀錄、2 張實作照片。')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('跨週自我反思'), {
      target: { value: '這學期學會把問題拆小並逐週修正。' },
    });
    fireEvent.click(screen.getByLabelText('同時加入學習歷程草稿'));
    fireEvent.click(screen.getByRole('button', { name: '產生成果報告' }));

    await waitFor(() => expect(exportBody).not.toBeNull());
    expect(exportBody).toMatchObject({
      reflection: '這學期學會把問題拆小並逐週修正。',
      syncPortfolio: true,
    });
    expect(await screen.findByText('檔案大小 1.8 MB（符合上傳 4 MB 限制 ✓）')).toBeInTheDocument();
    expect(screen.getByText('成果報告已準備好 ✓')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下載成果報告（PDF）' }));
    await waitFor(() => expect(openSpy).toHaveBeenCalled());
    expect(openSpy).toHaveBeenCalledWith(
      'https://s3.example.com/signed?X-Amz-Signature=secret',
      '_blank',
      'noopener,noreferrer',
    );
    expect(document.body.textContent ?? '').not.toContain('X-Amz-Signature');
  });

  it('期中微調驗證原因與至少一項變更，只送出有改動的欄位', async () => {
    setToken('student-token');
    const plan = makePlan({ revisions: [] });
    let revisionBody: Record<string, unknown> | null = null;
    const server = createServer({
      getPlans: () => [plan],
      postRevision: (body) => {
        revisionBody = body;
        return {
          plan: { ...plan, title: String(body.title), revisions: [makeRevision()] },
          revision: makeRevision(),
        };
      },
    });
    vi.stubGlobal('fetch', server.fetchMock);

    withAuth('student', <StudentSelfDirectedPage />);
    await screen.findByText('做一個解決生活問題的小工具');
    fireEvent.click(screen.getByRole('button', { name: '申請微調計畫' }));
    expect(await screen.findByRole('dialog', { name: '申請期中計畫微調（保留原版紀錄）' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保留原版並提交調整' }));
    expect(await screen.findByText('請填寫調整原因')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/為什麼需要調整原定進度或目標/), {
      target: { value: '依實際進度調整主題名稱' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保留原版並提交調整' }));
    expect(await screen.findByText('請至少調整一項內容')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('學習主題名稱'), { target: { value: '天氣小工具二版' } });
    fireEvent.click(screen.getByRole('button', { name: '保留原版並提交調整' }));
    await waitFor(() => expect(revisionBody).not.toBeNull());
    expect(revisionBody).toEqual({ reason: '依實際進度調整主題名稱', title: '天氣小工具二版' });
    expect(await screen.findByText('天氣小工具二版')).toBeInTheDocument();
  });

  it('里程碑標題已含階段時不重複拼接階段編號', () => {
    render(
      <MilestoneList
        milestones={[{ title: '階段一：入門暖身', weeks: '第 1–3 週', hours: 3, description: '' }]}
        totalHours={0}
      />,
    );
    expect(screen.getByText('第 1–3 週：階段一：入門暖身')).toBeInTheDocument();
    expect(screen.queryByText(/階段一｜第 1–3 週：階段一/)).not.toBeInTheDocument();
  });
});
