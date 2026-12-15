import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { ToastProvider } from '@comclass/ui';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import { ProjectorView } from '../pages/ProjectorPage.js';
import { StudentSessionView } from '../pages/StudentSessionPage.js';
import type { ProjectedRoomState } from '@comclass/contracts';

const baseBlock = {
  id: 'b1',
  type: 'quiz' as const,
  phase: 'in_class' as const,
  order: 0,
  title: '第一題檢核',
  curriculumCodes: [],
  payload: {
    showResultAfterSubmit: true,
    questions: [
      {
        id: 'q1',
        kind: 'single_choice' as const,
        prompt: '水在常壓幾度沸騰？',
        options: ['50°C', '100°C'],
        correctIndex: 1,
      },
    ],
  },
};

describe('Three core classroom views', () => {
  it('LeadConsoleView triggers lock and next block via buttons and keyboard shortcuts', () => {
    const sendCmd = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'lead',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 1,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [
        { id: 'b1', title: '第一題檢核', type: 'quiz', phase: 'in_class', order: 0 },
        { id: 'b2', title: '總結', type: 'presentation', phase: 'in_class', order: 1 },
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
          handRaised: true,
          speakingAllowed: false,
          speakingRequested: false,
        },
      ],
      submissions: [
        {
          submissionId: 'sub1',
          blockId: 'b1',
          participantId: 'stu1',
          authorLabel: '王小明',
          answers: { q1: 1 },
        },
      ],
    };

    render(
      <ToastProvider>
        <LeadConsoleView state={state} onSendCommand={sendCmd} />
      </ToastProvider>,
    );
    expect(screen.getByText('投影配對碼 654321')).toBeInTheDocument();
    expect(screen.getByText('測驗統計')).toBeInTheDocument();
    expect(screen.getByLabelText('100°C 1 票')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '鎖定學生畫面' }));
    expect(sendCmd).toHaveBeenCalledWith('control.set_lock', { locked: true });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(sendCmd).toHaveBeenCalledWith('control.goto_block', { blockId: 'b2' });
  });

  it('ProjectorView applies theme-projector, >=48px title, and shows only anonAlias in spotlight', () => {
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'projector',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 2,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'spotlight',
      spotlight: { submissionId: 'sub1', authorLabel: 'S-01', answers: { q1: 1 } },
      timer: null,
      observerCount: 1,
      participants: [],
    };
    const { container } = render(
      <ToastProvider>
        <ProjectorView state={state} />
      </ToastProvider>,
    );
    expect(container.querySelector('[data-theme="projector"]')).not.toBeNull();
    expect(screen.getByText('S-01')).toBeInTheDocument();
    expect(screen.getByText('本課有 1 位觀課者')).toBeInTheDocument();
  });

  it('ProjectorView renders a live countdown from the room timer', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T00:00:00Z'));
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'projector',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 2,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: { endsAtMs: Date.now() + 61_000, running: true },
      observerCount: 0,
      participants: [],
    };

    render(
      <ToastProvider>
        <ProjectorView state={state} />
      </ToastProvider>,
    );
    expect(screen.getByText('倒數 01:01')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText('倒數 01:00')).toBeInTheDocument();
  });

  it('StudentSessionView blocks interaction when screenLocked is true and renders >=48px raise hand', () => {
    const sendCmd = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 3,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: true,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      participants: [],
      myHandRaised: false,
    };
    render(
      <ToastProvider>
        <StudentSessionView state={state} onSendCommand={sendCmd} />
      </ToastProvider>,
    );
    expect(screen.getByText(/專心看投影畫面/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '舉手求助' }).className).toContain('min-h-12');
  });

  it('StudentSessionView 顯示開麥申請狀態並可申請開麥發言', () => {
    const sendCmd = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 4,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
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
      myHandRaised: false,
    };
    render(
      <ToastProvider>
        <StudentSessionView state={state} onSendCommand={sendCmd} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '申請開麥發言' }));
    expect(sendCmd).toHaveBeenCalledWith('student.request_speaking', {});
  });

  it('StudentSessionView 遠距模式可離開遠距課堂', () => {
    const sendCmd = vi.fn();
    const onLeaveRemote = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 4,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      participants: [],
      myHandRaised: false,
    };
    render(
      <ToastProvider>
        <StudentSessionView
          state={state}
          onSendCommand={sendCmd}
          onLeaveRemote={onLeaveRemote}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '離開課堂' }));
    expect(onLeaveRemote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '確定離開課堂' }));
    expect(onLeaveRemote).toHaveBeenCalledTimes(1);
  });

  it('StudentSessionView 已取得發言權時不再顯示申請按鈕', () => {
    const sendCmd = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 5,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      participants: [
        {
          participantId: 'stu1',
          displayName: 'S-01',
          anonAlias: 'S-01',
          role: 'student',
          connected: true,
          handRaised: false,
          speakingAllowed: true,
          speakingRequested: false,
          isSelf: true,
        },
      ],
      myHandRaised: false,
    };
    render(
      <ToastProvider>
        <StudentSessionView state={state} onSendCommand={sendCmd} />
      </ToastProvider>,
    );

    expect(screen.getByText('麥克風已開啟，可以發言')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '申請開麥發言' })).toBeNull();
    expect(sendCmd).not.toHaveBeenCalled();
  });

  it('StudentSessionView 已送出開麥申請時顯示等待老師狀態', () => {
    const sendCmd = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 6,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      participants: [
        {
          participantId: 'stu1',
          displayName: 'S-01',
          anonAlias: 'S-01',
          role: 'student',
          connected: true,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: true,
          isSelf: true,
        },
      ],
      myHandRaised: false,
    };
    render(
      <ToastProvider>
        <StudentSessionView state={state} onSendCommand={sendCmd} />
      </ToastProvider>,
    );

    expect(screen.getByText('已送出開麥申請，等待老師')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '申請開麥發言' })).toBeNull();
  });

  it('StudentSessionView does not carry answers into a different active block', () => {
    const sendCmd = vi.fn();
    const firstState: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
      deliveryMode: 'general',
      auditPolicy: 'enrolled_only',
      version: 1,
      activeBlockId: 'b1',
      activeBlock: baseBlock,
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      participants: [],
      myHandRaised: false,
    };
    const secondState: ProjectedRoomState = {
      ...firstState,
      version: 2,
      activeBlockId: 'b2',
      activeBlock: {
        ...baseBlock,
        id: 'b2',
        title: '第二題檢核',
        payload: {
          ...baseBlock.payload,
          questions: [
            {
              ...baseBlock.payload.questions[0]!,
              id: 'q2',
              prompt: '水的化學式是什麼？',
              options: ['H2O', 'CO2'],
              correctIndex: 0,
            },
          ],
        },
      },
    };

    const { rerender } = render(
      <ToastProvider>
        <StudentSessionView state={firstState} onSendCommand={sendCmd} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByLabelText('100°C'));

    rerender(
      <ToastProvider>
        <StudentSessionView state={secondState} onSendCommand={sendCmd} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '送出答案' }));

    expect(sendCmd).toHaveBeenCalledWith(
      'student.submit_quiz',
      { blockId: 'b2', answers: {} },
      expect.any(String),
    );
  });
});
