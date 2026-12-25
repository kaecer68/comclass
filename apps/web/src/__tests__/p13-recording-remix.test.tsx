import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { ToastProvider } from '@comclass/ui';
import type { VideoRecording } from '@comclass/contracts';
import { RecordingRemixModal } from '../components/RecordingRemixModal.js';
import { RecordingPanel } from '../components/RecordingPanel.js';

const recording: VideoRecording = {
  id: '11111111-1111-7111-8111-111111111111',
  sessionId: '22222222-2222-7222-8222-222222222222',
  courseId: '33333333-3333-7333-8333-333333333333',
  title: '潮間帶觀察',
  status: 'ready',
  source: 'livekit_egress',
  durationSeconds: 600,
  sizeBytes: 1024,
  captionsStatus: 'ready',
  publishedSchool: true,
  error: null,
  createdAt: '2026-12-20T01:00:00.000Z',
  readyAt: '2026-12-20T01:10:00.000Z',
  expiresAt: null,
};

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response);
}

const fetchMock = vi.fn();

beforeEach(() => {
  sessionStorage.setItem('comclass.token', 'school-token');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function renderModal(props: Partial<ComponentProps<typeof RecordingRemixModal>> = {}) {
  return render(
    <ToastProvider>
      <RecordingRemixModal open recording={recording} onClose={() => undefined} {...props} />
    </ToastProvider>,
  );
}

function checkAllDeclarations() {
  fireEvent.click(screen.getByLabelText('內容為本人原創，或已取得公開分享與改作授權。'));
  fireEvent.click(screen.getByLabelText('已移除出版社課本、習作或題庫掃描圖片與文字。'));
  fireEvent.click(screen.getByLabelText('不包含學生影像、聲音、姓名、座號或可辨識個資。'));
  fireEvent.click(screen.getByLabelText('外部來源為原權利人公開分享，且保留原授權標示。'));
}

describe('P1-3 課堂錄影二度編排與 Learn Hub 發佈', () => {
  it('裁剪區間不合法時顯示錯誤並停用存回與公開發佈', () => {
    renderModal();
    const save = screen.getByRole('button', { name: '存回校內我的教案' });
    const publish = screen.getByRole('button', { name: '公開發佈至 Learn Hub' });
    expect(save).toBeEnabled();
    expect(publish).toBeDisabled();

    fireEvent.change(screen.getByLabelText('裁剪開始秒數'), { target: { value: '700' } });
    fireEvent.change(screen.getByLabelText('裁剪結束秒數'), { target: { value: '600' } });
    expect(screen.getByText('裁剪結束秒數必須大於開始秒數。')).toBeInTheDocument();
    expect(save).toBeDisabled();
    expect(publish).toBeDisabled();
  });

  it('檢核題可新增／刪除，單選題少於兩個選項時提示並停用送出', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: '新增檢核題' }));
    expect(screen.getByLabelText('第 2 題題目')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('第 2 題題型'), {
      target: { value: 'single_choice' },
    });
    fireEvent.change(screen.getByLabelText('第 2 題題目'), {
      target: { value: '哪一項是潮間帶的生物？' },
    });
    expect(
      screen.getByText('第 2 題單選檢核至少需要 2 個選項（以逗號或換行分隔）。'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '存回校內我的教案' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('第 2 題選項（以逗號或換行分隔）'), {
      target: { value: '寄居蟹, 仙人掌' },
    });
    expect(
      screen.queryByText('第 2 題單選檢核至少需要 2 個選項（以逗號或換行分隔）。'),
    ).not.toBeInTheDocument();

    const secondFieldset = screen.getByLabelText('第 2 題題目').closest('fieldset');
    expect(secondFieldset).not.toBeNull();
    fireEvent.click(within(secondFieldset as HTMLElement).getByRole('button', { name: '刪除' }));
    expect(screen.queryByLabelText('第 2 題題目')).not.toBeInTheDocument();
  });

  it('存回校內我的教案：送出 media_intro、quiz、reflection 並顯示教案編輯頁連結', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/v1/lessons' && init?.method === 'POST') {
        return json({ id: 'lesson-123', title: '潮間帶觀察（互動剪輯課）' });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    renderModal();
    fireEvent.change(screen.getByLabelText('裁剪結束秒數'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('第 1 題題目'), {
      target: { value: '觀察到什麼證據？' },
    });
    fireEvent.click(screen.getByRole('button', { name: '新增檢核題' }));
    fireEvent.change(screen.getByLabelText('第 2 題題型'), {
      target: { value: 'single_choice' },
    });
    fireEvent.change(screen.getByLabelText('第 2 題題目'), {
      target: { value: '哪一項是正確的？' },
    });
    fireEvent.change(screen.getByLabelText('第 2 題選項（以逗號或換行分隔）'), {
      target: { value: '甲, 乙' },
    });

    // 公開發佈仍被未勾具結擋住，但存回校內不受法務欄位阻擋
    expect(screen.getByRole('button', { name: '公開發佈至 Learn Hub' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '存回校內我的教案' }));

    expect(await screen.findByRole('link', { name: '前往教案編輯頁' })).toHaveAttribute(
      'href',
      '/teacher/lessons/lesson-123/edit',
    );
    const lessonCall = fetchMock.mock.calls.find(([url]) => url === '/api/v1/lessons');
    expect(lessonCall).toBeTruthy();
    const payload = JSON.parse(String((lessonCall?.[1] as RequestInit).body)) as {
      title: string;
      subject: string;
      gradeBand: string;
      visibility: string;
      contentLicense: string;
      ast: { schemaVersion: number; blocks: Array<{ type: string; payload: Record<string, unknown> }> };
    };
    expect(payload.title).toBe('潮間帶觀察（互動剪輯課）');
    expect(payload.visibility).toBe('private');
    expect(payload.contentLicense).toBe('cc_by_sa');
    expect(payload.ast.schemaVersion).toBe(1);
    expect(payload.ast.blocks.map((block) => block.type)).toEqual([
      'media_intro',
      'quiz',
      'reflection',
    ]);
    const mediaIntro = payload.ast.blocks[0]!.payload as {
      provider: string;
      assetId: string;
      checkpoints: Array<{ atSeconds: number; label: string }>;
    };
    expect(mediaIntro.provider).toBe('upload');
    expect(mediaIntro.assetId).toBe(recording.id);
    expect(mediaIntro.checkpoints).toEqual([
      { atSeconds: 15, label: '觀察到什麼證據？' },
      { atSeconds: 30, label: '哪一項是正確的？' },
    ]);
    const quiz = payload.ast.blocks[1]!.payload as {
      questions: Array<{ kind: string; prompt: string; options: string[]; correctIndex: number }>;
    };
    expect(quiz.questions[0]).toMatchObject({
      kind: 'single_choice',
      prompt: '哪一項是正確的？',
      options: ['甲', '乙'],
      correctIndex: 0,
    });
    const reflection = payload.ast.blocks[2]!.payload as { prompts: string[] };
    expect(reflection.prompts).toEqual(['觀察到什麼證據？']);
  });

  it('公開發佈：學生影像未授權與具結未完成皆停用，完成後送出乾淨快照與檢核題', async () => {
    const youtubeUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/v1/hub-bridge/publish' && init?.method === 'POST') {
        return json(
          {
            hubResourceId: 'hub-resource-999',
            hubVersionId: 'hub-version-1',
            versionNum: 1,
            provenanceSignature: 'sig',
          },
          201,
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    renderModal();
    fireEvent.change(screen.getByLabelText('簡介（選填）'), {
      target: { value: '帶學生觀察潮間帶生物與環境證據。' },
    });
    fireEvent.change(screen.getByLabelText('公開來源影片網址（選填）'), {
      target: { value: youtubeUrl },
    });
    fireEvent.change(screen.getByLabelText('裁剪結束秒數'), { target: { value: '120' } });
    fireEvent.change(screen.getByLabelText('第 1 題題目'), {
      target: { value: '你觀察到什麼？' },
    });
    fireEvent.click(screen.getByLabelText('本影片包含學生影像或聲音'));
    expect(
      screen.getByText('影片含學生影像或聲音時，請先取得學生及監護人授權同意才能公開發佈。'),
    ).toBeInTheDocument();
    checkAllDeclarations();
    const publish = screen.getByRole('button', { name: '公開發佈至 Learn Hub' });
    expect(publish).toBeDisabled();

    fireEvent.click(screen.getByLabelText('已取得學生及監護人之公開影像／聲音授權同意'));
    expect(publish).toBeEnabled();
    fireEvent.click(publish);

    expect(await screen.findByRole('link', { name: '查看公開資源' })).toHaveAttribute(
      'href',
      '/hub/resources/hub-resource-999',
    );
    const publishCall = fetchMock.mock.calls.find(([url]) => url === '/api/v1/hub-bridge/publish');
    expect(publishCall).toBeTruthy();
    const payload = JSON.parse(String((publishCall?.[1] as RequestInit).body)) as {
      resourceType: string;
      licenseType: string;
      embedUrl: string | null;
      containsStudentMedia: boolean;
      studentMediaRelease: boolean;
      copyrightDeclarations: Record<string, boolean>;
      checkpoints: Array<{
        triggerType: string;
        triggerValue: number;
        promptType: string;
        payload: Record<string, unknown>;
      }>;
      snapshot: {
        clipRange: { startSeconds: number; endSeconds: number };
        blocks: Array<{ type: string; payload: Record<string, unknown> }>;
      };
    };
    expect(payload.resourceType).toBe('interactive_video');
    expect(payload.licenseType).toBe('cc_by');
    expect(payload.embedUrl).toBe(youtubeUrl);
    expect(payload.containsStudentMedia).toBe(true);
    expect(payload.studentMediaRelease).toBe(true);
    expect(payload.copyrightDeclarations).toEqual({
      originalWork: true,
      noTextbookScans: true,
      noStudentPii: true,
      embedSourceAuthorized: true,
    });
    expect(payload.checkpoints).toEqual([
      {
        triggerType: 'timestamp_sec',
        triggerValue: 15,
        promptType: 'reflection',
        payload: { prompt: '你觀察到什麼？' },
      },
    ]);
    expect(payload.snapshot.clipRange).toEqual({ startSeconds: 0, endSeconds: 120 });
    expect(payload.snapshot.blocks[0]?.type).toBe('media_intro');
    expect(payload.snapshot.blocks[0]?.payload.provider).toBe('youtube');
    expect(payload.snapshot.blocks[0]?.payload.mediaUrl).toBe(youtubeUrl);
    expect(JSON.stringify(payload.snapshot)).not.toMatch(/recordingId|sessionId/i);
  });

  it('前端清潔預檢擋下疑似教科書掃描字樣，但校內存回仍可用', () => {
    renderModal();
    fireEvent.change(screen.getByLabelText('標題'), {
      target: { value: '康軒課本掃描重點' },
    });
    checkAllDeclarations();
    expect(
      screen.getByText('偵測到疑似出版社教科書掃描或學生個資字樣，請修改內容後再公開發佈。'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '公開發佈至 Learn Hub' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '存回校內我的教案' })).toBeEnabled();
  });

  it('錄影卡片提供二度編排入口並開啟彈窗', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/recordings')) return json({ recordings: [recording] });
      throw new Error(`unexpected fetch ${url}`);
    });
    render(
      <ToastProvider>
        <RecordingPanel sessionId={recording.sessionId} sessionStatus="ended" />
      </ToastProvider>,
    );
    const entry = await screen.findByRole('button', { name: '二度編排／轉存互動課' });
    fireEvent.click(entry);
    expect(screen.getByRole('dialog', { name: '二度編排／轉存互動課' })).toBeInTheDocument();
    expect(screen.getByLabelText('標題')).toHaveValue('潮間帶觀察（互動剪輯課）');
  });

  it('未填公開來源網址直接發佈至 Learn Hub 時，快照不含校內 recording.id 與 assetId', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/v1/hub-bridge/publish') {
        return json(
          {
            hubResourceId: 'hub-resource-no-url',
            hubVersionId: 'hub-version-no-url',
            versionNum: 1,
            provenanceSignature: 'sig',
          },
          201,
        );
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    renderModal();
    checkAllDeclarations();
    fireEvent.click(screen.getByRole('button', { name: '公開發佈至 Learn Hub' }));

    expect(await screen.findByRole('link', { name: '查看公開資源' })).toHaveAttribute(
      'href',
      '/hub/resources/hub-resource-no-url',
    );
    const publishCall = fetchMock.mock.calls.find(([url]) => url === '/api/v1/hub-bridge/publish');
    expect(publishCall).toBeTruthy();
    const payload = JSON.parse(String((publishCall?.[1] as RequestInit).body)) as {
      snapshot: { blocks: Array<{ type: string; payload: Record<string, unknown> }> };
    };
    const serialized = JSON.stringify(payload.snapshot);
    expect(serialized).not.toContain(recording.id);
    expect(serialized).not.toMatch(/assetId|recordingId|sessionId/i);
  });
});
