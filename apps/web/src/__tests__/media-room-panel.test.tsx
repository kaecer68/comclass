import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { ToastProvider } from '@comclass/ui';
import { MediaParticipantCard } from '../components/media/MediaParticipantCard.js';
import { MediaRoomPanel } from '../components/MediaRoomPanel.js';
import type { MediaLayout } from '../components/media/media-layout.js';
import {
  FakeRoom,
  fakeVideoTrack,
  installFakeMediaDevices,
} from './media-room-fixtures.js';

vi.mock('livekit-client', async () => {
  const fixtures = await import('./media-room-fixtures.js');
  return {
    Room: fixtures.FakeRoom,
    RoomEvent: fixtures.FakeRoomEvent,
    Track: fixtures.FakeTrack,
    VideoPresets: fixtures.FakeVideoPresets,
  };
});

const mocks = vi.hoisted(() => ({
  getLiveKitToken: vi.fn(),
}));

vi.mock('../lib/api-client.js', () => ({
  apiClient: {
    getLiveKitToken: (...args: unknown[]) => mocks.getLiveKitToken(...args),
  },
  getErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  getToken: () => 'test-token',
}));

function renderPanel(props?: { layout?: MediaLayout }) {
  function Harness() {
    const [layout, setLayout] = useState<MediaLayout>(props?.layout ?? 'side-by-side');
    return (
      <MediaRoomPanel
        sessionId="s1"
        sessionStatus="live"
        layout={layout}
        onLayoutChange={setLayout}
      />
    );
  }
  return render(
    <ToastProvider>
      <Harness />
    </ToastProvider>,
  );
}

type FakeRoomInstance = InstanceType<typeof FakeRoom>;

function latestRoom(): FakeRoomInstance {
  const room: FakeRoomInstance | undefined = FakeRoom.instances[0];
  if (!room) throw new Error('尚未建立視訊房間');
  return room;
}

/** 走完「加入視訊 → 預檢區 → 立即加入」。 */
async function joinRoom(canPublish = true) {
  mocks.getLiveKitToken.mockResolvedValue({
    url: 'ws://example.test',
    token: 'issued-token',
    canPublish,
  });
  fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '立即加入' })).toBeInTheDocument());
  // 等裝置清單載入，避免在負載高時 options 還是空的、沒有觸發裝置切換。
  await waitFor(() =>
    expect((screen.getByLabelText('攝影機') as HTMLSelectElement).options.length).toBeGreaterThan(1),
  );
  fireEvent.click(screen.getByRole('button', { name: '立即加入' }));
  await waitFor(() =>
    expect(screen.getByRole('region', { name: '課堂視訊畫面' })).toBeInTheDocument(),
  );
}

beforeEach(() => {
  mocks.getLiveKitToken.mockReset();
  mocks.getLiveKitToken.mockResolvedValue({
    url: 'ws://example.test',
    token: 'issued-token',
    canPublish: true,
  });
  FakeRoom.instances.length = 0;
  FakeRoom.switchFails = false;
  installFakeMediaDevices();
});

describe('課堂視訊：預檢區與加入流程', () => {
  it('按加入視訊先開預檢區，不會直接進房', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '立即加入' })).toBeInTheDocument());
    expect(screen.getByLabelText('攝影機預覽')).toBeInTheDocument();
    expect(FakeRoom.instances.length).toBe(0);
  });

  it('預檢區可以切換麥克風與攝影機的預設狀態', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '立即加入' })).toBeInTheDocument());

    const micButton = screen.getByRole('button', { name: '麥克風關閉' });
    expect(micButton).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(micButton);
    expect(screen.getByRole('button', { name: '麥克風開啟' })).toHaveAttribute('aria-pressed', 'true');

    const cameraButton = screen.getByRole('button', { name: '攝影機開啟' });
    expect(cameraButton).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(cameraButton);
    expect(screen.getByRole('button', { name: '攝影機關閉' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('預檢區可以切換裝置', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '立即加入' })).toBeInTheDocument());

    const cameraSelect = screen.getByLabelText('攝影機') as HTMLSelectElement;
    await waitFor(() => expect(cameraSelect.options.length).toBeGreaterThan(1));
    fireEvent.change(cameraSelect, { target: { value: 'cam-2' } });

    await waitFor(() => expect(cameraSelect.value).toBe('cam-2'));
  });

  it('取消預檢會停掉所有預覽 track，不會讓相機燈一直亮著', async () => {
    const devices = installFakeMediaDevices();
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '立即加入' })).toBeInTheDocument());
    await waitFor(() => expect(devices.created.length).toBeGreaterThan(0));

    fireEvent.click(screen.getAllByRole('button', { name: '取消' })[0]!);

    await waitFor(() => expect(screen.queryByRole('button', { name: '立即加入' })).toBeNull());
    expect(devices.created.every((track) => track.stopped)).toBe(true);
    expect(FakeRoom.instances.length).toBe(0);
  });

  it('狀態文案只說已發布的裝置，不把關閉的麥克風說成已發布', async () => {
    renderPanel();
    await joinRoom(true);

    expect(screen.getByText('已發布攝影機；麥克風關閉。')).toBeInTheDocument();
    expect(screen.queryByText('已發布攝影機與麥克風；錄影會錄下這個房間。')).toBeNull();
  });

  it('立即加入後才連線並出現控制列', async () => {
    renderPanel();
    await joinRoom(true);

    expect(FakeRoom.instances.length).toBe(1);
    expect(latestRoom().connectCalls).toBe(1);
    expect(screen.getByRole('button', { name: '離開視訊' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '分享螢幕畫面' })).toBeInTheDocument();
  });

  it('預檢區顯示三色預檢燈、麥克風音量條與 TURN/TLS 白話提示', async () => {
    mocks.getLiveKitToken.mockResolvedValue({
      url: 'ws://example.test',
      token: 'issued-token',
      canPublish: true,
      turnTlsEnabled: true,
    });
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));
    await waitFor(() =>
      expect(screen.getByLabelText('加入前網路檢查')).toBeInTheDocument(),
    );
    expect(screen.getByText('僅供參考，不會阻擋加入')).toBeInTheDocument();
    expect(screen.getByText('校園網路穿透已就緒')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: '麥克風音量' })).toBeInTheDocument();
  });

  it('加入後顯示精簡網路健康燈', async () => {
    renderPanel();
    await joinRoom(true);

    expect(screen.getByLabelText('網路狀態：連線良好')).toBeInTheDocument();
  });

  it('一鍵重連會換發新 token 並保留最新麥克風、鏡頭與裝置狀態', async () => {
    renderPanel();
    await joinRoom(true);
    const room = latestRoom();
    expect(mocks.getLiveKitToken).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '麥克風關閉' }));
    await waitFor(() =>
      expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true),
    );
    fireEvent.click(screen.getByRole('button', { name: '攝影機開啟' }));
    await waitFor(() =>
      expect(room.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false),
    );

    fireEvent.click(screen.getByRole('button', { name: '裝置設定' }));
    const cameraSelect = screen.getByLabelText('攝影機') as HTMLSelectElement;
    fireEvent.change(cameraSelect, { target: { value: 'cam-2' } });
    await waitFor(() =>
      expect(room.switchCalls).toContainEqual({ kind: 'videoinput', deviceId: 'cam-2' }),
    );

    mocks.getLiveKitToken.mockResolvedValueOnce({
      url: 'ws://example.test',
      token: 'fresh-token',
      canPublish: true,
      turnTlsEnabled: true,
    });
    act(() => {
      room.emit('disconnected');
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '重新連線' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '重新連線' }));

    await waitFor(() => expect(FakeRoom.instances.length).toBe(2));
    expect(mocks.getLiveKitToken).toHaveBeenCalledTimes(2);
    const freshRoom = FakeRoom.instances[1]!;
    await waitFor(() => expect(freshRoom.connectTokens).toContain('fresh-token'));
    expect(freshRoom.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(freshRoom.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false);
    await waitFor(() =>
      expect(freshRoom.switchCalls).toContainEqual({ kind: 'videoinput', deviceId: 'cam-2' }),
    );
  });

  it('預檢區切換麥克風會即時重接音量計', async () => {
    const devices = installFakeMediaDevices();
    devices.enumerateDevices.mockResolvedValue([
      { deviceId: 'cam-1', kind: 'videoinput', label: '教室攝影機', groupId: 'g1' },
      { deviceId: 'mic-1', kind: 'audioinput', label: '教室麥克風', groupId: 'g1' },
      { deviceId: 'mic-2', kind: 'audioinput', label: '老師麥克風', groupId: 'g2' },
    ]);
    const sourceCalls: MediaStream[] = [];
    const originalAudioContext = (globalThis as unknown as { AudioContext?: unknown })
      .AudioContext;
    class FakeAudioContext {
      createMediaStreamSource(stream: MediaStream) {
        sourceCalls.push(stream);
        return { connect() {}, disconnect() {} };
      }
      createAnalyser() {
        return {
          fftSize: 256,
          frequencyBinCount: 128,
          connect() {},
          getByteTimeDomainData(buffer: Uint8Array) {
            buffer.fill(128);
          },
        };
      }
      async close() {}
    }
    (globalThis as unknown as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: '加入視訊' }));
      await waitFor(() =>
        expect(screen.getByRole('button', { name: '立即加入' })).toBeInTheDocument(),
      );
      await waitFor(() => expect(sourceCalls.length).toBeGreaterThan(0));
      const before = sourceCalls.length;
      const micSelect = screen.getByLabelText('麥克風') as HTMLSelectElement;
      await waitFor(() => expect(micSelect.options.length).toBeGreaterThan(1));
      fireEvent.change(micSelect, { target: { value: 'mic-2' } });
      await waitFor(() => expect(sourceCalls.length).toBeGreaterThan(before));
    } finally {
      (globalThis as unknown as { AudioContext?: unknown }).AudioContext = originalAudioContext;
    }
  });
});

describe('課堂視訊：版面切換', () => {
  it('並排、浮動小窗、全螢幕切換不會重連或卸載房間', async () => {
    renderPanel();
    await joinRoom(true);

    const room = latestRoom();
    const stage = screen.getByRole('region', { name: '課堂視訊畫面' });
    expect(stage.className).toContain('lg:grid-cols-1');

    fireEvent.click(screen.getByRole('button', { name: '版面：浮動小窗' }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: '課堂視訊畫面' }).className).toContain('fixed'),
    );

    fireEvent.click(screen.getByRole('button', { name: '版面：全螢幕視訊' }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: '課堂視訊畫面' }).className).toContain('inset-0'),
    );

    fireEvent.click(screen.getByRole('button', { name: '版面：並排教學' }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: '課堂視訊畫面' }).className).toContain(
        'lg:grid-cols-1',
      ),
    );

    expect(FakeRoom.instances.length).toBe(1);
    expect(room.connectCalls).toBe(1);
    expect(room.disconnectCalls).toBe(0);
  });

  it('切換版面時遠端畫面元素不會被重建', async () => {
    renderPanel({ layout: 'fullscreen' });
    await joinRoom(true);

    const room = latestRoom();
    const video = fakeVideoTrack('TR_1');
    const participant = {
      identity: 'student-1',
      name: 'S-01',
      metadata: JSON.stringify({ role: 'co_teacher' }),
      isCameraEnabled: true,
      isMicrophoneEnabled: false,
      isSpeaking: false,
    };
    act(() => {
      room.remoteParticipants.set('student-1', participant);
      room.emit('trackSubscribed', video, undefined, participant);
    });

    await waitFor(() => expect(document.body.contains(video.element)).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: '版面：並排教學' }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: '課堂視訊畫面' }).className).toContain(
        'lg:grid-cols-1',
      ),
    );

    expect(document.body.contains(video.element)).toBe(true);
    expect(room.disconnectCalls).toBe(0);
  });
});

describe('課堂視訊：加入流程的容錯', () => {
  it('瀏覽器不支援切換裝置時，仍然可以加入房間', async () => {
    FakeRoom.switchFails = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      renderPanel();
      await joinRoom(true);

      expect(FakeRoom.instances.length).toBe(1);
      expect(screen.getByRole('region', { name: '課堂視訊畫面' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '離開視訊' })).toBeInTheDocument();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe('課堂視訊：螢幕分享', () => {
  it('可以一鍵分享與停止分享螢幕畫面', async () => {
    renderPanel();
    await joinRoom(true);

    fireEvent.click(screen.getByRole('button', { name: '分享螢幕畫面' }));
    await waitFor(() =>
      expect(latestRoom().localParticipant.setScreenShareEnabled).toHaveBeenCalledWith(true),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '停止分享螢幕畫面' })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: '停止分享螢幕畫面' }));
    await waitFor(() =>
      expect(latestRoom().localParticipant.setScreenShareEnabled).toHaveBeenCalledWith(false),
    );
  });

  it('瀏覽器不支援螢幕分享時要說清楚，不留沒反應的按鈕', async () => {
    installFakeMediaDevices({ screenShare: false });
    renderPanel();
    await joinRoom(true);

    const button = screen.getByRole('button', { name: '分享螢幕畫面' });
    expect(button).toBeDisabled();
    expect(screen.getByText('此瀏覽器不支援分享螢幕畫面')).toBeInTheDocument();
  });
});

describe('課堂視訊：參與者卡片與權限', () => {
  it('參與者卡片顯示姓名牌、麥克風狀態與關鏡頭佔位卡', async () => {
    renderPanel({ layout: 'fullscreen' });
    await joinRoom(true);

    const room = latestRoom();
    const participant = {
      identity: 'student-1',
      name: 'S-01',
      metadata: JSON.stringify({ role: 'student' }),
      isCameraEnabled: false,
      isMicrophoneEnabled: false,
      isSpeaking: false,
    };
    act(() => {
      room.remoteParticipants.set('student-1', participant);
      room.emit('participantConnected');
    });

    const card = await screen.findByLabelText('S-01 的畫面');
    expect(card).toHaveTextContent('S-01');
    // 關鏡頭時顯示姓名頭像佔位卡，不是黑塊
    expect(card).toHaveTextContent('S');
    expect(card.querySelector('video')).toBeNull();
    expect(card.querySelector('[title="麥克風已關閉"]')).not.toBeNull();
  });

  it('正在說話的參與者會有高亮外框', async () => {
    renderPanel({ layout: 'fullscreen' });
    await joinRoom(true);

    const room = latestRoom();
    const participant = {
      identity: 'student-2',
      name: 'S-02',
      metadata: JSON.stringify({ role: 'student' }),
      isCameraEnabled: true,
      isMicrophoneEnabled: true,
      isSpeaking: false,
    };
    act(() => {
      room.remoteParticipants.set('student-2', participant);
      room.emit('participantConnected');
    });

    const card = await screen.findByLabelText('S-02 的畫面');
    expect(card.className).not.toContain('ring-accent-live');

    act(() => {
      participant.isSpeaking = true;
      room.emit('activeSpeakersChanged');
    });

    await waitFor(() =>
      expect(screen.getByLabelText('S-02 的畫面').className).toContain('ring-accent-live'),
    );
  });

  it('旁聽時麥克風與攝影機控制是鎖住的', async () => {
    renderPanel();
    await joinRoom(false);

    expect(screen.getByRole('button', { name: '麥克風關閉' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '攝影機關閉' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '分享螢幕畫面' })).toBeDisabled();
  });

  it('教師撤銷發言權後會關閉本機麥克風與攝影機', async () => {
    renderPanel();
    await joinRoom(true);

    const room = latestRoom();
    act(() => {
      room.localParticipant.permissions = { canPublish: false };
      room.emit('participantPermissionsChanged', undefined, room.localParticipant);
    });

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '麥克風關閉' })).toBeDisabled(),
    );
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    expect(room.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false);
  });

  it('離開視訊會關閉房間', async () => {
    renderPanel();
    await joinRoom(true);

    fireEvent.click(screen.getByRole('button', { name: '離開視訊' }));
    await waitFor(() => expect(latestRoom().disconnectCalls).toBe(1));
    expect(screen.getByRole('button', { name: '加入視訊' })).toBeInTheDocument();
  });
});

describe('參與者卡片：track 清理', () => {
  it('detach(element) 回傳單一元素時也能正常卸載，不會讓整個畫面變空白', () => {
    const element = document.createElement('video');
    const track = {
      attach: () => element,
      detach: () => element,
    };
    const { unmount } = render(
      <MediaParticipantCard
        participant={{
          identity: 'student-1',
          name: '學生一',
          role: 'student',
          isLocal: false,
          isTeacher: false,
          isSpeaking: false,
          micEnabled: false,
          cameraEnabled: true,
          screenSharing: false,
          cameraTrack: track,
          connection: 'connected',
        }}
      />,
    );

    expect(() => unmount()).not.toThrow();
  });
});
