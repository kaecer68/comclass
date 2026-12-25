import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import { ProjectorView } from '../components/ProjectorView.js';
import { ProjectorPage } from '../pages/ProjectorPage.js';
import { StudentSessionView } from '../pages/StudentSessionPage.js';

const wsMock = vi.hoisted(() => {
  interface FakeOptions {
    onState: (state: unknown) => void;
    onConnectionChange?: (connected: boolean) => void;
  }
  class FakeClient {
    static instances: FakeClient[] = [];
    options: FakeOptions;
    constructor(options: FakeOptions) {
      this.options = options;
      FakeClient.instances.push(this);
    }
    connect() {
      this.options.onConnectionChange?.(true);
    }
    close() {
      this.options.onConnectionChange?.(false);
    }
  }
  return { FakeClient };
});

vi.mock('../lib/ws-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/ws-client.js')>();
  return { ...actual, SessionWsClient: wsMock.FakeClient };
});

vi.mock('../lib/api-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api-client.js')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      getWhiteboardDocuments: async () => ({ documents: [], groups: [], myGroupId: null }),
      listFieldAssets: async () => [],
      getAiTutorSettings: async () => null,
      updateAiTutorSettings: async () => ({ enabled: false, maxHintLevel: 1 }),
      pairProjector: async () => ({ sessionId: 's1', wsToken: 'token' }),
    },
    getToken: () => 'test-token',
  };
});

function makeState(overrides: Partial<ProjectedRoomState> = {}): ProjectedRoomState {
  return {
    sessionId: 's1',
    viewerRole: 'lead',
    status: 'live',
    deliveryMode: 'general',
    auditPolicy: 'enrolled_only',
    version: 1,
    activeBlockId: 'b1',
    activeBlock: {
      id: 'b1',
      type: 'presentation',
      phase: 'in_class',
      order: 0,
      title: '海岸觀察',
      curriculumCodes: [],
      payload: {
        slides: [{ title: '潮間帶', markdown: '退潮時才看得到' }],
      },
    },
    blocksSummary: [
      { id: 'b1', title: '海岸觀察', type: 'presentation', phase: 'in_class', order: 0 },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlight: null,
    timer: null,
    observerCount: 0,
    pairingCode: '654321',
    joinCode: 'ABC234',
    participants: [
      {
        participantId: 'stu1',
        displayName: '王小明',
        anonAlias: 'S-01',
        role: 'student',
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
      },
    ],
    ...overrides,
  };
}

function renderConsole(overrides: Partial<ProjectedRoomState> = {}) {
  const sendCmd = vi.fn();
  render(
    <ToastProvider>
      <LeadConsoleView state={makeState(overrides)} onSendCommand={sendCmd} />
    </ToastProvider>,
  );
  return { sendCmd };
}

describe('教師端投影畫面狀態', () => {
  it('顯示目前投影畫面正在顯示的內容，切換分頁後仍然看得到', () => {
    renderConsole();

    expect(screen.getByText('投影畫面正在顯示：課堂內容：海岸觀察')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /^學生/ }));
    expect(screen.getByText('投影畫面正在顯示：課堂內容：海岸觀察')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /^外景/ }));
    expect(screen.getByText('投影畫面正在顯示：課堂內容：海岸觀察')).toBeInTheDocument();
  });

  it('暫停投影畫面會送出 control.set_view blank，讓投影畫面真的停止顯示', () => {
    const { sendCmd } = renderConsole();

    fireEvent.click(screen.getByRole('button', { name: '暫停投影畫面' }));
    expect(sendCmd).toHaveBeenCalledWith('control.set_view', { view: 'blank' });
  });

  it('投影畫面已經暫停時可以重新開始投影', () => {
    const { sendCmd } = renderConsole({ projectorView: 'blank' });

    expect(screen.getByText('投影畫面已暫停：已暫停投影（投影畫面是空白畫面）')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '暫停投影畫面' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '開始投影' }));
    expect(sendCmd).toHaveBeenCalledWith('control.set_view', { view: 'block' });
  });

  it('預覽投影可以在對話框看到投影內容，且不離開教師工作區', () => {
    renderConsole();

    expect(screen.queryByRole('dialog', { name: '投影預覽' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '預覽投影' }));

    const dialog = screen.getByRole('dialog', { name: '投影預覽' });
    // 對話框要 portal 到 body，否則會被 GlassPanel 的 backdrop-filter 限制住
    expect(dialog.parentElement).toBe(document.body);
    expect(within(dialog).getByText('潮間帶')).toBeInTheDocument();
    // 教師工作區本身沒有被換掉
    expect(screen.getByRole('tab', { name: /^授課/ })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: '關閉預覽' }));
    expect(screen.queryByRole('dialog', { name: '投影預覽' })).toBeNull();
  });

  it('投影畫面在暫停時不顯示任何課堂內容', () => {
    render(
      <ToastProvider>
        <ProjectorView state={makeState({ projectorView: 'blank' })} />
      </ToastProvider>,
    );

    expect(screen.getByTestId('projector-blank')).toBeInTheDocument();
    expect(screen.queryByTestId('projector-slide')).toBeNull();
    expect(screen.queryByText('潮間帶')).toBeNull();
  });
});

describe('投影畫面連線狀態', () => {
  it('投影畫面斷線時顯示明確的重新連線狀態，不會一片空白', () => {
    window.sessionStorage.setItem(
      'comclass.projector.s1',
      JSON.stringify({ sessionId: 's1', token: 'token' }),
    );

    render(
      <MemoryRouter initialEntries={['/sessions/s1/projector']}>
        <ToastProvider>
          <Routes>
            <Route path="/sessions/:id/projector" element={<ProjectorPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );

    const client = wsMock.FakeClient.instances.at(-1);
    expect(client).toBeDefined();
    act(() => {
      client?.options.onState(makeState({ viewerRole: 'projector' }));
    });
    expect(screen.getByTestId('projector-slide')).toBeInTheDocument();

    act(() => {
      client?.options.onConnectionChange?.(false);
    });

    const banner = screen.getByTestId('projector-connection-banner');
    expect(banner.textContent).toContain('連線中斷');
    expect(banner.textContent).toContain('重新連線');
    // 斷線時仍保留最後一個畫面，不會變成空白
    expect(screen.getByTestId('projector-slide')).toBeInTheDocument();
  });
});

describe('學生頁首', () => {
  it('不顯示學生人數，避免出現「學生 1 人」', () => {
    render(
      <ToastProvider>
        <StudentSessionView state={makeState({ viewerRole: 'student' })} onSendCommand={vi.fn()} />
      </ToastProvider>,
    );

    expect(screen.queryByText(/學生 \d+ 人/)).toBeNull();
  });
});
