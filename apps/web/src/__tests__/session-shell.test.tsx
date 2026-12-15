import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from '@comclass/ui';
import { SessionShell } from '../components/session/SessionShell.js';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import type { ProjectedRoomState } from '@comclass/contracts';

function makeState(): ProjectedRoomState {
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
      type: 'quiz',
      phase: 'in_class',
      order: 0,
      title: '第一題檢核',
      curriculumCodes: [],
      payload: {
        showResultAfterSubmit: true,
        questions: [
          {
            id: 'q1',
            kind: 'single_choice',
            prompt: '水在常壓幾度沸騰？',
            options: ['50°C', '100°C'],
            correctIndex: 1,
          },
        ],
      },
    },
    blocksSummary: [],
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
        displayName: 'S-01',
        anonAlias: 'S-01',
        role: 'student',
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
      },
    ],
  };
}

describe('課堂外殼 SessionShell', () => {
  it('頁首顯示課程名稱、角色、連線狀態與學生人數', () => {
    render(
      <SessionShell
        courseName="課堂 ABC234"
        roleLabel="教師"
        connectionStatus="connected"
        studentCount={12}
      />,
    );

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '課堂 ABC234' })).toBeInTheDocument();
    expect(screen.getByText('教師')).toBeInTheDocument();
    expect(screen.getByText('已連線')).toBeInTheDocument();
    expect(screen.getByText('學生 12 人')).toBeInTheDocument();
  });

  it('連線中斷時頁首顯示離線狀態', () => {
    render(
      <SessionShell
        courseName="課堂 ABC234"
        roleLabel="學生"
        connectionStatus="offline"
      />,
    );
    expect(screen.getByText('連線中斷')).toBeInTheDocument();
  });

  it('返回工作台直接執行，離開課堂需要二次確認', () => {
    const onBack = vi.fn();
    const onLeave = vi.fn();
    render(
      <SessionShell
        courseName="課堂"
        roleLabel="學生"
        onBackToWorkspace={onBack}
        onLeaveSession={onLeave}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '返回工作台' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '離開課堂' }));
    expect(onLeave).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog', { name: '確認離開課堂' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '確定離開課堂' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('離開課堂可以取消，取消後不執行離開', () => {
    const onLeave = vi.fn();
    render(
      <SessionShell courseName="課堂" roleLabel="學生" onLeaveSession={onLeave} />,
    );

    fireEvent.click(screen.getByRole('button', { name: '離開課堂' }));
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onLeave).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('媒體、主內容、側欄與頁尾都有固定位置', () => {
    render(
      <SessionShell
        courseName="課堂"
        roleLabel="教師"
        media={<p>媒體區</p>}
        primary={<p>主內容</p>}
        aside={<p>側欄</p>}
        footer={<p>頁尾</p>}
      />,
    );

    expect(screen.getByText('媒體區')).toBeInTheDocument();
    expect(screen.getByText('主內容')).toBeInTheDocument();
    expect(screen.getByText('側欄')).toBeInTheDocument();
    expect(screen.getByText('頁尾')).toBeInTheDocument();
  });

  it('媒體區可以並排在右欄，手機時視訊精簡條在上、教材在下', () => {
    render(
      <SessionShell
        courseName="課堂"
        roleLabel="教師"
        mediaLayout="split"
        media={<p>媒體區</p>}
        primary={<p>主內容</p>}
      />,
    );

    const media = screen.getByText('媒體區');
    const body = screen.getByText('主內容');
    const grid = media.closest('div.grid');
    expect(grid?.className).toContain('lg:grid-cols-[minmax(0,1fr)_22rem]');

    // 手機：媒體在上（order-1）、教材在下（order-2）
    const mediaColumn = media.parentElement?.parentElement;
    const bodyColumn = body.parentElement;
    expect(mediaColumn?.className).toContain('order-1');
    expect(bodyColumn?.className).toContain('order-2');
    // 桌面：媒體在右欄、教材在左欄
    expect(mediaColumn?.className).toContain('lg:col-start-2');
    expect(bodyColumn?.className).toContain('lg:col-start-1');
  });

  it('教師中控台改用課堂外殼：返回與下課都在頁首，下課需要確認', () => {
    const onBack = vi.fn();
    const onEnd = vi.fn();
    render(
      <ToastProvider>
        <LeadConsoleView
          state={makeState()}
          onSendCommand={vi.fn()}
          onBackToWorkspace={onBack}
          onEndSession={onEnd}
        />
      </ToastProvider>,
    );

    expect(screen.getByRole('button', { name: '返回教師工作台' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下課' }));
    expect(onEnd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '確定下課' }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
