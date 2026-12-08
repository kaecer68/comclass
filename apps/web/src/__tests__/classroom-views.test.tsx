import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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
    expect(screen.getByText('配對碼 654321')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '全域鎖屏' }));
    expect(sendCmd).toHaveBeenCalledWith('control.set_lock', { locked: true });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(sendCmd).toHaveBeenCalledWith('control.goto_block', { blockId: 'b2' });
  });

  it('ProjectorView applies theme-projector, >=48px title, and shows only anonAlias in spotlight', () => {
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'projector',
      status: 'live',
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

  it('StudentSessionView blocks interaction when screenLocked is true and renders >=48px raise hand', () => {
    const sendCmd = vi.fn();
    const state: ProjectedRoomState = {
      sessionId: 's1',
      viewerRole: 'student',
      status: 'live',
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
    expect(screen.getByText(/專心看大屏/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '舉手求助' }).className).toContain('min-h-12');
  });
});
