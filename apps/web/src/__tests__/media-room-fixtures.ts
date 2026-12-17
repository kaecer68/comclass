import { vi } from 'vitest';

export type Handler = (...args: unknown[]) => void;

/** 假的 LiveKit 房間：只做元件測試需要的事件與狀態。 */
export class FakeRoom {
  static instances: FakeRoom[] = [];
  /** 測試用：模擬瀏覽器不支援切換裝置。 */
  static switchFails = false;
  options: unknown;
  handlers = new Map<string, Handler[]>();
  remoteParticipants = new Map<string, unknown>();
  disconnectCalls = 0;
  connectCalls = 0;
  connectUrls: string[] = [];
  connectTokens: string[] = [];
  switchCalls: { kind: string; deviceId: string }[] = [];
  screenShareEnabled = false;

  localParticipant = {
    identity: 'local-1',
    name: '王老師',
    metadata: JSON.stringify({ role: 'lead' }),
    isSpeaking: false,
    isMicrophoneEnabled: false,
    isCameraEnabled: false,
    isScreenShareEnabled: false,
    permissions: { canPublish: false },
    setMicrophoneEnabled: vi.fn(async (enabled: boolean) => {
      this.localParticipant.isMicrophoneEnabled = enabled;
      if (enabled) {
        this.emit('localTrackPublished', { source: 'microphone', audioTrack: undefined });
      } else {
        this.emit('localTrackUnpublished', { source: 'microphone' });
      }
    }),
    setCameraEnabled: vi.fn(async (enabled: boolean) => {
      this.localParticipant.isCameraEnabled = enabled;
      if (enabled) {
        this.emit('localTrackPublished', { source: 'camera', videoTrack: undefined });
      } else {
        this.emit('localTrackUnpublished', { source: 'camera' });
      }
    }),
    setScreenShareEnabled: vi.fn(async (enabled: boolean) => {
      this.screenShareEnabled = enabled;
      this.localParticipant.isScreenShareEnabled = enabled;
      if (enabled) {
        this.emit('localTrackPublished', { source: 'screen_share', videoTrack: undefined });
      } else {
        this.emit('localTrackUnpublished', { source: 'screen_share' });
      }
    }),
    getTrackPublication: vi.fn(() => undefined),
  };

  constructor(options?: unknown) {
    this.options = options;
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

  async connect(url?: string, token?: string) {
    this.connectCalls += 1;
    this.connectUrls.push(url ?? '');
    this.connectTokens.push(token ?? '');
  }

  async switchActiveDevice(kind: string, deviceId: string) {
    this.switchCalls.push({ kind, deviceId });
    if (FakeRoom.switchFails) {
      throw new Error('此瀏覽器不支援切換裝置');
    }
    return true;
  }

  disconnect() {
    this.disconnectCalls += 1;
    this.emit('disconnected');
  }
}

export const FakeRoomEvent = {
  TrackPublished: 'trackPublished',
  TrackSubscribed: 'trackSubscribed',
  TrackUnsubscribed: 'trackUnsubscribed',
  ParticipantConnected: 'participantConnected',
  ParticipantDisconnected: 'participantDisconnected',
  ParticipantPermissionsChanged: 'participantPermissionsChanged',
  TrackMuted: 'trackMuted',
  TrackUnmuted: 'trackUnmuted',
  LocalTrackPublished: 'localTrackPublished',
  LocalTrackUnpublished: 'localTrackUnpublished',
  ConnectionStateChanged: 'connectionStateChanged',
  ConnectionQualityChanged: 'connectionQualityChanged',
  Reconnecting: 'reconnecting',
  Reconnected: 'reconnected',
  MediaDevicesChanged: 'mediaDevicesChanged',
  ActiveSpeakersChanged: 'activeSpeakersChanged',
  Disconnected: 'disconnected',
};

export const FakeTrack = {
  Kind: { Video: 'video', Audio: 'audio' },
  Source: { Camera: 'camera', Microphone: 'microphone', ScreenShare: 'screen_share' },
};

export const FakeVideoPresets = {
  h180: { width: 320, height: 180 },
  h360: { width: 640, height: 360 },
  h720: { width: 1280, height: 720 },
  h1080: { width: 1920, height: 1080 },
};

export function fakeVideoTrack(sid: string, source = 'camera') {
  const element = document.createElement('video');
  return {
    kind: 'video',
    source,
    sid,
    attach: () => element,
    detach: () => [element],
    element,
  };
}

export function fakeAudioTrack(sid: string) {
  const element = document.createElement('audio');
  return {
    kind: 'audio',
    source: 'microphone',
    sid,
    attach: () => element,
    detach: () => [element],
    element,
  };
}

export interface FakeMediaTrack {
  kind: 'video' | 'audio';
  enabled: boolean;
  stopped: boolean;
  stop: () => void;
}

export interface FakeMediaStream {
  getTracks: () => FakeMediaTrack[];
  getVideoTracks: () => FakeMediaTrack[];
  getAudioTracks: () => FakeMediaTrack[];
  addTrack: (track: FakeMediaTrack) => void;
  removeTrack: (track: FakeMediaTrack) => void;
}

function makeTrack(kind: 'video' | 'audio'): FakeMediaTrack {
  const track: FakeMediaTrack = {
    kind,
    enabled: true,
    stopped: false,
    stop: () => {
      track.stopped = true;
    },
  };
  return track;
}

function makeStream(tracks: FakeMediaTrack[]): FakeMediaStream {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((track) => track.kind === 'video'),
    getAudioTracks: () => tracks.filter((track) => track.kind === 'audio'),
    addTrack: (track) => {
      tracks.push(track);
    },
    removeTrack: (track) => {
      const index = tracks.indexOf(track);
      if (index >= 0) tracks.splice(index, 1);
    },
  };
}

/**
 * 取代瀏覽器的媒體裝置 API（含螢幕分享），
 * 讓預檢區與控制列可以在 jsdom 裡測。
 */
export function installFakeMediaDevices(options?: { screenShare?: boolean }) {
  const created: FakeMediaTrack[] = [];
  const getUserMedia = vi.fn(async (constraints?: { video?: unknown; audio?: unknown }) => {
    const tracks: FakeMediaTrack[] = [];
    if (constraints?.video) tracks.push(makeTrack('video'));
    if (constraints?.audio) tracks.push(makeTrack('audio'));
    created.push(...tracks);
    return makeStream(tracks);
  });
  const enumerateDevices = vi.fn(async () => [
    { deviceId: 'cam-1', kind: 'videoinput', label: '教室攝影機', groupId: 'g1' },
    { deviceId: 'cam-2', kind: 'videoinput', label: '老師筆電攝影機', groupId: 'g2' },
    { deviceId: 'mic-1', kind: 'audioinput', label: '教室麥克風', groupId: 'g1' },
    { deviceId: 'spk-1', kind: 'audiooutput', label: '教室喇叭', groupId: 'g1' },
  ]);
  const getDisplayMedia = vi.fn(async () => makeStream([makeTrack('video')]));
  const mediaDevices = {
    getUserMedia,
    enumerateDevices,
    getDisplayMedia: options?.screenShare === false ? undefined : getDisplayMedia,
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: mediaDevices,
  });
  return { created, getUserMedia, enumerateDevices, getDisplayMedia, mediaDevices };
}
