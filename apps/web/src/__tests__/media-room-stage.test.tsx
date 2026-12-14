import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@comclass/ui';
import { MediaRoomPanel } from '../components/MediaRoomPanel.js';

const mocks = vi.hoisted(() => {
  type Handler = (...args: unknown[]) => void;

  class FakeRoom {
    static instances: FakeRoom[] = [];
    handlers = new Map<string, Handler[]>();
    remoteParticipants = new Map<string, unknown>();
    disconnectCalls = 0;
    /** 測試可以塞入假的攝影機發布，模擬本機預覽已掛載。 */
    cameraPublication: unknown = undefined;
    localParticipant = {
      // 對應 LiveKit：權限被教師改動時會送出 participantPermissionsChanged 事件。
      permissions: { canPublish: false },
      // 對應 LiveKit：發布麥克風與攝影機後會送出 localTrackPublished 事件。
      enableCameraAndMicrophone: async () => {
        this.emit('localTrackPublished', { source: 'microphone' });
        this.emit('localTrackPublished', { source: 'camera' });
      },
      setMicrophoneEnabled: vi.fn(async () => undefined),
      setCameraEnabled: vi.fn(async () => undefined),
      getTrackPublication: vi.fn(() => this.cameraPublication),
    };

    constructor() {
      FakeRoom.instances.push(this);
    }

    on(event: string, handler: Handler) {
      const handlers = this.handlers.get(event) ?? [];
      handlers.push(handler);
      this.handlers.set(event, handlers);
    }

    emit(event: string, ...args: unknown[]) {
      for (const handler of this.handlers.get(event) ?? []) handler(...args);
    }

    async connect() {}

    disconnect() {
      this.disconnectCalls += 1;
      this.emit('disconnected');
    }
  }

  return {
    FakeRoom,
    getLiveKitToken: vi.fn(),
    RoomEvent: {
      TrackSubscribed: 'trackSubscribed',
      TrackUnsubscribed: 'trackUnsubscribed',
      ParticipantConnected: 'participantConnected',
      ParticipantDisconnected: 'participantDisconnected',
      ParticipantPermissionsChanged: 'participantPermissionsChanged',
      TrackMuted: 'trackMuted',
      TrackUnmuted: 'trackUnmuted',
      LocalTrackPublished: 'localTrackPublished',
      LocalTrackUnpublished: 'localTrackUnpublished',
      Disconnected: 'disconnected',
    },
    Track: {
      Kind: { Video: 'video', Audio: 'audio' },
      Source: { Camera: 'camera', Microphone: 'microphone' },
    },
  };
});

vi.mock('livekit-client', () => ({
  Room: mocks.FakeRoom,
  RoomEvent: mocks.RoomEvent,
  Track: mocks.Track,
}));

vi.mock('../lib/api-client.js', () => ({
  apiClient: {
    getLiveKitToken: (...args: unknown[]) => mocks.getLiveKitToken(...args),
  },
  getErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
  getToken: () => 'test-token',
}));

function renderPanel(onStageChange?: (stage: 'idle' | 'focused' | 'minimized') => void) {
  return render(
    <ToastProvider>
      <MediaRoomPanel
        sessionId="s1"
        sessionStatus="live"
        onStageChange={onStageChange}
      />
    </ToastProvider>,
  );
}

async function joinRoom(canPublish: boolean) {
  mocks.getLiveKitToken.mockResolvedValue({
    url: 'ws://example.test',
    token: 'issued-token',
    canPublish,
  });
  fireEvent.click(screen.getByRole('button', { name: '加入音視訊' }));
  await waitFor(() =>
    expect(screen.getByRole('dialog', { name: '音視訊專注模式' })).toBeInTheDocument(),
  );
}

type FakeRoomInstance = InstanceType<typeof mocks.FakeRoom>;

function latestRoom(): FakeRoomInstance {
  const room: FakeRoomInstance | undefined = mocks.FakeRoom.instances[0];
  if (!room) throw new Error('尚未建立音視訊房間');
  return room;
}

beforeEach(() => {
  mocks.getLiveKitToken.mockReset();
  mocks.FakeRoom.instances.length = 0;
});

/** 模擬教師授權／撤銷發言權：LiveKit 會更新權限並送出事件。 */
function changePublishPermission(room: FakeRoomInstance, canPublish: boolean) {
  room.localParticipant.permissions = { canPublish };
  act(() => {
    room.emit('participantPermissionsChanged', undefined, room.localParticipant);
  });
}

/** 假的遠端軌：每個 track 對應一個自己的 video 元素。 */
function fakeRemoteVideo(sid: string) {
  const element = document.createElement('video');
  return {
    kind: 'video',
    sid,
    attach: () => element,
    detach: () => [element],
    element,
  };
}

describe('課堂音視訊專注模式', () => {
  it('加入音視訊後進入專注 stage，可以縮小、放大再離開', async () => {
    renderPanel();
    await joinRoom(true);

    // 專注 stage 必須 portal 到 body，避免被外層 backdrop-filter 限制成卡片大小。
    expect(screen.getByRole('dialog', { name: '音視訊專注模式' }).parentElement).toBe(
      document.body,
    );
    expect(screen.getByRole('button', { name: '關閉麥克風' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '關閉攝影機' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '縮小回課堂' }));
    expect(screen.queryByRole('dialog', { name: '音視訊專注模式' })).toBeNull();
    expect(screen.getByText('音視訊進行中')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '放大回音視訊' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '放大回音視訊' }));
    expect(screen.getByRole('dialog', { name: '音視訊專注模式' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '離開音視訊' }));
    expect(latestRoom().disconnectCalls).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '確定離開' }));
    expect(latestRoom().disconnectCalls).toBe(1);
    expect(screen.getByRole('button', { name: '加入音視訊' })).toBeInTheDocument();
  });

  it('教師可以在專注畫面關閉麥克風與攝影機', async () => {
    renderPanel();
    await joinRoom(true);

    fireEvent.click(screen.getByRole('button', { name: '關閉麥克風' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '開啟麥克風' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '關閉攝影機' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '開啟攝影機' })).toBeInTheDocument(),
    );
  });

  it('離開音視訊可以取消，取消後仍在音視訊中', async () => {
    renderPanel();
    await joinRoom(true);

    fireEvent.click(screen.getByRole('button', { name: '離開音視訊' }));
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(latestRoom().disconnectCalls).toBe(0);
    expect(screen.getByRole('dialog', { name: '音視訊專注模式' })).toBeInTheDocument();
  });

  it('旁聽時顯示等待老師的狀態，且不顯示自己的預覽', async () => {
    renderPanel();
    await joinRoom(false);

    expect(screen.getByRole('status').textContent).toContain('等待老師加入音視訊');
    expect(screen.queryByLabelText('本機攝影機')).toBeNull();
    expect(screen.getByRole('button', { name: '開啟麥克風' })).toBeDisabled();
  });

  it('老師加入並發布後，旁聽狀態會更新', async () => {
    renderPanel();
    await joinRoom(false);

    const room = latestRoom();
    room.remoteParticipants.set('teacher-1', {
      metadata: JSON.stringify({ role: 'lead' }),
      isCameraEnabled: true,
      isMicrophoneEnabled: true,
    });
    act(() => {
      room.emit('participantConnected');
    });

    expect(screen.getByRole('status').textContent).toContain('老師已在音視訊中');
  });

  it('連線中斷時清除殘留的遠端畫面', async () => {
    renderPanel();
    await joinRoom(false);

    const room = latestRoom();
    const video = document.createElement('video');
    act(() => {
      room.emit('trackSubscribed', {
        kind: 'video',
        attach: () => video,
        detach: () => [video],
      });
    });
    expect(document.querySelectorAll('video').length).toBe(1);

    act(() => {
      room.emit('disconnected');
    });
    expect(document.querySelectorAll('video').length).toBe(0);
    expect(screen.getByRole('button', { name: '加入音視訊' })).toBeInTheDocument();
  });

  it('教師授權發言後，麥克風與攝影機按鈕會解鎖', async () => {
    renderPanel();
    await joinRoom(false);

    expect(screen.getByRole('button', { name: '開啟麥克風' })).toBeDisabled();

    changePublishPermission(latestRoom(), true);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '開啟麥克風' })).toBeEnabled(),
    );
    expect(screen.getByRole('button', { name: '開啟攝影機' })).toBeEnabled();
  });

  it('教師撤銷發言權後，按鈕鎖回並關閉本機麥克風與攝影機', async () => {
    renderPanel();
    await joinRoom(true);

    const room = latestRoom();
    changePublishPermission(room, false);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '開啟麥克風' })).toBeDisabled(),
    );
    expect(screen.getByRole('button', { name: '開啟攝影機' })).toBeDisabled();
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    expect(room.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false);
  });

  it('撤銷發言權會清除本機預覽', async () => {
    renderPanel();
    await joinRoom(true);

    const room = latestRoom();
    const localVideo = document.createElement('video');
    room.cameraPublication = { videoTrack: { attach: () => localVideo } };
    act(() => {
      room.emit('localTrackPublished', { source: 'camera' });
    });
    expect(screen.getByLabelText('本機攝影機')).toBeInTheDocument();

    changePublishPermission(room, false);

    await waitFor(() => expect(screen.queryByLabelText('本機攝影機')).toBeNull());
  });

  it('教師離線只移除教師的畫面，學生的影像要保留', async () => {
    renderPanel();
    await joinRoom(false);

    const room = latestRoom();
    const teacherVideo = fakeRemoteVideo('TR_teacher');
    const studentVideo = fakeRemoteVideo('TR_student');
    act(() => {
      room.emit(
        'trackSubscribed',
        teacherVideo,
        undefined,
        { identity: 'teacher-1', metadata: JSON.stringify({ role: 'lead' }) },
      );
      room.emit(
        'trackSubscribed',
        studentVideo,
        undefined,
        { identity: 'student-1', metadata: JSON.stringify({ role: 'student' }) },
      );
    });
    expect(document.querySelectorAll('video').length).toBe(2);

    act(() => {
      room.emit('participantDisconnected', {
        identity: 'teacher-1',
        metadata: JSON.stringify({ role: 'lead' }),
      });
    });

    expect(document.querySelectorAll('video').length).toBe(1);
    expect(document.body.contains(studentVideo.element)).toBe(true);
    expect(document.body.contains(teacherVideo.element)).toBe(false);
  });

  it('stage 狀態改變會通知外層', async () => {
    const onStageChange = vi.fn();
    renderPanel(onStageChange);
    await joinRoom(true);
    await waitFor(() => expect(onStageChange).toHaveBeenLastCalledWith('focused'));

    fireEvent.click(screen.getByRole('button', { name: '縮小回課堂' }));
    await waitFor(() => expect(onStageChange).toHaveBeenLastCalledWith('minimized'));

    fireEvent.click(screen.getByRole('button', { name: '放大回音視訊' }));
    await waitFor(() => expect(onStageChange).toHaveBeenLastCalledWith('focused'));

    fireEvent.click(screen.getByRole('button', { name: '離開音視訊' }));
    fireEvent.click(screen.getByRole('button', { name: '確定離開' }));
    await waitFor(() => expect(onStageChange).toHaveBeenLastCalledWith('idle'));
  });
});
