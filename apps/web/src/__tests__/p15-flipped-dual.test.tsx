import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ToastProvider } from '@comclass/ui';
import type { ProjectedRoomState } from '@comclass/contracts';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import { StudentSessionView } from '../pages/StudentSessionPage.js';
import { ProjectorView } from '../components/ProjectorView.js';
import { LeadClassroomDialogs } from '../components/classroom/LeadClassroomDialogs.js';

vi.mock('../components/LazyMediaRoomPanel.js', () => ({
  LazyMediaRoomPanel: () => <div data-testid="media-room-mock">課堂視訊</div>,
}));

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
      title: '潮間帶觀察',
      curriculumCodes: [],
      payload: { slides: [{ title: '潮間帶', markdown: '退潮時觀察生物' }] },
    },
    blocksSummary: [
      { id: 'b1', title: '潮間帶觀察', type: 'presentation', phase: 'in_class', order: 0 },
      { id: 'b2', title: '結論分享', type: 'presentation', phase: 'in_class', order: 1 },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'flipped_dual',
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
      {
        participantId: 'stu2',
        displayName: '李小花',
        anonAlias: 'S-02',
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

beforeEach(() => {
  sessionStorage.clear();
});

describe('P1-5 跨地域翻轉雙視窗與學生投影權交接（Web）', () => {
  it('ProjectorView flipped_dual 顯示並排雙視窗、零按鈕、匿名上台標籤與核准外景畫面', () => {
    const state = makeState({
      viewerRole: 'projector',
      projectorView: 'flipped_dual',
      flippedPresenter: { displayLabel: 'S-01', grantedAtMs: 1000 },
      fieldGuest: {
        approved: { guestLabel: '科博館解說員', status: 'approved_on_stage' },
      },
    });
    render(
      <ToastProvider>
        <ProjectorView state={state} />
      </ToastProvider>,
    );
    const dual = screen.getByTestId('projector-flipped-dual');
    expect(dual.className).toContain('min-[1024px]:grid-cols-2');
    expect(within(dual).getByTestId('projector-field-live')).toBeInTheDocument();
    expect(within(dual).getByText('上台發表：S-01')).toBeInTheDocument();
    expect(within(dual).getAllByText('潮間帶').length).toBeGreaterThanOrEqual(1);
    expect(within(dual).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('王小明')).toBeNull();
  });

  it('LeadClassroomDialogs 顯示交接投影權與收回主控權並送出正確指令', () => {
    const onSendCommand = vi.fn();
    const state = makeState();
    const { rerender } = render(
      <ToastProvider>
        <LeadClassroomDialogs
          state={state}
          auditCode={null}
          classLinkOpen={false}
          onClassLinkOpenChange={vi.fn()}
          whiteboardOpen={false}
          onWhiteboardOpenChange={vi.fn()}
          whiteboards={null}
          isOnline={false}
          flipOpen
          onFlipOpenChange={vi.fn()}
          students={state.participants}
          readOnly={false}
          onSendCommand={onSendCommand}
        />
      </ToastProvider>,
    );
    const handoffButtons = screen.getAllByRole('button', { name: '交接投影權（雙視窗）' });
    expect(handoffButtons).toHaveLength(2);
    expect(handoffButtons[0]!.className).toContain('min-h-12');
    fireEvent.click(handoffButtons[0]!);
    expect(onSendCommand).toHaveBeenLastCalledWith('control.set_flipped_presenter', {
      participantId: 'stu1',
      enableDualView: true,
    });

    rerender(
      <ToastProvider>
        <LeadClassroomDialogs
          state={makeState({
            flippedPresenter: { participantId: 'stu1', displayLabel: '王小明', grantedAtMs: 1000 },
          })}
          auditCode={null}
          classLinkOpen={false}
          onClassLinkOpenChange={vi.fn()}
          whiteboardOpen={false}
          onWhiteboardOpenChange={vi.fn()}
          whiteboards={null}
          isOnline={false}
          flipOpen
          onFlipOpenChange={vi.fn()}
          students={state.participants}
          readOnly={false}
          onSendCommand={onSendCommand}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '收回主控權' }));
    expect(onSendCommand).toHaveBeenLastCalledWith('control.set_flipped_presenter', {
      participantId: null,
    });
  });

  it('LeadBridgeLayout 顯示翻轉交接按鈕與巡堂導師模式提示條及控制按鈕', () => {
    const onSendCommand = vi.fn();
    render(
      <ToastProvider>
        <LeadConsoleView
          state={makeState({
            flippedPresenter: { displayLabel: 'S-01', grantedAtMs: 1000 },
          })}
          onSendCommand={onSendCommand}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole('button', { name: '翻轉交接' })).toBeInTheDocument();
    const banner = screen.getByTestId('mentor-view-banner');
    expect(banner.textContent).toContain(
      '巡堂導師模式：目前由 S-01 上台投影主講，老師可巡堂引導並隨時收回主控權',
    );
    expect(screen.getByText('投影畫面正在顯示：跨地域翻轉雙視窗')).toBeInTheDocument();
    const switchButton = screen.getByRole('button', { name: '切換雙視窗／單一畫面' });
    const reclaimButton = screen.getByRole('button', { name: '立即收回主控權' });
    expect(switchButton.className).toContain('min-h-12');
    expect(reclaimButton.className).toContain('min-h-12');
    fireEvent.click(switchButton);
    expect(onSendCommand).toHaveBeenCalledWith('control.set_view', { view: 'block' });
    fireEvent.click(reclaimButton);
    expect(onSendCommand).toHaveBeenCalledWith('control.set_flipped_presenter', {
      participantId: null,
    });
    fireEvent.click(screen.getByRole('button', { name: '翻轉交接' }));
    expect(screen.getByRole('dialog', { name: '翻轉組長與小老師展示' })).toBeInTheDocument();
  });

  it('StudentSessionView 於 isSelf 且 live 時顯示上台投影主控權列，收回後隱藏', () => {
    const onSendCommand = vi.fn();
    const base = makeState({
      viewerRole: 'student',
      participants: [
        {
          participantId: 'stu1',
          displayName: 'S-01',
          anonAlias: 'S-01',
          role: 'student',
          connected: true,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          isSelf: true,
        },
      ],
      flippedPresenter: { displayLabel: 'S-01', grantedAtMs: 1000, isSelf: true },
    });
    const { rerender } = render(
      <ToastProvider>
        <StudentSessionView state={base} onSendCommand={onSendCommand} />
      </ToastProvider>,
    );
    expect(screen.getByText('你目前擁有上台投影主控權')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下一單元' }));
    expect(onSendCommand).toHaveBeenLastCalledWith('control.goto_block', { blockId: 'b2' });
    expect(screen.getByRole('button', { name: '上一單元' })).toBeDisabled();

    rerender(
      <ToastProvider>
        <StudentSessionView
          state={makeState({
            ...base,
            flippedPresenter: { displayLabel: 'S-01', grantedAtMs: 1000, isSelf: false },
          })}
          onSendCommand={onSendCommand}
        />
      </ToastProvider>,
    );
    expect(screen.queryByText('你目前擁有上台投影主控權')).toBeNull();
  });
});
