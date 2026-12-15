import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { Video } from 'lucide-react';
import { Room, RoomEvent, Track } from 'livekit-client';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import {
  teacherMediaPresence,
  viewerMediaStatusText,
  type TeacherMediaPresence,
} from './media-room-status.js';
import { AppIcon } from './AppIcon.js';
import { MediaControlBar, type SpeakingState } from './media/MediaControlBar.js';
import { MediaStage } from './media/MediaStage.js';
import { PreJoinLobby, type PreJoinOptions } from './media/PreJoinLobby.js';
import {
  EMPTY_DEVICE_INVENTORY,
  listMediaDevices,
  supportsScreenShare,
  type MediaDeviceInventory,
  type MediaDeviceKind,
} from './media/media-devices.js';
import type { MediaLayout, MediaView } from './media/media-layout.js';
import {
  MEDIA_CONNECTION_LABELS,
  type AttachableTrack,
  type MediaConnectionState,
  type MediaParticipantView,
} from './media/media-participant.js';

/** 視訊狀態：未加入 → 已加入（版面切換不會改變這個狀態）。 */
export type MediaStage = 'idle' | 'joined';

/** 回報給外層的視訊狀態（教師端的版面控制與錄影快捷會用到）。 */
export interface MediaRoomStatus {
  stage: MediaStage;
  canPublish: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  teacherPresence: TeacherMediaPresence;
  participantCount: number;
  layout: MediaLayout;
  statusText: string;
  error: string | null;
}

export interface MediaRoomPanelProps {
  sessionId: string;
  sessionStatus: string;
  sessionToken?: string;
  /** 學生旁聽時的開麥申請流程；提供後會在視訊畫面顯示「申請開麥發言」。 */
  onRequestSpeaking?: () => void;
  /** 是否已取得發言權 */
  speakingAllowed?: boolean;
  /** 是否已送出發言請求 */
  speakingRequested?: boolean;
  /** 版面模式（並排教學／浮動小窗／全螢幕）；由外層控制，切換不會重連。 */
  layout?: MediaLayout;
  /** 切換版面模式。 */
  onLayoutChange?: (layout: MediaLayout) => void;
  /** 視訊狀態改變時通知外層。 */
  onStatusChange?: (status: MediaRoomStatus) => void;
  /** 視訊 stage 狀態改變時通知外層，讓教師切到其他分區時仍能看到進行中提示。 */
  onStageChange?: (stage: MediaStage) => void;
  /**
   * 通知外層目前實際可不可以發言。
   * null 代表尚未加入視訊、還不知道 LiveKit 權限。
   */
  onSpeakingAllowedChange?: (allowed: boolean | null) => void;
  /** 教師端的錄影快捷狀態（由錄影面板回報）。 */
  recording?: { active: boolean; startedAt: number | null } | null;
  /** 點擊錄影快捷鈕時切到錄影分頁。 */
  onOpenRecording?: () => void;
  /** 隱藏內建底部控制列（由線上教室 Meet Dock 接手） */
  hideControlBar?: boolean;
  /** 暴露視訊控制給外部 Dock 使用 */
  controlsRef?: { current: MediaRoomControls | null };
}

export interface MediaRoomControls {
  openLobby: () => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  leave: () => void;
}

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

/**
 * 課堂視訊：加入前先預檢（裝置、麥克風、攝影機），加入後提供
 * 並排教學／浮動小窗／全螢幕三種版面與 Meet 風格的底部控制列。
 *
 * 同一個頁面只會有一個 Room 實例：切換版面只換 class，不會重連。
 */
export function MediaRoomPanel({
  sessionId,
  sessionStatus,
  sessionToken,
  onRequestSpeaking,
  speakingAllowed = false,
  speakingRequested = false,
  layout = 'side-by-side',
  onLayoutChange,
  onStatusChange,
  onStageChange,
  onSpeakingAllowedChange,
  recording = null,
  onOpenRecording,
  hideControlBar = false,
  controlsRef,
}: MediaRoomPanelProps) {
  const toast = useToast();
  const roomRef = useRef<Room | null>(null);
  const tracksRef = useRef(new Map<string, TrackBundle>());
  const tokenRef = useRef<{ url: string; token: string; canPublish: boolean } | null>(null);
  const statusCallbackRef = useRef(onStatusChange);
  statusCallbackRef.current = onStatusChange;

  const [stage, setStage] = useState<MediaStage>('idle');
  const [busy, setBusy] = useState(false);
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyCanPublish, setLobbyCanPublish] = useState(true);
  const [canPublish, setCanPublish] = useState(false);
  const [teacherPresence, setTeacherPresence] =
    useState<TeacherMediaPresence>('absent');
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [connection, setConnection] = useState<MediaConnectionState>('connecting');
  const connectionRef = useRef<MediaConnectionState>('connecting');
  const [participants, setParticipants] = useState<MediaParticipantView[]>([]);
  const [view, setView] = useState<MediaView>('speaker');
  const [devices, setDevices] = useState<MediaDeviceInventory>(EMPTY_DEVICE_INVENTORY);
  const [activeDevices, setActiveDevices] = useState<{
    cameraId?: string;
    microphoneId?: string;
    speakerId?: string;
  }>({});
  const [error, setError] = useState<string | null>(null);
  /** 底部控制列的高度（浮動小窗要避開它）。 */
  const [controlBarHeight, setControlBarHeight] = useState(72);
  const screenShareSupported = supportsScreenShare();

  useEffect(() => {
    onStageChange?.(stage);
  }, [onStageChange, stage]);

  // 真正可以發言 = 教師已授權，而且 LiveKit 權限也允許發布。
  const speakingGranted = speakingAllowed && canPublish;

  useEffect(() => {
    if (!onSpeakingAllowedChange) return;
    if (stage === 'idle') {
      onSpeakingAllowedChange(null);
      return;
    }
    onSpeakingAllowedChange(speakingGranted);
  }, [onSpeakingAllowedChange, stage, speakingGranted]);

  useEffect(() => {
    return () => {
      roomRef.current?.disconnect();
      roomRef.current = null;
    };
  }, []);

  // 課堂結束時自動離開視訊房間，避免留下無用的連線與畫面。
  useEffect(() => {
    if (sessionStatus !== 'ended') return;
    const room = roomRef.current;
    if (!room) return;
    room.disconnect();
    roomRef.current = null;
    setStage('idle');
    setCanPublish(false);
    setTeacherPresence('absent');
    setMicEnabled(false);
    setCameraEnabled(false);
    setScreenSharing(false);
    setParticipants([]);
    tracksRef.current.clear();
  }, [sessionStatus]);

  const syncTeacherPresence = useCallback((room: Room) => {
    setTeacherPresence(teacherMediaPresence(room.remoteParticipants.values()));
  }, []);

  /** 依房間內的參與者與 track 重新整理參與者清單。 */
  const syncParticipants = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    const participantConnection = connectionRef.current;
    const next: MediaParticipantView[] = [];
    const local = room.localParticipant as unknown as ParticipantLike;
    const localIdentity = identityOf(local);
    const localBundle = tracksRef.current.get(localIdentity);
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
      const bundle = tracksRef.current.get(identity);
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
    setParticipants(next);
  }, []);

  const connected = stage === 'joined';

  const statusText = !connected
    ? '加入後會等待老師上線；老師發布攝影機／麥克風時會自動顯示。'
    : canPublish
      ? micEnabled && cameraEnabled
        ? '已發布攝影機與麥克風；錄影會錄下這個房間。'
        : cameraEnabled
          ? '已發布攝影機；麥克風關閉。'
          : micEnabled
            ? '已發布麥克風；攝影機關閉。'
            : '你已取得開麥權限，可以自己開啟麥克風或攝影機。'
      : viewerMediaStatusText(teacherPresence);

  useEffect(() => {
    statusCallbackRef.current?.({
      stage,
      canPublish,
      micEnabled,
      cameraEnabled,
      screenSharing,
      teacherPresence,
      participantCount: participants.length,
      layout,
      statusText,
      error,
    });
  }, [
    stage,
    canPublish,
    micEnabled,
    cameraEnabled,
    screenSharing,
    teacherPresence,
    participants.length,
    layout,
    statusText,
    error,
  ]);

  /**
   * 教師授權／撤銷發言權後，LiveKit 會更新本機的發布權限。
   * 撤銷則同步關閉本機麥克風、攝影機與螢幕分享。
   */
  async function applyPublishPermission(allowed: boolean) {
    const room = roomRef.current;
    if (!room) return;
    if (allowed) {
      setCanPublish(true);
      return;
    }
    setCanPublish(false);
    try {
      await room.localParticipant.setMicrophoneEnabled(false);
      await room.localParticipant.setCameraEnabled(false);
      // 用房間裡的即時狀態判斷，避免事件處理器抓到舊的 state。
      if (room.localParticipant.getTrackPublication(Track.Source.ScreenShare)) {
        await room.localParticipant.setScreenShareEnabled(false);
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
    setMicEnabled(false);
    setCameraEnabled(false);
    setScreenSharing(false);
    const identity = identityOf(room.localParticipant as unknown as ParticipantLike);
    const bundle = tracksRef.current.get(identity);
    if (bundle) {
      delete bundle.camera;
      delete bundle.screen;
      tracksRef.current.set(identity, bundle);
    }
    syncParticipants();
  }

  function wireRoom(room: Room) {
    room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
      const identity = identityOf(participant as unknown as ParticipantLike);
      const bundle = tracksRef.current.get(identity) ?? {};
      if (track.kind === Track.Kind.Video) {
        if (track.source === Track.Source.ScreenShare) {
          bundle.screen = track;
        } else {
          bundle.camera = track;
        }
      } else if (track.kind === Track.Kind.Audio) {
        bundle.audio = track;
      }
      tracksRef.current.set(identity, bundle);
      syncParticipants();
      syncTeacherPresence(room);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      const identity = identityOf(participant as unknown as ParticipantLike);
      const bundle = tracksRef.current.get(identity);
      if (!bundle) return;
      if (track.kind === Track.Kind.Video) {
        if (track.source === Track.Source.ScreenShare) {
          delete bundle.screen;
        } else {
          delete bundle.camera;
        }
      } else if (track.kind === Track.Kind.Audio) {
        delete bundle.audio;
      }
      tracksRef.current.set(identity, bundle);
      syncParticipants();
    });
    room.on(RoomEvent.ParticipantConnected, () => {
      syncParticipants();
      syncTeacherPresence(room);
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      // 只移除離線者自己的畫面，其他學生的影像要保留。
      tracksRef.current.delete(identityOf(participant as unknown as ParticipantLike));
      syncParticipants();
      syncTeacherPresence(room);
    });
    room.on(RoomEvent.ActiveSpeakersChanged, () => syncParticipants());
    room.on(RoomEvent.TrackMuted, () => syncParticipants());
    room.on(RoomEvent.TrackUnmuted, () => syncParticipants());
    room.on(RoomEvent.ParticipantPermissionsChanged, (_prevPermissions, participant) => {
      if (participant !== room.localParticipant) return;
      void applyPublishPermission(Boolean(room.localParticipant.permissions?.canPublish));
    });
    room.on(RoomEvent.LocalTrackPublished, (publication) => {
      const identity = identityOf(room.localParticipant as unknown as ParticipantLike);
      const bundle = tracksRef.current.get(identity) ?? {};
      if (publication.source === Track.Source.Microphone) {
        bundle.audio = publication.audioTrack;
        setMicEnabled(true);
      } else if (publication.source === Track.Source.Camera) {
        bundle.camera = publication.videoTrack;
        setCameraEnabled(true);
      } else if (publication.source === Track.Source.ScreenShare) {
        bundle.screen = publication.videoTrack;
        setScreenSharing(true);
      }
      tracksRef.current.set(identity, bundle);
      syncParticipants();
    });
    room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
      const identity = identityOf(room.localParticipant as unknown as ParticipantLike);
      const bundle = tracksRef.current.get(identity);
      if (!bundle) return;
      if (publication.source === Track.Source.Microphone) {
        delete bundle.audio;
        setMicEnabled(false);
      } else if (publication.source === Track.Source.Camera) {
        delete bundle.camera;
        setCameraEnabled(false);
      } else if (publication.source === Track.Source.ScreenShare) {
        delete bundle.screen;
        setScreenSharing(false);
      }
      tracksRef.current.set(identity, bundle);
      syncParticipants();
    });
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      const next = mapConnectionState(String(state));
      connectionRef.current = next;
      setConnection(next);
      syncParticipants();
    });
    room.on(RoomEvent.MediaDevicesChanged, () => {
      void refreshDevices();
    });
    room.on(RoomEvent.Disconnected, () => {
      resetRoomState();
    });
  }

  function resetRoomState() {
    roomRef.current = null;
    tokenRef.current = null;
    tracksRef.current.clear();
    setStage('idle');
    setCanPublish(false);
    setTeacherPresence('absent');
    setMicEnabled(false);
    setCameraEnabled(false);
    setScreenSharing(false);
    setConnection('disconnected');
    setParticipants([]);
    setActiveDevices({});
  }

  async function refreshDevices() {
    try {
      setDevices(await listMediaDevices());
    } catch {
      setDevices(EMPTY_DEVICE_INVENTORY);
    }
  }

  async function requestToken() {
    const token = getToken();
    if (!token && !sessionToken) {
      throw new Error('請先登入或重新進入課堂。');
    }
    const issued = await apiClient.getLiveKitToken(sessionId, token, sessionToken);
    return {
      url: issued.url,
      token: issued.token,
      canPublish: issued.canPublish,
    };
  }

  /** 按「加入視訊」：先取得權杖知道能不能發布，再開預檢區。 */
  async function openLobby() {
    setBusy(true);
    setError(null);
    try {
      const issued = await requestToken();
      tokenRef.current = issued;
      setLobbyCanPublish(issued.canPublish);
      setLobbyOpen(true);
    } catch (cause) {
      setError(getErrorMessage(cause));
      toast.show({
        title: '無法開啟加入視訊',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  async function join(options?: PreJoinOptions) {
    setBusy(true);
    setError(null);
    try {
      const issued = tokenRef.current ?? (await requestToken());
      tokenRef.current = issued;
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      wireRoom(room);
      await room.connect(issued.url, issued.token);
      setCanPublish(issued.canPublish);
      setStage('joined');
      setConnection('connected');
      tracksRef.current.clear();
      syncParticipants();
      syncTeacherPresence(room);
      if (issued.canPublish) {
        await room.localParticipant.setMicrophoneEnabled(options?.micEnabled ?? false);
        await room.localParticipant.setCameraEnabled(options?.cameraEnabled ?? true);
      }
      // 切換裝置失敗（例如瀏覽器不支援 setSinkId）不能讓整次加入失敗，
      // 房間照常加入，改用預設裝置即可。
      if (options?.cameraDeviceId) {
        await switchDevice('videoinput', options.cameraDeviceId);
      }
      if (options?.microphoneDeviceId) {
        await switchDevice('audioinput', options.microphoneDeviceId);
      }
      if (options?.speakerDeviceId) {
        await switchDevice('audiooutput', options.speakerDeviceId);
      }
      setActiveDevices({
        cameraId: options?.cameraDeviceId,
        microphoneId: options?.microphoneDeviceId,
        speakerId: options?.speakerDeviceId,
      });
      setLobbyOpen(false);
      await refreshDevices();
    } catch (cause) {
      setError(getErrorMessage(cause));
      toast.show({
        title: '無法加入視訊',
        description: getErrorMessage(cause),
        variant: 'error',
      });
      roomRef.current?.disconnect();
      roomRef.current = null;
      resetRoomState();
      // 預覽 track 已在 PreJoinLobby 的 join() 停掉；關閉預檢區讓使用者重新開啟。
      setLobbyOpen(false);
    } finally {
      setBusy(false);
    }
  }

  function leave() {
    roomRef.current?.disconnect();
    roomRef.current = null;
    resetRoomState();
  }

  useEffect(() => {
    if (!controlsRef) return;
    controlsRef.current = {
      openLobby,
      toggleMic: toggleMicrophone,
      toggleCamera: toggleCamera,
      toggleScreenShare: toggleScreenShare,
      leave,
    };
    return () => {
      controlsRef.current = null;
    };
  });

  async function toggleMicrophone() {
    const room = roomRef.current;
    if (!room || !canPublish) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  async function toggleCamera() {
    const room = roomRef.current;
    if (!room || !canPublish) return;
    const next = !cameraEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCameraEnabled(next);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  async function toggleScreenShare() {
    const room = roomRef.current;
    if (!room || !canPublish) return;
    try {
      await room.localParticipant.setScreenShareEnabled(!screenSharing);
      setScreenSharing(!screenSharing);
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  /**
   * 進房時套用使用者選好的裝置。
   * 個別 try/catch：不支援的裝置（例如沒有 setSinkId 的瀏覽器）只記錄 warning，
   * 不影響加入房間。
   */
  async function switchDevice(
    kind: 'videoinput' | 'audioinput' | 'audiooutput',
    deviceId: string,
  ) {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.switchActiveDevice(kind, deviceId);
    } catch (cause) {
      console.warn(
        `[課堂視訊] 無法切換${kind === 'videoinput' ? '攝影機' : kind === 'audioinput' ? '麥克風' : '喇叭'}：${getErrorMessage(cause)}`,
      );
    }
  }

  /** 進房後切換裝置：交給 livekit-client 的 switchActiveDevice。 */
  async function changeDevice(kind: MediaDeviceKind, deviceId: string) {
    const room = roomRef.current;
    if (!room) return;
    try {
      if (kind === 'camera') {
        await room.switchActiveDevice('videoinput', deviceId);
        setActiveDevices((prev) => ({ ...prev, cameraId: deviceId }));
        return;
      }
      if (kind === 'microphone') {
        await room.switchActiveDevice('audioinput', deviceId);
        setActiveDevices((prev) => ({ ...prev, microphoneId: deviceId }));
        return;
      }
      await room.switchActiveDevice('audiooutput', deviceId);
      setActiveDevices((prev) => ({ ...prev, speakerId: deviceId }));
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
  }

  const speakingState: SpeakingState = speakingGranted
    ? 'granted'
    : speakingRequested
      ? 'requested'
      : 'none';

  if (sessionStatus === 'ended') {
    return (
      <GlassPanel className="rounded-2xl p-4">
        <h2 className="text-lg font-bold">課堂視訊畫面</h2>
        <p className="mt-2 text-sm text-text-secondary">課堂已結束，視訊房間已關閉。</p>
      </GlassPanel>
    );
  }

  return (
    <div
      className="grid gap-2"
      style={
        {
          '--media-control-bar-height': `${controlBarHeight}px`,
        } as React.CSSProperties
      }
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2"
        role="status"
        aria-live="polite"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold">課堂視訊</h2>
            {stage === 'joined' ? (
              <span className="rounded-full bg-surface-panel px-2 py-1 text-xs font-semibold text-text-secondary">
                {MEDIA_CONNECTION_LABELS[connection]}
              </span>
            ) : null}
          </div>
          {lobbyOpen ? null : (
            <p className="text-sm text-text-secondary">{statusText}</p>
          )}
          {stage === 'joined' ? (
            <p className="text-xs text-text-secondary">
              離開視訊只會離開視訊房間，仍會留在這堂課，隨時可以重新加入。
            </p>
          ) : null}
        </div>
        {stage === 'idle' && !lobbyOpen ? (
          <Button className="min-h-12" disabled={busy} onClick={() => void openLobby()}>
            <AppIcon icon={Video} />
            {busy ? '開啟中…' : '加入視訊'}
          </Button>
        ) : null}
      </div>

      {error ? <p className="text-sm text-accent-warn">{error}</p> : null}

      {lobbyOpen ? (
        <PreJoinLobby
          canPublish={lobbyCanPublish}
          onCancel={() => setLobbyOpen(false)}
          onJoin={(options) => void join(options)}
          joining={busy}
        />
      ) : null}

      {stage === 'joined' ? (
        <>
          <MediaStage
            layout={layout}
            view={view}
            participants={participants}
            onExpand={() => onLayoutChange?.('fullscreen')}
          />
          {hideControlBar ? null : (
          <MediaControlBar
            micEnabled={micEnabled}
            cameraEnabled={cameraEnabled}
            screenSharing={screenSharing}
            canPublish={canPublish}
            speakingState={speakingState}
            onToggleMic={() => void toggleMicrophone()}
            onToggleCamera={() => void toggleCamera()}
            onToggleScreenShare={() => void toggleScreenShare()}
            onRequestSpeaking={onRequestSpeaking}
            onLeave={leave}
            layout={layout}
            onLayoutChange={(next) => onLayoutChange?.(next)}
            view={view}
            onViewChange={setView}
            devices={devices}
            activeDevices={activeDevices}
            onDeviceChange={(kind, deviceId) => void changeDevice(kind, deviceId)}
            screenShareSupported={screenShareSupported}
            recording={recording}
            onOpenRecording={onOpenRecording}
            onHeightChange={setControlBarHeight}
          />
          )}
        </>
      ) : null}
    </div>
  );
}
