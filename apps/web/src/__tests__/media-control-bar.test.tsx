import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MediaControlBar } from '../components/media/MediaControlBar.js';
import type { MediaDeviceInventory } from '../components/media/media-devices.js';

const devices: MediaDeviceInventory = {
  cameras: [{ deviceId: 'cam-1', label: '教室攝影機', kind: 'camera' }],
  microphones: [{ deviceId: 'mic-1', label: '教室麥克風', kind: 'microphone' }],
  speakers: [{ deviceId: 'spk-1', label: '教室喇叭', kind: 'speaker' }],
};

function renderBar(overrides?: Partial<Parameters<typeof MediaControlBar>[0]>) {
  const props = {
    micEnabled: false,
    cameraEnabled: false,
    screenSharing: false,
    canPublish: true,
    speakingState: 'none' as const,
    onToggleMic: vi.fn(),
    onToggleCamera: vi.fn(),
    onToggleScreenShare: vi.fn(),
    onLeave: vi.fn(),
    layout: 'side-by-side' as const,
    onLayoutChange: vi.fn(),
    view: 'speaker' as const,
    onViewChange: vi.fn(),
    devices,
    activeDevices: {},
    onDeviceChange: vi.fn(),
    screenShareSupported: true,
    ...overrides,
  };
  render(<MediaControlBar {...props} />);
  return props;
}

describe('課堂視訊控制列', () => {
  it('麥克風與攝影機用紅／灰狀態呈現，熱區至少 48px', () => {
    renderBar();

    const mic = screen.getByRole('button', { name: '麥克風關閉' });
    expect(mic.className).toContain('min-h-12');
    // 關閉時是紅色（accent-warn），開啟時是灰色（surface-panel）
    expect(mic.className).toContain('bg-accent-warn');

    const camera = screen.getByRole('button', { name: '攝影機關閉' });
    expect(camera.className).toContain('bg-accent-warn');
  });

  it('開啟中的麥克風與攝影機顯示為灰色狀態', () => {
    renderBar({ micEnabled: true, cameraEnabled: true });

    expect(screen.getByRole('button', { name: '麥克風開啟' }).className).toContain(
      'bg-surface-panel',
    );
    expect(screen.getByRole('button', { name: '攝影機開啟' }).className).toContain(
      'bg-surface-panel',
    );
  });

  it('旁聽時麥克風與攝影機控制是鎖住的', () => {
    renderBar({ canPublish: false });

    expect(screen.getByRole('button', { name: '麥克風關閉' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '攝影機關閉' })).toBeDisabled();
  });

  it('瀏覽器不支援螢幕分享時按鈕會鎖住並說明原因', () => {
    renderBar({ screenShareSupported: false });

    expect(screen.getByRole('button', { name: '分享螢幕畫面' })).toBeDisabled();
    expect(screen.getByText('此瀏覽器不支援分享螢幕畫面')).toBeInTheDocument();
  });

  it('分享螢幕畫面可以開啟與停止', () => {
    const props = renderBar();

    fireEvent.click(screen.getByRole('button', { name: '分享螢幕畫面' }));
    expect(props.onToggleScreenShare).toHaveBeenCalledTimes(1);

    renderBar({ screenSharing: true });
    expect(screen.getAllByRole('button', { name: '停止分享螢幕畫面' }).length).toBeGreaterThan(0);
  });

  it('版面按鈕會依序切換並排、浮動小窗與全螢幕', () => {
    const props = renderBar();

    fireEvent.click(screen.getByRole('button', { name: '版面：浮動小窗' }));
    expect(props.onLayoutChange).toHaveBeenCalledWith('pip');
  });

  it('浮動小窗時按鈕會切到全螢幕', () => {
    const props = renderBar({ layout: 'pip' });

    fireEvent.click(screen.getByRole('button', { name: '版面：全螢幕視訊' }));
    expect(props.onLayoutChange).toHaveBeenCalledWith('fullscreen');
  });

  it('主講者與所有人畫面可以切換', () => {
    const props = renderBar();

    fireEvent.click(screen.getByRole('button', { name: '主講者畫面' }));
    expect(props.onViewChange).toHaveBeenCalledWith('grid');
  });

  it('裝置設定可以切換攝影機、麥克風與喇叭', () => {
    const props = renderBar();

    fireEvent.click(screen.getByRole('button', { name: '裝置設定' }));

    const selects = screen.getAllByRole('combobox');
    expect(selects.length).toBe(3);

    fireEvent.change(selects[0]!, { target: { value: 'cam-1' } });
    expect(props.onDeviceChange).toHaveBeenCalledWith('camera', 'cam-1');

    fireEvent.change(selects[1]!, { target: { value: 'mic-1' } });
    expect(props.onDeviceChange).toHaveBeenCalledWith('microphone', 'mic-1');

    fireEvent.change(selects[2]!, { target: { value: 'spk-1' } });
    expect(props.onDeviceChange).toHaveBeenCalledWith('speaker', 'spk-1');
  });

  it('教師端有錄影快捷鈕，顯示紅點與計時並可切到錄影分頁', () => {
    const onOpenRecording = vi.fn();
    renderBar({
      recording: { active: true, startedAt: Date.now() - 65_000 },
      onOpenRecording,
    });

    const shortcut = screen.getByRole('button', { name: /錄影中/ });
    expect(shortcut.textContent).toContain('01:05');
    expect(shortcut.className).toContain('bg-accent-warn');

    fireEvent.click(shortcut);
    expect(onOpenRecording).toHaveBeenCalledTimes(1);
  });

  it('沒有錄影時快捷鈕只前往錄影分頁，不會假造錄影狀態', () => {
    renderBar({ recording: { active: false, startedAt: null } });

    expect(screen.getByRole('button', { name: '前往錄影' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '開始錄影' })).toBeNull();
  });

  it('學生端可以申請開麥發言', () => {
    const onRequestSpeaking = vi.fn();
    renderBar({ onRequestSpeaking });

    fireEvent.click(screen.getByRole('button', { name: '申請開麥發言' }));
    expect(onRequestSpeaking).toHaveBeenCalledTimes(1);
  });

  it('離開視訊是紅色的主要動作', () => {
    renderBar();

    const leave = screen.getByRole('button', { name: '離開視訊' });
    expect(leave.className).toContain('bg-accent-warn');
    expect(leave.className).toContain('min-h-12');
  });

  it('語音優先降級時顯示單行提示與至少 48px 的恢復完整視訊按鈕', () => {
    const onRestoreFullVideo = vi.fn();
    renderBar({ degradeMode: 'audio_priority', onRestoreFullVideo });

    expect(
      screen.getByText('網路不穩，已暫停同學視訊，先保留聲音與螢幕分享。'),
    ).toBeInTheDocument();
    const restore = screen.getByRole('button', { name: '恢復完整視訊' });
    expect(restore.className).toContain('min-h-12');
    fireEvent.click(restore);
    expect(onRestoreFullVideo).toHaveBeenCalledTimes(1);
  });

  it('連線中斷時顯示一鍵重新連線且熱區至少 48px', () => {
    const onReconnect = vi.fn();
    renderBar({ connection: 'disconnected', onReconnect });

    expect(screen.getByText('網路中斷，課堂內容已保留。')).toBeInTheDocument();
    const reconnect = screen.getByRole('button', { name: '重新連線' });
    expect(reconnect.className).toContain('min-h-12');
    fireEvent.click(reconnect);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });
});
