import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LiveKitMediaAdapter } from '../lib/media-transport/livekit-adapter.js';
import { FakeRoom, installFakeMediaDevices } from './media-room-fixtures.js';

vi.mock('livekit-client', async () => {
  const fixtures = await import('./media-room-fixtures.js');
  return {
    Room: fixtures.FakeRoom,
    RoomEvent: fixtures.FakeRoomEvent,
    Track: fixtures.FakeTrack,
    VideoPresets: fixtures.FakeVideoPresets,
  };
});

beforeEach(() => {
  FakeRoom.instances.length = 0;
  FakeRoom.switchFails = false;
  installFakeMediaDevices();
});

describe('LiveKitMediaAdapter 狀態機', () => {
  it('連線、裝置切換、降級、權限撤銷與斷線都會更新快照', async () => {
    const adapter = new LiveKitMediaAdapter();
    const snapshots: string[] = [];
    const unsubscribe = adapter.subscribe((snapshot) => snapshots.push(snapshot.stage));

    await adapter.connect({
      url: 'ws://example.test',
      token: 'issued-token',
      canPublish: true,
      micEnabled: true,
      cameraEnabled: true,
    });
    const room = FakeRoom.instances[0]!;
    expect(room.connectCalls).toBe(1);
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'joined',
      connection: 'connected',
      quality: 'good',
      canPublish: true,
      micEnabled: true,
      cameraEnabled: true,
      degradeMode: 'normal',
    });
    expect(adapter.getSnapshot().participants).toHaveLength(1);
    expect(adapter.getSnapshot().devices.cameras.length).toBeGreaterThan(0);

    adapter.setDegradeMode('audio_priority');
    expect(adapter.getSnapshot().degradeMode).toBe('audio_priority');

    await adapter.setScreenShareEnabled(true);
    expect(adapter.getSnapshot().screenSharing).toBe(true);
    await adapter.switchDevice('camera', 'cam-2');
    expect(adapter.getSnapshot().activeDevices.cameraId).toBe('cam-2');
    expect(room.switchCalls.at(-1)).toEqual({ kind: 'videoinput', deviceId: 'cam-2' });

    room.localParticipant.permissions = { canPublish: false };
    room.emit('participantPermissionsChanged', undefined, room.localParticipant);
    await vi.waitFor(() => expect(adapter.getSnapshot().canPublish).toBe(false));
    expect(adapter.getSnapshot().micEnabled).toBe(false);
    expect(adapter.getSnapshot().cameraEnabled).toBe(false);
    expect(room.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(false);
    expect(room.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false);

    adapter.disconnect();
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'idle',
      connection: 'disconnected',
      quality: 'lost',
      canPublish: false,
    });
    expect(snapshots).toContain('joined');
    expect(snapshots.at(-1)).toBe('idle');
    unsubscribe();
    adapter.dispose();
  });
});

describe('LiveKitMediaAdapter Wave 2 弱網保護', () => {
  function fakeRemoteParticipant() {
    const cameraPub = {
      source: 'camera',
      subscribed: true,
      setSubscribed: vi.fn((value: boolean) => {
        cameraPub.subscribed = value;
      }),
    };
    const micPub = {
      source: 'microphone',
      subscribed: true,
      setSubscribed: vi.fn((value: boolean) => {
        micPub.subscribed = value;
      }),
    };
    const screenPub = {
      source: 'screen_share',
      subscribed: true,
      setSubscribed: vi.fn((value: boolean) => {
        screenPub.subscribed = value;
      }),
    };
    const participant = {
      identity: 'student-1',
      name: 'S-01',
      metadata: JSON.stringify({ role: 'student' }),
      isCameraEnabled: true,
      isMicrophoneEnabled: true,
      isScreenShareEnabled: true,
      trackPublications: new Map<string, unknown>([
        ['camera', cameraPub],
        ['microphone', micPub],
        ['screen', screenPub],
      ]),
    };
    return { participant, cameraPub, micPub, screenPub };
  }

  it('連線參數包含音訊清理、RED／DTX／simulcast 與 relay_only ICE 政策', async () => {
    const adapter = new LiveKitMediaAdapter();
    await adapter.connect({
      url: 'ws://example.test',
      token: 'issued-token',
      canPublish: false,
      fallbackTransports: ['relay_only'],
      receiveVideo: false,
      turnTlsEnabled: true,
    });
    const room = FakeRoom.instances[0]!;
    const options = room.options as {
      audioCaptureDefaults?: Record<string, boolean>;
      publishDefaults?: {
        red?: boolean;
        dtx?: boolean;
        simulcast?: boolean;
        videoSimulcastLayers?: unknown[];
        screenShareSimulcastLayers?: unknown[];
      };
      rtcConfig?: { iceTransportPolicy?: string };
    };
    expect(options.audioCaptureDefaults).toMatchObject({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
    expect(options.publishDefaults).toMatchObject({
      red: true,
      dtx: true,
      simulcast: true,
    });
    expect(options.publishDefaults?.videoSimulcastLayers?.length).toBe(3);
    expect(options.publishDefaults?.screenShareSimulcastLayers?.length).toBe(2);
    expect(options.rtcConfig?.iceTransportPolicy).toBe('relay');
    expect(adapter.getSnapshot()).toMatchObject({
      receiveVideo: false,
      turnTlsEnabled: true,
    });
    adapter.dispose();
  });

  it('receiveVideo=false 時不訂閱遠端攝影機，但仍保留麥克風與螢幕分享', async () => {
    const adapter = new LiveKitMediaAdapter();
    await adapter.connect({
      url: 'ws://example.test',
      token: 'issued-token',
      canPublish: false,
      receiveVideo: false,
    });
    const room = FakeRoom.instances[0]!;
    const { participant, cameraPub, micPub, screenPub } = fakeRemoteParticipant();
    room.remoteParticipants.set('student-1', participant);
    room.emit('participantConnected');
    expect(cameraPub.setSubscribed).toHaveBeenCalledWith(false);
    expect(micPub.setSubscribed).not.toHaveBeenCalled();
    expect(screenPub.setSubscribed).not.toHaveBeenCalled();
    adapter.dispose();
  });

  it('連續 5 秒 poor／lost 自動切語音優先，連續 10 秒穩定後自動恢復', async () => {
    vi.useFakeTimers();
    try {
      const adapter = new LiveKitMediaAdapter();
      await adapter.connect({
        url: 'ws://example.test',
        token: 'issued-token',
        canPublish: false,
      });
      const room = FakeRoom.instances[0]!;
      const { participant, cameraPub, micPub, screenPub } = fakeRemoteParticipant();
      room.remoteParticipants.set('student-1', participant);
      room.emit('connectionQualityChanged', 'poor', room.localParticipant);
      expect(adapter.getSnapshot().quality).toBe('poor');
      expect(adapter.getSnapshot().degradeMode).toBe('normal');

      vi.advanceTimersByTime(4_999);
      expect(adapter.getSnapshot().degradeMode).toBe('normal');
      vi.advanceTimersByTime(1);
      expect(adapter.getSnapshot().degradeMode).toBe('audio_priority');
      expect(cameraPub.setSubscribed).toHaveBeenCalledWith(false);
      expect(micPub.setSubscribed).not.toHaveBeenCalled();
      expect(screenPub.setSubscribed).not.toHaveBeenCalled();

      room.emit('connectionQualityChanged', 'good', room.localParticipant);
      vi.advanceTimersByTime(9_999);
      expect(adapter.getSnapshot().degradeMode).toBe('audio_priority');
      vi.advanceTimersByTime(1);
      expect(adapter.getSnapshot().degradeMode).toBe('normal');
      expect(cameraPub.setSubscribed).toHaveBeenLastCalledWith(true);
      adapter.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('手動鎖定語音優先時不會被自動恢復覆蓋', async () => {
    vi.useFakeTimers();
    try {
      const adapter = new LiveKitMediaAdapter();
      await adapter.connect({
        url: 'ws://example.test',
        token: 'issued-token',
        canPublish: false,
      });
      const room = FakeRoom.instances[0]!;
      adapter.setDegradeMode('audio_priority');
      room.emit('connectionQualityChanged', 'excellent', room.localParticipant);
      vi.advanceTimersByTime(10_000);
      expect(adapter.getSnapshot().degradeMode).toBe('audio_priority');
      adapter.setDegradeMode('normal');
      expect(adapter.getSnapshot().degradeMode).toBe('normal');
      adapter.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reconnect 可合併最新覆寫欄位並重新連線', async () => {
    const adapter = new LiveKitMediaAdapter();
    await adapter.connect({
      url: 'ws://example.test',
      token: 'old-token',
      canPublish: true,
      micEnabled: false,
      cameraEnabled: true,
    });
    FakeRoom.instances[0]!.emit('disconnected');
    await adapter.reconnect({
      token: 'fresh-token',
      micEnabled: true,
      cameraEnabled: false,
      cameraDeviceId: 'cam-2',
    });
    const freshRoom = FakeRoom.instances[1]!;
    expect(freshRoom.connectTokens).toEqual(['fresh-token']);
    expect(freshRoom.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(freshRoom.localParticipant.setCameraEnabled).toHaveBeenCalledWith(false);
    expect(freshRoom.switchCalls).toContainEqual({ kind: 'videoinput', deviceId: 'cam-2' });
    adapter.dispose();
  });

  it('Reconnecting／Reconnected 保留 joined 狀態，意外斷線可一鍵重連', async () => {
    const adapter = new LiveKitMediaAdapter();
    await adapter.connect({
      url: 'ws://example.test',
      token: 'issued-token',
      canPublish: false,
    });
    const room = FakeRoom.instances[0]!;
    room.emit('reconnecting');
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'joined',
      connection: 'reconnecting',
    });
    room.emit('reconnected');
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'joined',
      connection: 'connected',
    });

    room.emit('disconnected');
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'joined',
      connection: 'disconnected',
      quality: 'lost',
    });
    await adapter.reconnect();
    expect(FakeRoom.instances.length).toBe(2);
    expect(FakeRoom.instances[1]!.connectCalls).toBe(1);
    expect(adapter.getSnapshot()).toMatchObject({
      stage: 'joined',
      connection: 'connected',
    });
    adapter.dispose();
  });
});

function collectSourceFiles(dir: string, files: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules') continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) collectSourceFiles(full, files);
    else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) files.push(full);
  }
  return files;
}

describe('livekit-client 隔離守衛', () => {
  it('除 livekit-adapter.ts 外，apps/web/src 沒有直接引用 livekit-client', () => {
    const candidates = [resolve(process.cwd(), 'src'), resolve(process.cwd(), 'apps/web/src')];
    const root = candidates.find((path) => existsSync(path));
    expect(root).toBeTruthy();
    const files = collectSourceFiles(root!);
    expect(files.length).toBeGreaterThan(10);
    const directImport = /(?:from\s+|import\s*\(|require\s*\()\s*['"]livekit-client['"]/;
    const offenders = files
      .filter((file) => !file.endsWith('livekit-adapter.ts'))
      .filter((file) => directImport.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
    const adapter = readFileSync(join(root!, 'lib/media-transport/livekit-adapter.ts'), 'utf8');
    expect(adapter).toMatch(directImport);
  });
});
