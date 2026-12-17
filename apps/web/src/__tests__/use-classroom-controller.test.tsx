import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ProjectedRoomState } from '@comclass/contracts';

const mocks = vi.hoisted(() => ({
  state: null as unknown,
  send: vi.fn(() => 'req-1'),
  useClassroomMedia: vi.fn(),
  getBridgeState: vi.fn(async () => ({})),
  createBridgeInvite: vi.fn(async () => ({ invite: { inviteId: 'i1' } })),
  joinBridge: vi.fn(async () => ({ sessionId: 's1' })),
  leaveBridge: vi.fn(async () => ({ sessionId: 's1', classGroupId: 'g2', leftAt: '', bridgeActive: false })),
}));

vi.mock('../lib/use-session-ws.js', () => ({
  useSessionWs: () => ({
    state: mocks.state,
    connection: 'connected',
    connected: true,
    client: null,
    clientRef: { current: null },
    send: mocks.send,
    close: vi.fn(),
  }),
}));

vi.mock('../lib/media-transport/use-classroom-media.js', () => ({
  useClassroomMedia: (input: unknown) => mocks.useClassroomMedia(input),
}));

vi.mock('../lib/api-client.js', () => ({
  apiClient: {
    getBridgeState: mocks.getBridgeState,
    createBridgeInvite: mocks.createBridgeInvite,
    joinBridge: mocks.joinBridge,
    leaveBridge: mocks.leaveBridge,
  },
  getToken: () => 'token-1',
}));

import { useClassroomController } from '../lib/classroom/use-classroom-controller.js';

function stateFixture(viewerRole: 'student' | 'lead' = 'student'): ProjectedRoomState {
  return {
    sessionId: 's1',
    viewerRole,
    status: 'live',
    deliveryMode: 'general',
    auditPolicy: 'enrolled_only',
    version: 3,
    activeBlockId: 'b1',
    activeBlock: null,
    blocksSummary: [
      { id: 'b1', title: '白板', type: 'whiteboard', phase: 'in_class', order: 0 },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlight: null,
    timer: null,
    observerCount: 0,
    participants: [
      {
        participantId: viewerRole === 'student' ? 'stu1' : 'lead1',
        displayName: viewerRole === 'student' ? 'S-01' : '林老師',
        anonAlias: viewerRole === 'student' ? 'S-01' : 'T-01',
        role: viewerRole === 'student' ? 'student' : 'lead',
        classGroupId: 'g1',
        memberOrgId: 'org-a',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        isSelf: true,
      },
      {
        participantId: 'stu2',
        displayName: '匿名學生 #H08',
        anonAlias: '#H08',
        role: 'student',
        classGroupId: 'g2',
        memberOrgId: 'org-b',
        inPhysicalRoom: true,
        connected: true,
        handRaised: true,
        speakingAllowed: false,
        speakingRequested: false,
        isSelf: false,
      },
    ],
    bridgeActive: true,
    classGroups: [
      {
        classGroupId: 'g1',
        memberOrgId: 'org-a',
        classLabel: '本校甲班',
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
        classGroupId: 'g2',
        memberOrgId: 'org-b',
        classLabel: '花蓮鳳林 一年忠班',
        scope: 'cross_school',
        isCurrentLead: false,
        isOriginHost: false,
        micActive: false,
        speakRequested: true,
        localPracticePaused: false,
        studentsLocked: false,
        connectedCount: 1,
      },
    ],
    leadClassGroupId: 'g1',
    activeSpeakerClassGroupId: null,
    projectedGroupWork: null,
    groupProgressGrid: [],
    whispers: [],
  } as ProjectedRoomState;
}

function mediaResult() {
  return {
    status: { stage: 'idle', receiveVideo: true },
    participants: [],
    devices: { cameras: [], microphones: [], speakers: [] },
    activeDevices: {},
    actions: {
      openLobby: vi.fn(),
      join: vi.fn(),
      cancelLobby: vi.fn(),
      leave: vi.fn(),
      toggleMic: vi.fn(),
      toggleCamera: vi.fn(),
      toggleScreenShare: vi.fn(),
      changeDevice: vi.fn(),
      restoreFullVideo: vi.fn(),
      reconnect: vi.fn(),
    },
  };
}

beforeEach(() => {
  mocks.send.mockClear();
  mocks.useClassroomMedia.mockReset();
  mocks.useClassroomMedia.mockImplementation(() => mediaResult());
});

describe('useClassroomController', () => {
  it('教室內學生自動以 receiveVideo=false 呼叫媒體層', () => {
    mocks.state = stateFixture('student');
    const { result } = renderHook(() =>
      useClassroomController({ sessionId: 's1', token: 'ws-1', inPhysicalRoom: true }),
    );
    expect(mocks.useClassroomMedia).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 's1', receiveVideo: false }),
    );
    expect(result.current.media.receiveVideo).toBe(false);
    expect(result.current.session.isLinked).toBe(true);
    expect(result.current.session.linkedClassCount).toBe(2);
    expect(result.current.handRaises.map((p) => p.anonAlias)).toEqual(['#H08']);
  });

  it('教師不因 inPhysicalRoom 關閉視訊，且可操作班級聯網指令', async () => {
    mocks.state = stateFixture('lead');
    const { result } = renderHook(() =>
      useClassroomController({ sessionId: 's1', token: 'ws-1', inPhysicalRoom: true }),
    );
    expect(mocks.useClassroomMedia).toHaveBeenCalledWith(
      expect.objectContaining({ receiveVideo: true }),
    );
    act(() => {
      result.current.actions.handoffLead('g2');
      result.current.actions.grantSpeak('g2', true);
      result.current.actions.emergencyInterrupt('g2', '緊急');
      result.current.actions.sendWhisper('請協助第 4 組', true);
      result.current.actions.projectGroup({ groupId: 'grp1', classGroupId: 'g2' });
    });
    expect(mocks.send).toHaveBeenCalledWith('bridge.handoff_lead', { classGroupId: 'g2' });
    expect(mocks.send).toHaveBeenCalledWith(
      'bridge.grant_speak',
      expect.objectContaining({ classGroupId: 'g2', allowed: true }),
    );
    expect(mocks.send).toHaveBeenCalledWith(
      'bridge.emergency_interrupt',
      expect.objectContaining({ classGroupId: 'g2', confirmed: true }),
    );
    expect(mocks.send).toHaveBeenCalledWith(
      'bridge.send_whisper',
      expect.objectContaining({ message: '請協助第 4 組', isQuickAlert: true }),
    );
    await act(async () => {
      await result.current.actions.leaveBridge();
    });
    expect(mocks.leaveBridge).toHaveBeenCalledWith('s1', 'g1', 'token-1');
  });
});
