import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';

const mocks = vi.hoisted(() => {
  class HubApiError extends Error {
    constructor(public status: number, public code: string, message: string) {
      super(message);
    }
  }
  return {
    HubApiError,
    token: null as string | null,
    hubApi: {
      auth: { me: vi.fn(), login: vi.fn(), register: vi.fn() },
      listResources: vi.fn(),
      getResource: vi.fn(),
      createResource: vi.fn(),
      saveProgress: vi.fn(),
      createReview: vi.fn(),
      saveBookmark: vi.fn(),
      updateBookmark: vi.fn(),
      deleteBookmark: vi.fn(),
      listBookmarks: vi.fn(),
      listCollections: vi.fn(),
      createCollection: vi.fn(),
      evidenceReport: vi.fn(),
      credits: vi.fn(),
      notebooklmExport: vi.fn(),
      importFlashcards: vi.fn(),
      parseText: vi.fn(),
      mediaInit: vi.fn(),
      mediaUpload: vi.fn(),
      mediaFinalize: vi.fn(),
      submitTakedownNotice: vi.fn(),
      submitPartnerApplication: vi.fn(),
      bridgeFork: vi.fn(),
      bridgePublish: vi.fn(),
      listSchoolLessons: vi.fn(),
      listTakedownCases: vi.fn(),
      listPartnerApplications: vi.fn(),
      takeDownCase: vi.fn(),
      counterNotice: vi.fn(),
    },
  };
});

vi.mock('../lib/hub-api-client.js', () => ({
  HubApiError: mocks.HubApiError,
  HUB_TOKEN_KEY: 'comclass.hub.token',
  getHubToken: () => mocks.token,
  setHubToken: (token: string) => { mocks.token = token; },
  clearHubToken: () => { mocks.token = null; },
  hubApi: mocks.hubApi,
}));

import { HubExplorePage } from '../pages/hub/HubExplorePage.js';
import { HubDetailPage } from '../pages/hub/HubDetailPage.js';
import { HubCreatePage } from '../pages/hub/HubCreatePage.js';
import { HubAlliancePage } from '../pages/hub/HubAlliancePage.js';
import { HubBagPage } from '../pages/hub/HubBagPage.js';

const FORBIDDEN = /YouTube IFrame|youtube-nocookie|台灣法遵閘門|百寶箱・輔導團・治理|OER/;

function wrap(node: React.ReactNode, initial = '/hub') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <ToastProvider>
        <Routes>
          <Route path="/hub" element={node} />
          <Route path="/hub/resources/:id" element={node} />
          <Route path="/hub/create" element={node} />
          <Route path="/hub/bag" element={node} />
          <Route path="/hub/alliance" element={node} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function resourceFixture() {
  return {
    id: 'r1',
    authorId: 'u1',
    slug: 'newton',
    resourceType: 'interactive_video',
    title: '牛頓第一運動定律',
    summary: '用生活情境認識慣性',
    subject: '自然科學',
    gradeBand: '國中',
    durationBucket: '15 分鐘',
    hardwareTier: 'projector_only',
    trustTier: 'classroom_tested',
    aiProvenance: 'human',
    licenseType: 'cc_by',
    visibility: 'public',
    commerceEligible: false,
    latestVersionId: 'v1',
    forkCount: 0,
    adoptedSchoolsCount: 0,
    adoptedCountiesCount: 0,
    status: 'active',
    embedProvider: 'youtube',
    embedUrl: 'https://www.youtube-nocookie.com/embed/abc123',
  };
}

beforeEach(() => {
  mocks.token = null;
  mocks.hubApi.auth.me.mockReset();
  for (const value of Object.values(mocks.hubApi)) {
    if (typeof value === 'function') (value as ReturnType<typeof vi.fn>).mockReset();
  }
  mocks.hubApi.listResources.mockResolvedValue({ items: [resourceFixture()], total: 1 });
  mocks.hubApi.listSchoolLessons.mockResolvedValue([]);
  mocks.hubApi.listTakedownCases.mockResolvedValue({ cases: [] });
  mocks.hubApi.listPartnerApplications.mockResolvedValue({ applications: [] });
  mocks.hubApi.listBookmarks.mockResolvedValue({ bookmarks: [] });
  mocks.hubApi.listCollections.mockResolvedValue({ collections: [] });
  mocks.hubApi.evidenceReport.mockResolvedValue({
    teacherName: '測試老師',
    plcName: '自然共備社群',
    linkedObservationCount: 2,
    totalResources: 1,
    markdown: '# 108 課綱共備與公開授課佐證表',
    filename: 'evidence.md',
    resources: [{ adoptedSchoolsCount: 2, adoptedCountiesCount: 1 }],
  });
  mocks.hubApi.credits.mockResolvedValue({ total: 20, entries: [] });
});

describe('Hub-Free 切片 2 公開前台', () => {
  it('探索頁：3 顆主選單、無管理員入口、搜尋與學段篩選、無禁用字眼', async () => {
    wrap(<HubExplorePage />);
    expect(screen.getByRole('link', { name: '找現成教案' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '把影片／簡報變互動課' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '我的備課袋' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '加入共創聯盟' })).toBeInTheDocument();
    expect(screen.queryByText('平台內容把關後台')).not.toBeInTheDocument();
    expect(screen.getByText('找下週要上的活教案，或把你的影片 15 秒變互動課')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('牛頓第一運動定律')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: '試看這堂課' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '國中' }));
    fireEvent.click(screen.getByRole('button', { name: '自然科學' }));
    await waitFor(() =>
      expect(mocks.hubApi.listResources).toHaveBeenLastCalledWith(
        expect.objectContaining({ gradeBand: '國中', subject: '自然科學' }),
      ),
    );
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
  });

  it('管理員才看得到平台內容把關後台入口', async () => {
    mocks.token = 'hub-token';
    mocks.hubApi.auth.me.mockResolvedValue({
      user: { id: 'a1', email: 'a@example.tw', displayName: '管理員', role: 'admin' },
    });
    wrap(<HubExplorePage />);
    await waitFor(() => expect(screen.getByRole('link', { name: '平台內容把關後台' })).toBeInTheDocument());
  });

  it('產生器：私人存班零攔截；公開需溫和確認彈窗並送出聲明', async () => {
    mocks.token = 'hub-token';
    mocks.hubApi.auth.me.mockResolvedValue({
      user: { id: 'u1', email: 'teacher@example.tw', displayName: '測試老師', role: 'creator' },
    });
    mocks.hubApi.createResource.mockResolvedValue({ resourceId: 'new1', versionId: 'newv1' });
    wrap(<HubCreatePage />, '/hub/create');
    await waitFor(() => expect(screen.getByText('測試老師')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('資源標題'), { target: { value: '我的互動微課' } });
    fireEvent.click(screen.getByRole('button', { name: '存到我的班級直接上課' }));
    await waitFor(() =>
      expect(mocks.hubApi.createResource).toHaveBeenCalledWith(
        expect.objectContaining({ visibility: 'private', title: '我的互動微課' }),
      ),
    );
    expect(screen.queryByRole('dialog', { name: '公開分享前快速確認' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '同時分享給全台老師（獲贈 +10 AI 備課額度）' }));
    const dialog = await screen.findByRole('dialog', { name: '公開分享前快速確認' });
    expect(within(dialog).getByText('為什麼需要確認？')).toBeInTheDocument();
    const confirmButton = within(dialog).getByRole('button', { name: '確認公開發佈' });
    expect(confirmButton).toBeDisabled();
    for (const label of [
      '內容為本人原創，或已取得公開分享與改作授權。',
      '已移除出版社課本、習作或題庫掃描圖片與文字。',
      '不包含學生影像、聲音、姓名、座號或可辨識個資。',
      '外部來源為原權利人公開分享，且保留原授權標示。',
    ]) {
      const checkbox = within(dialog).getByLabelText(label);
      expect(checkbox).not.toBeChecked();
      fireEvent.click(checkbox);
    }
    expect(confirmButton).toBeEnabled();
    fireEvent.click(confirmButton);
    await waitFor(() =>
      expect(mocks.hubApi.createResource).toHaveBeenCalledWith(
        expect.objectContaining({
          visibility: 'public',
          copyrightDeclarations: {
            originalWork: true,
            noTextbookScans: true,
            noStudentPii: true,
            embedSourceAuthorized: true,
          },
        }),
      ),
    );
  });

  it('公開分享：風險檢出時即使勾滿四項也不可送出', async () => {
    mocks.token = 'hub-token';
    mocks.hubApi.auth.me.mockResolvedValue({
      user: { id: 'u1', email: 'teacher@example.tw', displayName: '測試老師', role: 'creator' },
    });
    mocks.hubApi.createResource.mockResolvedValue({ resourceId: 'new2', versionId: 'newv2' });
    wrap(<HubCreatePage />, '/hub/create');
    await waitFor(() => expect(screen.getByText('測試老師')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('資源標題'), { target: { value: '康軒課本截圖分享' } });
    fireEvent.click(screen.getByRole('button', { name: '同時分享給全台老師（獲贈 +10 AI 備課額度）' }));
    const dialog = await screen.findByRole('dialog', { name: '公開分享前快速確認' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('請先移除或替換疑慮內容後再試');
    for (const label of [
      '內容為本人原創，或已取得公開分享與改作授權。',
      '已移除出版社課本、習作或題庫掃描圖片與文字。',
      '不包含學生影像、聲音、姓名、座號或可辨識個資。',
      '外部來源為原權利人公開分享，且保留原授權標示。',
    ]) {
      fireEvent.click(within(dialog).getByLabelText(label));
    }
    expect(within(dialog).getByRole('button', { name: '確認公開發佈' })).toBeDisabled();
    expect(mocks.hubApi.createResource).not.toHaveBeenCalled();
  });

  it('詳情頁：播放器旁檢核題、低調頁尾回報、NotebookLM 匯入轉換、無禁用字眼', async () => {
    mocks.hubApi.getResource.mockResolvedValue({
      resource: resourceFixture(),
      versions: [],
      latestVersion: {
        id: 'v1',
        embedProvider: 'youtube',
        embedUrl: 'https://www.youtube-nocookie.com/embed/abc123',
        snapshot: { blocks: [] },
      },
      checkpoints: [
        {
          id: 'cp1',
          triggerType: 'timestamp_sec',
          triggerValue: 30,
          promptType: 'single_choice',
          payload: { prompt: '公車煞車時身體往哪傾？', options: ['往前', '往後'] },
        },
      ],
      taxonomy: [],
    });
    mocks.hubApi.notebooklmExport.mockResolvedValue({ markdown: '# 來源', referenceLinks: [] });
    mocks.hubApi.importFlashcards.mockResolvedValue({ cards: [{ front: 'Q', back: 'A' }], blocks: [] });
    mocks.hubApi.parseText.mockResolvedValue({ blocks: [{ type: 'quiz' }], source: 'deterministic' });
    wrap(<HubDetailPage />, '/hub/resources/r1');
    await waitFor(() => expect(screen.getByText('牛頓第一運動定律')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: '← 返回找現成教案' })).toBeInTheDocument();
    expect(screen.getByText(/公車煞車時身體往哪傾？/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '往後' }));
    expect(document.body.textContent ?? '').not.toMatch(FORBIDDEN);
    fireEvent.click(screen.getByRole('button', { name: '回報內容問題' }));
    expect(screen.getByRole('dialog', { name: '回報內容問題' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '關閉' }));

    fireEvent.click(screen.getByRole('button', { name: '搭配 NotebookLM 做音檔／閃卡' }));
    const notebook = screen.getByRole('dialog', { name: '搭配 NotebookLM 做音檔／閃卡' });
    fireEvent.change(within(notebook).getByPlaceholderText(/question,answer/), {
      target: { value: 'question,answer\nQ,A' },
    });
    fireEvent.click(within(notebook).getByRole('button', { name: '匯入閃卡 CSV' }));
    await waitFor(() => expect(mocks.hubApi.importFlashcards).toHaveBeenCalledWith('question,answer\nQ,A'));
    fireEvent.change(within(notebook).getByPlaceholderText(/貼上 Google Docs/), {
      target: { value: '# 學習指南\n1. 問題？\nA. 選項' },
    });
    fireEvent.click(within(notebook).getByRole('button', { name: '文字轉積木' }));
    await waitFor(() => expect(mocks.hubApi.parseText).toHaveBeenCalled());
  });

  it('語音導覽：先上傳位元組成功才 finalize；上傳失敗不 finalize', async () => {
    mocks.hubApi.getResource.mockResolvedValue({
      resource: resourceFixture(),
      versions: [],
      latestVersion: { id: 'v1', embedProvider: 'youtube', embedUrl: 'https://www.youtube-nocookie.com/embed/abc123', snapshot: { blocks: [] } },
      checkpoints: [],
      taxonomy: [],
    });
    mocks.hubApi.mediaInit.mockResolvedValue({
      assetId: 'asset-1',
      originalKey: 'hub-media/asset-1/original',
      uploadKey: 'hub-media/asset-1/original',
      scanStatus: 'pending',
      uploadUrl: '/hub-api/v1/media/asset-1/upload',
    });
    mocks.hubApi.mediaUpload.mockResolvedValue({
      assetId: 'asset-1',
      originalKey: 'hub-media/asset-1/original',
      uploaded: true,
      sizeBytes: 5,
    });
    mocks.hubApi.mediaFinalize.mockResolvedValue({ asset: { id: 'asset-1', scanStatus: 'scanning' } });
    const order: string[] = [];
    mocks.hubApi.mediaUpload.mockImplementation(async () => {
      order.push('upload');
      return { assetId: 'asset-1', originalKey: 'hub-media/asset-1/original', uploaded: true, sizeBytes: 5 };
    });
    mocks.hubApi.mediaFinalize.mockImplementation(async () => {
      order.push('finalize');
      return { asset: { id: 'asset-1', scanStatus: 'scanning' } };
    });
    wrap(<HubDetailPage />, '/hub/resources/r1');
    await waitFor(() => expect(screen.getByText('牛頓第一運動定律')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '搭配 NotebookLM 做音檔／閃卡' }));
    const notebook = screen.getByRole('dialog', { name: '搭配 NotebookLM 做音檔／閃卡' });
    const fileInput = notebook.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['audio'], 'overview.mp3', { type: 'audio/mpeg' });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(mocks.hubApi.mediaFinalize).toHaveBeenCalled());
    expect(order).toEqual(['upload', 'finalize']);
    expect(mocks.hubApi.mediaUpload).toHaveBeenCalledWith('asset-1', file, 'audio/mpeg');

    mocks.hubApi.mediaUpload.mockRejectedValueOnce(new Error('網路中斷'));
    fireEvent.change(fileInput, { target: { files: [new File(['audio2'], 'overview2.mp3', { type: 'audio/mpeg' })] } });
    await waitFor(() => expect(screen.getByText('語音檔上傳失敗，請確認網路與檔案後再試。')).toBeInTheDocument());
    expect(mocks.hubApi.mediaFinalize).toHaveBeenCalledTimes(1);
  });

  it('詳情頁：非白名單嵌入網址不渲染 iframe，改為安全外連', async () => {
    mocks.hubApi.getResource.mockResolvedValue({
      resource: resourceFixture(),
      versions: [],
      latestVersion: {
        id: 'v1',
        embedProvider: 'none',
        embedUrl: 'https://evil.example.com/embed',
        snapshot: { blocks: [] },
      },
      checkpoints: [],
      taxonomy: [],
    });
    wrap(<HubDetailPage />, '/hub/resources/r1');
    await waitFor(() => expect(screen.getByText('牛頓第一運動定律')).toBeInTheDocument());
    expect(document.querySelector('iframe')).toBeNull();
    const external = screen.getByRole('link', { name: '開啟原始內容' });
    expect(external).toHaveAttribute('href', 'https://evil.example.com/embed');
    expect(external).toHaveAttribute('target', '_blank');
    expect(external).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('共創聯盟申請與備課袋佐證表', async () => {
    mocks.hubApi.submitPartnerApplication.mockResolvedValue({ application: { id: 'p1' } });
    wrap(<HubAlliancePage />, '/hub/alliance');
    expect(screen.getByText('縣市教網中心・學校・輔導團')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '填寫共創聯盟申請' }));
    const dialog = screen.getByRole('dialog', { name: '共創聯盟申請' });
    fireEvent.change(within(dialog).getByLabelText('學校／單位／社群名稱'), { target: { value: '臺北市教網中心' } });
    fireEvent.change(within(dialog).getByLabelText('聯絡人姓名'), { target: { value: '林主任' } });
    fireEvent.change(within(dialog).getByLabelText('聯絡電子郵件'), { target: { value: 'lin@example.tw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '送出申請' }));
    await waitFor(() =>
      expect(mocks.hubApi.submitPartnerApplication).toHaveBeenCalledWith(
        expect.objectContaining({ orgName: '臺北市教網中心', contactEmail: 'lin@example.tw' }),
      ),
    );

    mocks.token = 'hub-token';
    mocks.hubApi.auth.me.mockResolvedValue({
      user: { id: 'u1', email: 'teacher@example.tw', displayName: '測試老師', role: 'creator' },
    });
    wrap(<HubBagPage />, '/hub/bag');
    await waitFor(() => expect(screen.getByText(/108 課綱共備與公開授課佐證表/)).toBeInTheDocument());
    expect(screen.getByText(/教師：測試老師/)).toBeInTheDocument();
  });
});
