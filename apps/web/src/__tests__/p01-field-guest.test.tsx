import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type {
  CreateFieldGuestInviteResponse,
  FieldGuestJoinResponse,
  FieldGuestStateResponse,
  FieldGuestStreamItem,
  ProjectedRoomState,
} from '@comclass/contracts';
import { FieldGuestPage } from '../pages/FieldGuestPage.js';
import { FieldCommandPanel } from '../components/classroom/FieldCommandPanel.js';
import { ProjectorView } from '../components/ProjectorView.js';

const apiMocks = vi.hoisted(() => ({
  joinFieldGuest: vi.fn(),
  createFieldGuestInvite: vi.fn(),
  listFieldGuestState: vi.fn(),
  revokeFieldGuestInvite: vi.fn(),
  approveFieldGuest: vi.fn(),
  disconnectFieldGuest: vi.fn(),
  listFieldAssets: vi.fn(),
  getLiveKitToken: vi.fn(),
}));

vi.mock('../lib/api-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api-client.js')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      joinFieldGuest: (...args: unknown[]) => apiMocks.joinFieldGuest(...args),
      createFieldGuestInvite: (...args: unknown[]) => apiMocks.createFieldGuestInvite(...args),
      listFieldGuestState: (...args: unknown[]) => apiMocks.listFieldGuestState(...args),
      revokeFieldGuestInvite: (...args: unknown[]) => apiMocks.revokeFieldGuestInvite(...args),
      approveFieldGuest: (...args: unknown[]) => apiMocks.approveFieldGuest(...args),
      disconnectFieldGuest: (...args: unknown[]) => apiMocks.disconnectFieldGuest(...args),
      listFieldAssets: (...args: unknown[]) => apiMocks.listFieldAssets(...args),
      getLiveKitToken: (...args: unknown[]) => apiMocks.getLiveKitToken(...args),
    },
    getToken: () => 'test-token',
  };
});

const wsMock = vi.hoisted(() => ({
  state: null as unknown,
  connection: 'connected' as 'connecting' | 'connected' | 'disconnected',
}));

vi.mock('../lib/use-session-ws.js', () => ({
  useSessionWs: () => ({
    state: wsMock.state,
    connection: wsMock.connection,
    connected: wsMock.connection === 'connected',
    client: null,
    clientRef: { current: null },
    send: vi.fn(),
    close: vi.fn(),
  }),
}));

const GEAR = /LiveKit|WS Token|Rate Limit|TTL|ADR|WebSocket/i;

function joinedResponse(overrides: Partial<FieldGuestJoinResponse> = {}): FieldGuestJoinResponse {
  return {
    guestId: '0193f000-0000-7000-8000-000000009001',
    sessionId: '0193f000-0000-7000-8000-000000009002',
    guestLabel: '科博館解說員',
    anonAlias: 'F-01',
    status: 'waiting_preview',
    wsToken: 'ws-token',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    livekit: null,
    ...overrides,
  };
}

function guestState(overrides: Partial<ProjectedRoomState> = {}): ProjectedRoomState {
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
      title: '博物館化石觀察',
      curriculumCodes: [],
      payload: { slides: [{ title: '暴龍化石', markdown: '觀察' }] },
    },
    blocksSummary: [
      { id: 'b1', title: '博物館化石觀察', type: 'presentation', phase: 'in_class', order: 0 },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlight: null,
    timer: null,
    observerCount: 0,
    participants: [],
    ...overrides,
  };
}

function streamItem(overrides: Partial<FieldGuestStreamItem> = {}): FieldGuestStreamItem {
  return {
    guestId: '0193f000-0000-7000-8000-000000009001',
    guestLabel: '科博館解說員',
    status: 'waiting_preview',
    livekitIdentity: 'field-guest-0193f000-0000-7000-8000-000000009001',
    approvedAt: null,
    disconnectedAt: null,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('P0-1 外景訪客公開頁 FieldGuestPage', () => {
  beforeEach(() => {
    wsMock.state = null;
    wsMock.connection = 'connected';
    apiMocks.joinFieldGuest.mockReset();
    apiMocks.joinFieldGuest.mockResolvedValue(joinedResponse());
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('?code= 自動帶入、顯示候診狀態、友善降級提示與 >=48px 熱區、零工程術語', async () => {
    wsMock.state = {
      sessionId: 's1',
      viewerRole: 'field',
      fieldGuest: { selfStatus: 'waiting_preview', approved: null },
      fieldTask: null,
    };
    const { container } = render(
      <MemoryRouter initialEntries={['/field-guest?code=123456']}>
        <ToastProvider>
          <FieldGuestPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    const codeInput = screen.getByLabelText('6 碼邀請碼') as HTMLInputElement;
    expect(codeInput.value).toBe('123456');
    const joinButton = screen.getByRole('button', { name: '加入直播' });
    expect(joinButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText('暱稱或單位'), {
      target: { value: '科博館解說員' },
    });
    fireEvent.click(joinButton);

    await waitFor(() =>
      expect(apiMocks.joinFieldGuest).toHaveBeenCalledWith({
        code: '123456',
        guestLabel: '科博館解說員',
      }),
    );
    expect(await screen.findByTestId('field-guest-status')).toHaveTextContent(
      '等待主講老師核准',
    );
    await waitFor(() =>
      expect(screen.getByTestId('field-guest-degrade')).toHaveTextContent('尚未開啟即時影像'),
    );
    expect(screen.getByTestId('field-guest-task')).toHaveTextContent('等待主講老師指派任務');
    expect(screen.getByTestId('field-guest-viewfinder')).toBeInTheDocument();

    for (const name of ['切換前後鏡頭', '麥克風靜音', '離開直播']) {
      const button = screen.getByRole('button', { name });
      expect(button.className).toMatch(/min-h-(12|16)/);
      expect(button.className).toMatch(/min-w-(12|16)/);
    }
    expect(container.textContent ?? '').not.toMatch(GEAR);
  });

  it('?token= 邀請連結自動帶入，候診→核准→切斷狀態切換', async () => {
    wsMock.state = {
      sessionId: 's1',
      viewerRole: 'field',
      fieldGuest: { selfStatus: 'waiting_preview', approved: null },
      fieldTask: { id: 't1', text: '拍下暴龍化石頭骨', assignedAtMs: 1 },
    };
    const { rerender } = render(
      <MemoryRouter initialEntries={['/field-guest?token=invite-token-abc']}>
        <ToastProvider>
          <FieldGuestPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('邀請連結已帶入')).toBeInTheDocument();
    expect(screen.queryByLabelText('6 碼邀請碼')).toBeNull();
    fireEvent.change(screen.getByLabelText('暱稱或單位'), {
      target: { value: '科博館解說員' },
    });
    fireEvent.click(screen.getByRole('button', { name: '加入直播' }));
    await waitFor(() =>
      expect(apiMocks.joinFieldGuest).toHaveBeenCalledWith({
        token: 'invite-token-abc',
        guestLabel: '科博館解說員',
      }),
    );
    expect(await screen.findByTestId('field-guest-task')).toHaveTextContent(
      '主講老師指令：拍下暴龍化石頭骨',
    );
    expect(screen.getByTestId('field-guest-status')).toHaveTextContent('等待主講老師核准');

    wsMock.state = {
      sessionId: 's1',
      viewerRole: 'field',
      fieldGuest: { selfStatus: 'approved_on_stage', approved: { guestLabel: '科博館解說員', status: 'approved_on_stage' } },
      fieldTask: { id: 't1', text: '拍下暴龍化石頭骨', assignedAtMs: 1 },
    };
    rerender(
      <MemoryRouter initialEntries={['/field-guest?token=invite-token-abc']}>
        <ToastProvider>
          <FieldGuestPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('field-guest-status')).toHaveTextContent('已投放大屏直播中');

    wsMock.state = {
      sessionId: 's1',
      viewerRole: 'field',
      fieldGuest: { selfStatus: 'disconnected', approved: null },
      fieldTask: null,
    };
    rerender(
      <MemoryRouter initialEntries={['/field-guest?token=invite-token-abc']}>
        <ToastProvider>
          <FieldGuestPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('field-guest-status')).toHaveTextContent('連線已切斷');
    expect(screen.getByRole('alert')).toHaveTextContent('連線已切斷');
  });
});

describe('P0-1 主講外景面板 FieldCommandPanel', () => {
  let serverGuests: FieldGuestStreamItem[] = [];
  beforeEach(() => {
    serverGuests = [streamItem()];
    apiMocks.listFieldAssets.mockResolvedValue([]);
    apiMocks.listFieldGuestState.mockImplementation(async () => ({
      invites: [],
      guests: serverGuests,
    }) satisfies FieldGuestStateResponse);
    apiMocks.approveFieldGuest.mockImplementation(async () => {
      const updated = streamItem({
        status: 'approved_on_stage',
        approvedAt: new Date().toISOString(),
      });
      serverGuests = [...serverGuests.filter((guest) => guest.guestId !== updated.guestId), updated];
      return updated;
    });
    apiMocks.disconnectFieldGuest.mockImplementation(async () => {
      const updated = streamItem({
        status: 'disconnected',
        disconnectedAt: new Date().toISOString(),
      });
      serverGuests = [...serverGuests.filter((guest) => guest.guestId !== updated.guestId), updated];
      return updated;
    });
    apiMocks.createFieldGuestInvite.mockResolvedValue({
      id: '0193f000-0000-7000-8000-000000009010',
      code: '654321',
      token: 'invite-link-token',
      invitePath: '/field-guest?token=invite-link-token',
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      revokedAt: null,
      createdAt: new Date().toISOString(),
    } satisfies CreateFieldGuestInviteResponse);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('產生 6 碼邀請、核准投放大屏、結束大屏投影（不斷線）與移除此連線', async () => {
    const onSendCommand = vi.fn();
    render(
      <ToastProvider>
        <FieldCommandPanel
          state={guestState({ projectorView: 'field_live' })}
          onSendCommand={onSendCommand}
        />
      </ToastProvider>,
    );
    await screen.findByText('科博館解說員');

    fireEvent.click(screen.getByRole('button', { name: '核准投放大屏' }));
    await waitFor(() =>
      expect(apiMocks.approveFieldGuest).toHaveBeenCalledWith(
        's1',
        '0193f000-0000-7000-8000-000000009001',
        'test-token',
      ),
    );
    const endProjection = await screen.findByRole('button', { name: '結束大屏投影' });
    expect(endProjection.className).toContain('min-h-12');
    fireEvent.click(endProjection);
    expect(onSendCommand).toHaveBeenCalledWith('control.set_view', { view: 'block' });
    expect(apiMocks.disconnectFieldGuest).not.toHaveBeenCalled();

    const removeButton = screen.getByRole('button', { name: '移除此連線' });
    fireEvent.click(removeButton);
    await waitFor(() =>
      expect(apiMocks.disconnectFieldGuest).toHaveBeenCalledWith(
        's1',
        '0193f000-0000-7000-8000-000000009001',
        'test-token',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '產生 6 碼邀請' }));
    await waitFor(() =>
      expect(apiMocks.createFieldGuestInvite).toHaveBeenCalledWith('s1', {}, 'test-token'),
    );
    expect(await screen.findByTestId('field-guest-code')).toHaveTextContent('654321');
    expect(screen.getByText(/\/field-guest\?token=invite-link-token/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '一鍵複製' }).className).toMatch(/min-h-12/);
    expect(screen.getByRole('button', { name: '撤銷' })).toBeInTheDocument();
  });

  it('大屏切回簡報後，已核准的外景可再次投放大屏且不斷線', async () => {
    const onSendCommand = vi.fn();
    apiMocks.listFieldGuestState.mockResolvedValue({
      invites: [],
      guests: [streamItem({ status: 'approved_on_stage', approvedAt: new Date().toISOString() })],
    } satisfies FieldGuestStateResponse);
    render(
      <ToastProvider>
        <FieldCommandPanel
          state={guestState({ projectorView: 'block' })}
          onSendCommand={onSendCommand}
        />
      </ToastProvider>,
    );
    const reProject = await screen.findByRole('button', { name: '投放大屏' });
    fireEvent.click(reProject);
    expect(onSendCommand).toHaveBeenCalledWith('control.set_view', { view: 'field_live' });
    expect(apiMocks.disconnectFieldGuest).not.toHaveBeenCalled();
  });
});

describe('P0-1 大屏外景直播 ProjectorView', () => {
  beforeEach(() => {
    apiMocks.getLiveKitToken.mockRejectedValue(new Error('media unavailable'));
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it('未核准或非 field_live 時不顯示外景直播', () => {
    const state = guestState({
      viewerRole: 'projector',
      projectorView: 'field_live',
      fieldGuest: { approved: null },
    });
    render(
      <ToastProvider>
        <ProjectorView state={state} />
      </ToastProvider>,
    );
    expect(screen.queryByTestId('projector-field-live')).toBeNull();
  });

  it('已核准且 field_live 時顯示外景直播、標題 >= 48px、零按鈕與友善提示', async () => {
    const state = guestState({
      viewerRole: 'projector',
      projectorView: 'field_live',
      fieldGuest: {
        approved: {
          guestLabel: '科博館解說員',
          livekitIdentity: 'field-guest-g1',
          status: 'approved_on_stage',
        },
      },
    });
    render(
      <ToastProvider>
        <ProjectorView state={state} />
      </ToastProvider>,
    );
    const section = await screen.findByTestId('projector-field-live');
    expect(section).toHaveTextContent('外景直播：科博館解說員');
    const title = within(section).getByRole('heading', { name: '外景直播：科博館解說員' });
    expect(title.className).toContain('text-[48px]');
    expect(within(section).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('王小明')).toBeNull();
    expect(await within(section).findByText(/尚未開啟即時外景影像/)).toBeInTheDocument();
    expect(section.textContent ?? '').not.toMatch(GEAR);
  });
});
