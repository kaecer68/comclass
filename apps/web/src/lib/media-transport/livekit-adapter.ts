import { Room, RoomEvent, Track, VideoPresets } from 'livekit-client';
import { teacherMediaPresence } from '../../components/media-room-status.js';
import {
  EMPTY_DEVICE_INVENTORY,
  listMediaDevices,
  supportsScreenShare,
  type MediaDeviceKind,
} from '../../components/media/media-devices.js';
import type {
  AttachableTrack,
  MediaConnectionState,
  MediaParticipantView,
} from '../../components/media/media-participant.js';
import type {
  ClassroomMediaPort,
  MediaDegradeMode,
  MediaJoinOptions,
  MediaQualityLevel,
  MediaTransportSnapshot,
} from './types.js';

/** 連續 poor／lost 多久後自動切到語音優先。 */
export const DEGRADE_AFTER_MS = 5_000;
/** 連續 good／excellent 多久後自動恢復完整視訊。 */
export const RECOVER_AFTER_MS = 10_000;

interface TrackBundle {
  camera?: AttachableTrack;
  screen?: AttachableTrack;
  audio?: AttachableTrack;
}

interface ParticipantLike {
  identity?: string;
  sid?: string;
  name?: string;
  metadata?: string;
  isSpeaking?: boolean;
  isMicrophoneEnabled?: boolean;
  isCameraEnabled?: boolean;
  isScreenShareEnabled?: boolean;
}

interface PausablePublication {
  source?: string;
  setSubscribed?: (subscribed: boolean) => void;
}

function identityOf(participant: ParticipantLike | undefined): string {
  if (!participant) return '';
  return participant.identity ?? participant.sid ?? '';
}

function roleOf(metadata: string | undefined): string {
  if (!metadata) return '';
  try {
    const parsed = JSON.parse(metadata) as { role?: unknown };
    return typeof parsed.role === 'string' ? parsed.role : '';
  } catch {
    return '';
  }
}

function isTeacher(metadata: string | undefined): boolean {
  const role = roleOf(metadata);
  return role === 'lead' || role === 'co_teacher';
}

function mapConnectionState(state: string): MediaConnectionState {
  if (state === 'connected') return 'connected';
  if (state === 'connecting') return 'connecting';
  if (state === 'reconnecting' || state === 'signalReconnecting') return 'reconnecting';
  return 'disconnected';
}

function mapConnectionQuality(quality: unknown): MediaQualityLevel {
  const value = String(quality);
  if (value === 'excellent') return 'excellent';
  if (value === 'good') return 'good';
  if (value === 'poor') return 'poor';
  if (value === 'lost') return 'lost';
  return 'unknown';
}

function qualityForConnection(connection: MediaConnectionState): MediaQualityLevel {
  if (connection === 'connected') return 'good';
  if (connection === 'reconnecting') return 'poor';
  if (connection === 'disconnected') return 'lost';
  return 'unknown';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function deviceInputKind(kind: MediaDeviceKind): 'videoinput' | 'audioinput' | 'audiooutput' {
  if (kind === 'camera') return 'videoinput';
  if (kind === 'microphone') return 'audioinput';
  return 'audiooutput';
}

function deviceLabel(kind: MediaDeviceKind): string {
  if (kind === 'camera') return '攝影機';
  if (kind === 'microphone') return '麥克風';
  return '喇叭';
}

function iterableValues<T>(collection: unknown): T[] {
  if (!collection) return [];
  if (collection instanceof Map) return [...collection.values()] as T[];
  if (Array.isArray(collection)) return collection as T[];
  const iterable = collection as { [Symbol.iterator]?: unknown };
  if (typeof iterable[Symbol.iterator] === 'function') {
    return [...(collection as Iterable<T>)];
  }
  return [];
}

function publicationsOf(participant: unknown): PausablePublication[] {
  const view = participant as {
    trackPublications?: unknown;
    videoTrackPublications?: unknown;
  };
  const seen = new Set<PausablePublication>();
  const result: PausablePublication[] = [];
  for (const collection of [view.trackPublications, view.videoTrackPublications]) {
    for (const publication of iterableValues<PausablePublication>(collection)) {
      if (!publication || seen.has(publication)) continue;
      seen.add(publication);
      result.push(publication);
    }
  }
  return result;
}

/**
 * LiveKit 媒體傳輸適配器。
 *
 * 這是全前端唯一允許直接 import livekit-client 的檔案；其他元件只能透過
 * ClassroomMediaPort 與 MediaTransportSnapshot 使用媒體能力。
 */
export class LiveKitMediaAdapter implements ClassroomMediaPort {
  private room: Room | null = null;
  private lastJoinOptions: MediaJoinOptions | null = null;
  private manualDegradeLock = false;
  private degradeTimer: ReturnType<typeof setTimeout> | null = null;
  private recoverTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pausedCameraPublications = new Set<PausablePublication>();
  private readonly tracks = new Map<string, TrackBundle>();
  private readonly listeners = new Set<(snapshot: MediaTransportSnapshot) => void>();
  private state: MediaTransportSnapshot = {
    stage: 'idle',
    connection: 'connecting',
    canPublish: false,
    micEnabled: false,
    cameraEnabled: false,
    screenSharing: false,
    teacherPresence: 'absent',
    participants: [],
    devices: EMPTY_DEVICE_INVENTORY,
    activeDevices: {},
    quality: 'unknown',
    degradeMode: 'normal',
    receiveVideo: true,
    turnTlsEnabled: false,
    error: null,
    screenShareSupported: supportsScreenShare(),
  };

  subscribe(listener: (snapshot: MediaTransportSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): MediaTransportSnapshot {
    return {
      ...this.state,
      participants: [...this.state.participants],
      devices: {
        cameras: [...this.state.devices.cameras],
        microphones: [...this.state.devices.microphones],
        speakers: [...this.state.devices.speakers],
      },
      activeDevices: { ...this.state.activeDevices },
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private createRoom(options: MediaJoinOptions): Room {
    const relayOnly = options.fallbackTransports?.includes('relay_only') ?? false;
    return new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      publishDefaults: {
        red: true,
        dtx: true,
        simulcast: true,
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360, VideoPresets.h720],
        screenShareSimulcastLayers: [VideoPresets.h720, VideoPresets.h1080],
      },
      ...(relayOnly ? { rtcConfig: { iceTransportPolicy: 'relay' } } : {}),
    });
  }

  async connect(options: MediaJoinOptions): Promise<void> {
    const wasJoined = this.state.stage === 'joined';
    this.lastJoinOptions = { ...options };
    this.setError(null);
    this.state.degradeMode = options.degradeMode ?? this.state.degradeMode;
    this.state.receiveVideo = options.receiveVideo ?? true;
    this.state.turnTlsEnabled = options.turnTlsEnabled ?? false;
    this.state.connection = 'connecting';
    this.state.quality = 'unknown';
    this.clearQualityTimers();
    this.emit();
    const room = this.createRoom(options);
    this.room = room;
    this.wireRoom(room);
    try {
      await room.connect(options.url, options.token);
      this.state.canPublish = options.canPublish;
      this.state.stage = 'joined';
      this.state.connection = 'connected';
      this.state.quality = qualityForConnection('connected');
      this.tracks.clear();
      this.syncParticipants();
      this.syncTeacherPresence();
      this.applyRemoteVideoPolicy();
      this.emit();
      if (options.canPublish) {
        await room.localParticipant.setMicrophoneEnabled(options.micEnabled ?? false);
        await room.localParticipant.setCameraEnabled(options.cameraEnabled ?? true);
      }
      if (options.cameraDeviceId) await this.applyJoinDevice('camera', options.cameraDeviceId);
      if (options.microphoneDeviceId) await this.applyJoinDevice('microphone', options.microphoneDeviceId);
      if (options.speakerDeviceId) await this.applyJoinDevice('speaker', options.speakerDeviceId);
      this.state.activeDevices = {
        cameraId: options.cameraDeviceId,
        microphoneId: options.microphoneDeviceId,
        speakerId: options.speakerDeviceId,
      };
      await this.refreshDevices();
      this.emit();
    } catch (cause) {
      this.setError(errorMessage(cause));
      const failedRoom = this.room;
      this.room = null;
      this.clearQualityTimers();
      this.pausedCameraPublications.clear();
      failedRoom?.disconnect();
      if (wasJoined) {
        this.state.connection = 'disconnected';
        this.state.quality = 'lost';
        this.state.participants = [];
        this.state.teacherPresence = 'absent';
        this.emit();
      } else {
        this.lastJoinOptions = null;
        this.resetRoomState();
        this.emit();
      }
      throw cause;
    }
  }

  async reconnect(overrides?: Partial<MediaJoinOptions>): Promise<void> {
    const base = this.lastJoinOptions;
    if (!base) throw new Error('尚未加入視訊，無法重新連線');
    const merged: MediaJoinOptions = { ...base };
    if (overrides) {
      for (const [key, value] of Object.entries(overrides)) {
        if (value !== undefined) {
          (merged as unknown as Record<string, unknown>)[key] = value;
        }
      }
    }
    await this.connect(merged);
  }

  disconnect(): void {
    const room = this.room;
    this.room = null;
    this.tracks.clear();
    this.clearQualityTimers();
    this.pausedCameraPublications.clear();
    this.lastJoinOptions = null;
    this.manualDegradeLock = false;
    if (room) room.disconnect();
    this.resetRoomState();
    this.emit();
  }

  dispose(): void {
    this.disconnect();
    this.listeners.clear();
  }

  async setMicrophoneEnabled(enabled: boolean): Promise<void> {
    const room = this.room;
    if (!room || !this.state.canPublish) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(enabled);
      this.state.micEnabled = enabled;
      this.emit();
    } catch (cause) {
      this.setError(errorMessage(cause));
      this.emit();
    }
  }

  async setCameraEnabled(enabled: boolean): Promise<void> {
    const room = this.room;
    if (!room || !this.state.canPublish) return;
    try {
      await room.localParticipant.setCameraEnabled(enabled);
      this.state.cameraEnabled = enabled;
      this.emit();
    } catch (cause) {
      this.setError(errorMessage(cause));
      this.emit();
    }
  }

  async setScreenShareEnabled(enabled: boolean): Promise<void> {
    const room = this.room;
    if (!room || !this.state.canPublish) return;
    try {
      await room.localParticipant.setScreenShareEnabled(enabled);
      this.state.screenSharing = enabled;
      this.emit();
    } catch (cause) {
      this.setError(errorMessage(cause));
      this.emit();
    }
  }

  async switchDevice(kind: MediaDeviceKind, deviceId: string): Promise<void> {
    const room = this.room;
    if (!room) return;
    try {
      await room.switchActiveDevice(deviceInputKind(kind), deviceId);
      if (kind === 'camera') this.state.activeDevices = { ...this.state.activeDevices, cameraId: deviceId };
      else if (kind === 'microphone') {
        this.state.activeDevices = { ...this.state.activeDevices, microphoneId: deviceId };
      } else {
        this.state.activeDevices = { ...this.state.activeDevices, speakerId: deviceId };
      }
      this.emit();
    } catch (cause) {
      this.setError(errorMessage(cause));
      this.emit();
    }
  }

  async refreshDevices(): Promise<void> {
    try {
      const devices = await listMediaDevices();
      this.state.devices = devices;
    } catch {
      this.state.devices = EMPTY_DEVICE_INVENTORY;
    }
    this.emit();
  }

  setDegradeMode(mode: MediaDegradeMode): void {
    this.manualDegradeLock = mode === 'audio_priority';
    this.clearQualityTimers();
    this.applyDegradeMode(mode);
    this.emit();
  }

  private clearDegradeTimer(): void {
    if (this.degradeTimer) {
      clearTimeout(this.degradeTimer);
      this.degradeTimer = null;
    }
  }

  private clearRecoverTimer(): void {
    if (this.recoverTimer) {
      clearTimeout(this.recoverTimer);
      this.recoverTimer = null;
    }
  }

  private clearQualityTimers(): void {
    this.clearDegradeTimer();
    this.clearRecoverTimer();
  }

  private suspendRemoteCameras(): void {
    const room = this.room;
    if (!room) return;
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of publicationsOf(participant)) {
        if (publication.source !== Track.Source.Camera) continue;
        if (typeof publication.setSubscribed !== 'function') continue;
        publication.setSubscribed(false);
        this.pausedCameraPublications.add(publication);
      }
    }
  }

  private resumeRemoteCameras(): void {
    for (const publication of this.pausedCameraPublications) {
      publication.setSubscribed?.(true);
    }
    this.pausedCameraPublications.clear();
  }

  private applyRemoteVideoPolicy(): void {
    if (this.state.degradeMode === 'audio_priority' || !this.state.receiveVideo) {
      this.suspendRemoteCameras();
    } else {
      this.resumeRemoteCameras();
    }
  }

  private applyDegradeMode(mode: MediaDegradeMode): void {
    this.state.degradeMode = mode;
    this.applyRemoteVideoPolicy();
  }

  private handleConnectionQuality(quality: unknown, participant?: unknown): void {
    const room = this.room;
    if (!room) return;
    const localIdentity = identityOf(room.localParticipant as unknown as ParticipantLike);
    const participantIdentity = identityOf(participant as ParticipantLike | undefined);
    if (
      participant &&
      participant !== room.localParticipant &&
      participantIdentity &&
      localIdentity &&
      participantIdentity !== localIdentity
    ) {
      return;
    }
    const next = mapConnectionQuality(quality);
    this.state.quality = next;
    if (next === 'poor' || next === 'lost') {
      this.clearRecoverTimer();
      if (this.state.degradeMode === 'normal' && !this.manualDegradeLock && !this.degradeTimer) {
        this.degradeTimer = setTimeout(() => {
          this.degradeTimer = null;
          if (
            this.state.degradeMode === 'normal' &&
            !this.manualDegradeLock &&
            (this.state.quality === 'poor' || this.state.quality === 'lost')
          ) {
            this.applyDegradeMode('audio_priority');
            this.emit();
          }
        }, DEGRADE_AFTER_MS);
      }
    } else if (next === 'good' || next === 'excellent') {
      this.clearDegradeTimer();
      if (
        this.state.degradeMode === 'audio_priority' &&
        !this.manualDegradeLock &&
        !this.recoverTimer
      ) {
        this.recoverTimer = setTimeout(() => {
          this.recoverTimer = null;
          if (
            this.state.degradeMode === 'audio_priority' &&
            !this.manualDegradeLock &&
            (this.state.quality === 'good' || this.state.quality === 'excellent')
          ) {
            this.applyDegradeMode('normal');
            this.emit();
          }
        }, RECOVER_AFTER_MS);
      }
    } else {
      this.clearQualityTimers();
    }
    this.emit();
  }

  private async applyJoinDevice(kind: MediaDeviceKind, deviceId: string): Promise<void> {
    const room = this.room;
    if (!room) return;
    try {
      await room.switchActiveDevice(deviceInputKind(kind), deviceId);
    } catch (cause) {
      console.warn(`[課堂視訊] 無法切換${deviceLabel(kind)}：${errorMessage(cause)}`);
    }
  }

  private setError(error: string | null): void {
    this.state.error = error;
  }

  private resetRoomState(): void {
    this.state = {
      ...this.state,
      stage: 'idle',
      connection: 'disconnected',
      canPublish: false,
      teacherPresence: 'absent',
      micEnabled: false,
      cameraEnabled: false,
      screenSharing: false,
      participants: [],
      activeDevices: {},
      quality: 'lost',
      degradeMode: 'normal',
    };
  }

  private syncTeacherPresence(): void {
    const room = this.room;
    if (!room) {
      this.state.teacherPresence = 'absent';
      return;
    }
    this.state.teacherPresence = teacherMediaPresence(
      room.remoteParticipants.values() as Iterable<{
        metadata?: string;
        isCameraEnabled?: boolean;
        isMicrophoneEnabled?: boolean;
      }>,
    );
  }

  private syncParticipants(): void {
    const room = this.room;
    if (!room) return;
    const participantConnection = this.state.connection;
    const next: MediaParticipantView[] = [];
    const local = room.localParticipant as unknown as ParticipantLike;
    const localIdentity = identityOf(local);
    const localBundle = this.tracks.get(localIdentity);
    next.push({
      identity: localIdentity,
      name: local.name?.trim() || '我',
      role: roleOf(local.metadata),
      isLocal: true,
      isTeacher: isTeacher(local.metadata),
      isSpeaking: Boolean(local.isSpeaking),
      micEnabled: Boolean(local.isMicrophoneEnabled),
      cameraEnabled: Boolean(local.isCameraEnabled),
      screenSharing: Boolean(local.isScreenShareEnabled),
      cameraTrack: localBundle?.camera,
      screenTrack: localBundle?.screen,
      connection: participantConnection,
    });
    for (const participant of room.remoteParticipants.values()) {
      const view = participant as unknown as ParticipantLike;
      const identity = identityOf(view);
      const bundle = this.tracks.get(identity);
      next.push({
        identity,
        name: view.name?.trim() || '參與者',
        role: roleOf(view.metadata),
        isLocal: false,
        isTeacher: isTeacher(view.metadata),
        isSpeaking: Boolean(view.isSpeaking),
        micEnabled: Boolean(view.isMicrophoneEnabled),
        cameraEnabled: Boolean(view.isCameraEnabled),
        screenSharing: Boolean(view.isScreenShareEnabled),
        cameraTrack: bundle?.camera,
        screenTrack: bundle?.screen,
        audioTrack: bundle?.audio,
        connection: participantConnection,
      });
    }
    this.state.participants = next;
    this.emit();
  }

  private async applyPublishPermission(allowed: boolean): Promise<void> {
    const room = this.room;
    if (!room) return;
    if (allowed) {
      this.state.canPublish = true;
      this.emit();
      return;
    }
    this.state.canPublish = false;
    try {
      await room.localParticipant.setMicrophoneEnabled(false);
      await room.localParticipant.setCameraEnabled(false);
      if (room.localParticipant.getTrackPublication(Track.Source.ScreenShare)) {
        await room.localParticipant.setScreenShareEnabled(false);
      }
    } catch (cause) {
      this.setError(errorMessage(cause));
    }
    this.state.micEnabled = false;
    this.state.cameraEnabled = false;
    this.state.screenSharing = false;
    const identity = identityOf(room.localParticipant as unknown as ParticipantLike);
    const bundle = this.tracks.get(identity);
    if (bundle) {
      delete bundle.camera;
      delete bundle.screen;
      this.tracks.set(identity, bundle);
    }
    this.syncParticipants();
    this.emit();
  }

  private wireRoom(room: Room): void {
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      const identity = identityOf(participant as unknown as ParticipantLike);
      if (
        track.kind === Track.Kind.Video &&
        track.source !== Track.Source.ScreenShare &&
        (this.state.degradeMode === 'audio_priority' || !this.state.receiveVideo)
      ) {
        const pausable = publication as unknown as PausablePublication | undefined;
        pausable?.setSubscribed?.(false);
        if (pausable) this.pausedCameraPublications.add(pausable);
        return;
      }
      const bundle = this.tracks.get(identity) ?? {};
      if (track.kind === Track.Kind.Video) {
        if (track.source === Track.Source.ScreenShare) bundle.screen = track;
        else bundle.camera = track;
      } else if (track.kind === Track.Kind.Audio) {
        bundle.audio = track;
      }
      this.tracks.set(identity, bundle);
      this.syncParticipants();
      this.syncTeacherPresence();
      this.emit();
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      const identity = identityOf(participant as unknown as ParticipantLike);
      const bundle = this.tracks.get(identity);
      if (!bundle) return;
      if (track.kind === Track.Kind.Video) {
        if (track.source === Track.Source.ScreenShare) delete bundle.screen;
        else delete bundle.camera;
      } else if (track.kind === Track.Kind.Audio) {
        delete bundle.audio;
      }
      this.tracks.set(identity, bundle);
      this.syncParticipants();
      this.emit();
    });
    room.on(RoomEvent.ParticipantConnected, () => {
      this.syncParticipants();
      this.syncTeacherPresence();
      this.applyRemoteVideoPolicy();
      this.emit();
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      this.tracks.delete(identityOf(participant as unknown as ParticipantLike));
      this.syncParticipants();
      this.syncTeacherPresence();
      this.emit();
    });
    room.on(RoomEvent.ActiveSpeakersChanged, () => this.syncParticipants());
    room.on(RoomEvent.TrackMuted, () => this.syncParticipants());
    room.on(RoomEvent.TrackUnmuted, () => this.syncParticipants());
    room.on(RoomEvent.TrackPublished, () => {
      if (this.state.degradeMode === 'audio_priority' || !this.state.receiveVideo) {
        this.applyRemoteVideoPolicy();
      }
    });
    room.on(RoomEvent.ParticipantPermissionsChanged, (_prevPermissions, participant) => {
      if (participant !== room.localParticipant) return;
      void this.applyPublishPermission(Boolean(room.localParticipant.permissions?.canPublish));
    });
    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      const identity = identityOf(room.localParticipant as unknown as ParticipantLike);
      const bundle = this.tracks.get(identity) ?? {};
      if (publication.source === Track.Source.Microphone) {
        bundle.audio = publication.audioTrack;
        this.state.micEnabled = true;
      } else if (publication.source === Track.Source.Camera) {
        bundle.camera = publication.videoTrack;
        this.state.cameraEnabled = true;
      } else if (publication.source === Track.Source.ScreenShare) {
        bundle.screen = publication.videoTrack;
        this.state.screenSharing = true;
      }
      this.tracks.set(identity, bundle);
      this.syncParticipants();
      this.emit();
    });
    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      const identity = identityOf(room.localParticipant as unknown as ParticipantLike);
      const bundle = this.tracks.get(identity);
      if (!bundle) return;
      if (publication.source === Track.Source.Microphone) {
        delete bundle.audio;
        this.state.micEnabled = false;
      } else if (publication.source === Track.Source.Camera) {
        delete bundle.camera;
        this.state.cameraEnabled = false;
      } else if (publication.source === Track.Source.ScreenShare) {
        delete bundle.screen;
        this.state.screenSharing = false;
      }
      this.tracks.set(identity, bundle);
      this.syncParticipants();
      this.emit();
    });
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      const next = mapConnectionState(String(state));
      this.state.connection = next;
      this.state.quality =
        next === 'connected'
          ? this.state.quality === 'unknown' || this.state.quality === 'lost'
            ? 'good'
            : this.state.quality
          : qualityForConnection(next);
      this.syncParticipants();
      this.emit();
    });
    room.on(RoomEvent.Reconnecting, () => {
      this.state.connection = 'reconnecting';
      this.state.quality = 'poor';
      this.syncParticipants();
      this.emit();
    });
    room.on(RoomEvent.Reconnected, () => {
      this.state.connection = 'connected';
      this.state.quality = 'good';
      this.syncParticipants();
      this.emit();
    });
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      this.handleConnectionQuality(quality, participant);
    });
    room.on(RoomEvent.MediaDevicesChanged, () => {
      void this.refreshDevices();
    });
    room.on(RoomEvent.Disconnected, () => {
      if (this.room !== room) return;
      this.room = null;
      this.tracks.clear();
      this.clearQualityTimers();
      this.pausedCameraPublications.clear();
      this.state.connection = 'disconnected';
      this.state.quality = 'lost';
      this.state.participants = [];
      this.state.teacherPresence = 'absent';
      this.emit();
    });
  }
}
