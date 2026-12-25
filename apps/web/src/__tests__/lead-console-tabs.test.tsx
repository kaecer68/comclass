import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider } from '@comclass/ui';
import { LeadConsoleView } from '../pages/LeadConsolePage.js';
import type { ProjectedRoomState } from '@comclass/contracts';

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
    blocksSummary: [
      { id: 'b1', title: '第一題檢核', type: 'quiz', phase: 'in_class', order: 0 },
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

function panelOf(id: string) {
  const panel = document.getElementById(`session-tabpanel-${id}`);
  if (!panel) throw new Error(`找不到分區面板：${id}`);
  return panel;
}

function visiblePanelIds() {
  return Array.from(document.querySelectorAll('[role="tabpanel"]'))
    .filter((panel) => !panel.hasAttribute('hidden'))
    .map((panel) => panel.id);
}

describe('授課畫面分區 tabs', () => {
  it('預設停在授課分區，不會自動跳到課堂視訊', () => {
    renderConsole();

    expect(screen.getByRole('tab', { name: /^授課/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /^課堂視訊/ })).toHaveAttribute('aria-selected', 'false');
    expect(panelOf('teaching')).not.toHaveAttribute('hidden');
    expect(panelOf('media')).toHaveAttribute('hidden');
    expect(visiblePanelIds()).toEqual(['session-tabpanel-teaching']);
    // 授課控制仍直接看得到，不必先切換分區
    expect(screen.getByRole('button', { name: '鎖定學生畫面' })).toBeInTheDocument();
    expect(screen.getByText('教學時間軸')).toBeInTheDocument();
  });

  it('五個分區都能切換，切換後只有該分區可見', () => {
    renderConsole();

    const cases = [
      { tab: /^學生/, panel: 'students', text: '進班學生' },
      { tab: /^課堂視訊/, panel: 'media', text: '課堂視訊控制' },
      { tab: /^錄影/, panel: 'recording', text: '課堂錄影' },
      { tab: /^外景/, panel: 'field', text: '外景指揮' },
      { tab: /^授課/, panel: 'teaching', text: '教學時間軸' },
    ];

    for (const item of cases) {
      fireEvent.click(screen.getByRole('tab', { name: item.tab }));
      expect(screen.getByRole('tab', { name: item.tab })).toHaveAttribute('aria-selected', 'true');
      expect(panelOf(item.panel)).not.toHaveAttribute('hidden');
      expect(visiblePanelIds()).toEqual([`session-tabpanel-${item.panel}`]);
      expect(screen.getByText(item.text)).toBeInTheDocument();
    }
  });

  it('視訊區放在分區之外，切換分區不會卸載視訊連線', async () => {
    renderConsole();

    // 視訊區不在任何分區面板裡面（避免教材被視訊蓋死，也不會因切分區而重連）
    const joinButton = await screen.findByRole('button', { name: '加入視訊', hidden: true });
    for (const panel of Array.from(document.querySelectorAll('[role="tabpanel"]'))) {
      expect(panel.contains(joinButton)).toBe(false);
    }

    fireEvent.click(screen.getByRole('tab', { name: /^課堂視訊/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^授課/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^學生/ }));

    // 同一個 DOM 節點，代表元件沒有被卸載重建
    expect(screen.getByRole('button', { name: '加入視訊', hidden: true })).toBe(joinButton);
  });

  it('未加入視訊時不顯示底部視訊精簡列，切到課堂視訊分頁才出現', async () => {
    renderConsole();

    const section = screen.getByLabelText('課堂視訊精簡列');
    // 預設停在授課分區：底部視訊區塊不顯示，避免壓住右下角「遠距 N 人」氣泡
    expect(section).not.toBeVisible();
    expect(section).toHaveAttribute('hidden');

    // 掛載點仍在 DOM 內（只是隱藏），元件不會被卸載重建
    await screen.findByRole('button', { name: '加入視訊', hidden: true });

    fireEvent.click(screen.getByRole('tab', { name: /^課堂視訊/ }));
    expect(section).toBeVisible();
    expect(section).not.toHaveAttribute('hidden');
  });

  it('切換分區不會重置分區內的表單', () => {
    renderConsole();

    const placeholder = '指派外景任務（例如：拍下水生植物與棲地）';
    fireEvent.change(screen.getByPlaceholderText(placeholder), {
      target: { value: '拍下水生植物與棲地' },
    });

    fireEvent.click(screen.getByRole('tab', { name: /^課堂視訊/ }));
    fireEvent.click(screen.getByRole('tab', { name: /^外景/ }));

    expect(screen.getByPlaceholderText(placeholder)).toHaveValue('拍下水生植物與棲地');
  });

  it('分頁列在手機寬度下於容器內橫向捲動，不撐破頁面', () => {
    renderConsole();

    const tablist = screen.getByRole('tablist');
    const scroller = tablist.parentElement;
    expect(scroller).not.toBeNull();
    expect(scroller?.className).toContain('overflow-x-auto');
    expect(tablist.className).toContain('w-max');
    expect(tablist.className).toContain('min-w-full');

    for (const tab of screen.getAllByRole('tab')) {
      // 互動熱區 >= 48px，且分頁不會被壓縮成細長條
      expect(tab.className).toContain('min-h-12');
      expect(tab.className).toContain('min-w-12');
      expect(tab.className).toContain('shrink-0');
    }

    // 分區面板允許縮小，避免撐破 390px 的可視寬度
    expect(panelOf('teaching').className).toContain('min-w-0');
  });

  it('分頁列支援方向鍵切換分區，且不會同時切換教學活動', () => {
    const { sendCmd } = renderConsole();

    const teachingTab = screen.getByRole('tab', { name: /^授課/ });
    teachingTab.focus();
    fireEvent.keyDown(teachingTab, { key: 'ArrowRight' });

    expect(screen.getByRole('tab', { name: /^學生/ })).toHaveAttribute('aria-selected', 'true');
    expect(sendCmd).not.toHaveBeenCalled();
  });
});
