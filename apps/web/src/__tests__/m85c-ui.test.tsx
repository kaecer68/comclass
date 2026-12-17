import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import { StudentSessionView } from '../pages/StudentSessionPage.js';
import { AiTutorPanel } from '../components/AiTutorPanel.js';
import { setToken } from '../lib/api-client.js';

function json(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response);
}

function makeBridgeState(overrides: Partial<ProjectedRoomState> = {}): ProjectedRoomState {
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
        speakRequested: true,
        localPracticePaused: false,
        studentsLocked: false,
        connectedCount: 2,
      },
    ],
    participants: [
      {
        participantId: 'stu1',
        displayName: '王小明',
        anonAlias: 'S-01',
        role: 'student',
        connected: true,
        handRaised: true,
        speakingAllowed: false,
        speakingRequested: false,
        classGroupId: 'c1',
      },
    ],
    whispers: [],
    forwardedHands: [],
    groupProgressGrid: [
      {
        groupId: 'g1',
        classGroupId: 'c2',
        displayLabel: '匿名小組 #02',
        progressPct: 65,
        stuck: false,
        summary: '整理溪流溶氧圖',
        updatedAtMs: 1,
      },
    ],
    ...overrides,
  };
}

function renderWithToast(node: React.ReactNode) {
  return render(
    <MemoryRouter>
      <ToastProvider>{node}</ToastProvider>
    </MemoryRouter>,
  );
}

describe('M8.5-C 統一課堂前端', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
  });

  it('主講三欄：移交主講、匿名投射與全部班級鎖定文案同步', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const onSendCommand = vi.fn();
    renderWithToast(
      <LeadConsoleView state={makeBridgeState()} onSendCommand={onSendCommand} />,
    );

    expect(screen.getByText('教案流程時間軸')).toBeInTheDocument();
    expect(screen.getByText('班級與發言')).toBeInTheDocument();
    expect(screen.getByText('教師耳語（0）')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移交主講' }));
    expect(onSendCommand).toHaveBeenCalledWith('bridge.handoff_lead', {
      classGroupId: 'c2',
    });

    fireEvent.click(screen.getByRole('button', { name: '匿名投射大屏' }));
    expect(onSendCommand).toHaveBeenCalledWith(
      'bridge.project_group_work',
      expect.objectContaining({ groupId: 'g1', displayLabel: '匿名小組 #02' }),
    );

    fireEvent.click(screen.getByRole('button', { name: '鎖定全部 2 班學生畫面' }));
    expect(onSendCommand).toHaveBeenCalledWith('bridge.set_class_lock', {
      lockedAll: true,
      locked: true,
    });
  });

  it('主講移交後：顯示收回主講權與收回主講', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const onSendCommand = vi.fn();
    const state = makeBridgeState({
      leadClassGroupId: 'c2',
      classGroups: makeBridgeState().classGroups?.map((group) => ({
        ...group,
        isCurrentLead: group.classGroupId === 'c2',
      })),
    });
    renderWithToast(<LeadConsoleView state={state} onSendCommand={onSendCommand} />);
    const reclaimButton = screen.getAllByRole('button', { name: '收回主講' })[0];
    expect(reclaimButton).toBeTruthy();
    fireEvent.click(reclaimButton!);
    expect(onSendCommand).toHaveBeenCalledWith('bridge.reclaim_lead', {});
    expect(screen.getByRole('button', { name: '收回主講權' })).toBeInTheDocument();
  });

  it('協同教師：兩段式申請發言與二次確認緊急插話', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const onSendCommand = vi.fn();
    const state = makeBridgeState({
      viewerRole: 'co_teacher',
      leadClassGroupId: 'c1',
      classGroups: makeBridgeState().classGroups?.map((group) => ({
        ...group,
        isCurrentLead: group.classGroupId === 'c1',
        isOriginHost: group.classGroupId === 'c1',
        speakRequested: false,
      })),
      participants: [
        {
          participantId: 'stu2',
          displayName: '林雅婷',
          anonAlias: '#H14',
          role: 'student',
          connected: true,
          handRaised: true,
          speakingAllowed: false,
          speakingRequested: false,
          classGroupId: 'c2',
        },
        {
          participantId: 'self',
          displayName: '陳志明老師',
          anonAlias: 'T-02',
          role: 'co_teacher',
          connected: true,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          classGroupId: 'c2',
          isSelf: true,
        },
      ],
    });
    renderWithToast(<LeadConsoleView state={state} onSendCommand={onSendCommand} />);
    expect(screen.getByText('本班舉手初篩（僅本班教師可見真實姓名）')).toBeInTheDocument();
    expect(screen.getAllByText(/林雅婷/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '申請本班發言' }));
    expect(onSendCommand).toHaveBeenCalledWith('bridge.request_speak', {
      classGroupId: 'c2',
    });

    fireEvent.click(screen.getByRole('button', { name: '緊急插話' }));
    const dialog = screen.getByRole('dialog', { name: '確認要緊急插話嗎？' });
    fireEvent.click(within(dialog).getByRole('button', { name: '確認緊急插話' }));
    expect(onSendCommand).toHaveBeenCalledWith('bridge.emergency_interrupt', {
      classGroupId: 'c2',
      confirmed: true,
    });
  });

  it('學生平板：白板內嵌不開彈窗，題目條可收折', () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(null)));
    const state = makeBridgeState({
      viewerRole: 'student',
      bridgeActive: false,
      classGroups: undefined,
      activeBlockId: 'wb1',
      activeBlock: {
        id: 'wb1',
        type: 'whiteboard',
        phase: 'in_class',
        order: 0,
        title: '溪流溶氧圖',
        curriculumCodes: [],
        payload: { mode: 'class' },
      } as unknown as ProjectedRoomState['activeBlock'],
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
          isSelf: true,
        },
      ],
    });
    renderWithToast(
      <StudentSessionView state={state} onSendCommand={vi.fn()} />,
    );
    expect(screen.queryByRole('dialog', { name: '共用電子白板' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '收折題目' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收折題目' }));
    expect(screen.getByRole('button', { name: '展開題目' })).toBeInTheDocument();
  });

  it('蘇格拉底 AI 助教：鷹架快捷題填入自由提問框', async () => {
    setToken('student-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ enabled: true, maxHintLevel: 3 })),
    );
    renderWithToast(<AiTutorPanel sessionId="s1" active />);
    await screen.findByRole('button', { name: '為什麼水溫低溶氧高？' });
    fireEvent.click(screen.getByRole('button', { name: '為什麼水溫低溶氧高？' }));
    const input = screen.getByPlaceholderText('輸入你想問的問題…') as HTMLTextAreaElement;
    expect(input.value).toBe('為什麼水溫低溶氧高？');
  });
});
