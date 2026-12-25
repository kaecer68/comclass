import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';

vi.mock('../lib/classroom/use-classroom-controller.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/classroom/use-classroom-controller.js')>();
  return {
    ...actual,
    useClassroomController: vi.fn(actual.useClassroomController),
  };
});

import { useClassroomController } from '../lib/classroom/use-classroom-controller.js';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response);
}

function bridgeState(viewerRole: 'lead' | 'co_teacher'): ProjectedRoomState {
  return {
    sessionId: 's1',
    viewerRole,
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
      title: '潮間帶觀察',
      curriculumCodes: [],
      payload: { slides: [{ title: '退潮', markdown: '觀察記錄' }] },
    },
    blocksSummary: [
      { id: 'b1', title: '潮間帶觀察', type: 'presentation', phase: 'in_class', order: 0 },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlight: null,
    timer: null,
    observerCount: 0,
    pairingCode: '654321',
    joinCode: 'ABC234',
    bridgeActive: true,
    leadClassGroupId: 'c1',
    activeSpeakerClassGroupId: null,
    classGroups: [
      {
        classGroupId: 'c1',
        memberOrgId: 'org-1',
        classLabel: '高一甲',
        scope: 'same_school',
        isCurrentLead: true,
        isOriginHost: true,
        micActive: false,
        speakRequested: false,
        localPracticePaused: false,
        studentsLocked: false,
        connectedCount: 1,
      },
      {
        classGroupId: 'c2',
        memberOrgId: 'org-2',
        classLabel: '花蓮鳳林一年忠班',
        scope: 'cross_school',
        isCurrentLead: false,
        isOriginHost: false,
        micActive: false,
        speakRequested: false,
        localPracticePaused: false,
        studentsLocked: false,
        connectedCount: 2,
      },
    ],
    participants: [
      {
        participantId: 'self',
        displayName: viewerRole === 'lead' ? '林老師' : '陳老師',
        anonAlias: 'T-01',
        role: viewerRole,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        classGroupId: viewerRole === 'lead' ? 'c1' : 'c2',
        isSelf: true,
      },
    ],
    whispers: [],
    forwardedHands: [],
    groupProgressGrid: [],
  };
}

function renderView(state: ProjectedRoomState) {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <LeadConsoleView state={state} onSendCommand={vi.fn()} />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('M8.5-C controller 接線', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('主講三欄與協同助教台都實際消費同一個 useClassroomController', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const mockedHook = vi.mocked(useClassroomController);
    mockedHook.mockClear();

    const { unmount } = renderView(bridgeState('lead'));
    expect(screen.getByText('教案流程時間軸')).toBeInTheDocument();
    expect(mockedHook).toHaveBeenCalledWith(
      expect.objectContaining({
        state: expect.objectContaining({ viewerRole: 'lead' }),
        send: expect.any(Function),
      }),
    );
    const leadCallCount = mockedHook.mock.calls.length;
    expect(leadCallCount).toBeGreaterThan(0);
    unmount();

    mockedHook.mockClear();
    renderView(bridgeState('co_teacher'));
    expect(
      screen.getByText('本班舉手初篩（僅本班教師可見真實姓名）'),
    ).toBeInTheDocument();
    expect(mockedHook).toHaveBeenCalledWith(
      expect.objectContaining({
        state: expect.objectContaining({ viewerRole: 'co_teacher' }),
        send: expect.any(Function),
      }),
    );
  });

  it('N=1 與 N>=2 由同一統一三欄元件與 controller 驅動，N=1 不含班級與發言', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const mockedHook = vi.mocked(useClassroomController);

    const n1 = bridgeState('lead');
    n1.bridgeActive = false;
    n1.classGroups = [];
    n1.leadClassGroupId = null;
    mockedHook.mockClear();
    const { unmount } = renderView(n1);
    expect(screen.getByLabelText('教案流程時間軸')).toBeInTheDocument();
    expect(screen.getByText('教學時間軸')).toBeInTheDocument();
    expect(screen.getByText('授課主舞台')).toBeInTheDocument();
    expect(screen.getByLabelText('即時互動與協作欄')).toBeInTheDocument();
    expect(screen.getByText('本班即時動態')).toBeInTheDocument();
    expect(screen.getByText('跨班共學提示')).toBeInTheDocument();
    expect(screen.getByText('本班小組九宮格')).toBeInTheDocument();
    expect(screen.queryByText('班級與發言')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^外景/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^錄影/ })).toBeInTheDocument();
    expect(screen.getByText('作答與作品')).toBeInTheDocument();
    expect(mockedHook).toHaveBeenCalledWith(
      expect.objectContaining({
        state: expect.objectContaining({ bridgeActive: false }),
        send: expect.any(Function),
      }),
    );
    unmount();

    mockedHook.mockClear();
    renderView(bridgeState('lead'));
    expect(screen.getByLabelText('教案流程時間軸')).toBeInTheDocument();
    expect(screen.getByText('授課主舞台')).toBeInTheDocument();
    expect(screen.getByText('班級與發言')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^外景/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^錄影/ })).toBeInTheDocument();
    expect(screen.getByText('作答與作品')).toBeInTheDocument();
    expect(mockedHook).toHaveBeenCalledWith(
      expect.objectContaining({
        state: expect.objectContaining({ bridgeActive: true }),
        send: expect.any(Function),
      }),
    );
  });
});
