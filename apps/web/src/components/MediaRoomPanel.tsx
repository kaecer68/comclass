import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, PhoneOff, Video, VideoOff } from 'lucide-react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import {
  teacherMediaPresence,
  viewerMediaStatusText,
  type TeacherMediaPresence,
} from './media-room-status.js';
import { AppIcon } from './AppIcon.js';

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
  /** 視訊 stage 狀態改變時通知外層，讓教師切到其他分區時仍能看到進行中提示。 */
  onStageChange?: (stage: MediaStage) => void;
  /**
   * 通知外層目前實際可不可以發言。
   * null 代表尚未加入視訊、還不知道 LiveKit 權限。
   */
  onSpeakingAllowedChange?: (allowed: boolean | null) => void;
}

/** 視訊畫面狀態：未加入 → 專注 stage → 縮小回課堂 */
export type MediaStage = 'idle' | 'focused' | 'minimized';

/** 已掛載的遠端軌：記錄掛載者，才能在參與者離線時只移除該參與者自己的畫面。 */
interface MountedRemoteTrack {
  ownerKey: string;
  element: HTMLElement;
}

const LEAVE_HINT = '離開視訊後仍會留在這堂課，隨時可以重新加入。';

/**
 * 課堂視訊：加入後進入專注 stage（遠端主畫面＋自己的小窗），
 * 可隨時縮小回課堂並用媒體條重新放大。離開視訊不會離開課堂。
 */
export function MediaRoomPanel({
  sessionId,
  sessionStatus,
  sessionToken,
  onRequestSpeaking,
  speakingAllowed = false,
  speakingRequested = false,
  onStageChange,
  onSpeakingAllowedChange,
}: MediaRoomPanelProps) {
  const toast = useToast();
  const roomRef = useRef<Room | null>(null);
  const localRef = useRef<HTMLDivElement>(null);
  const remoteRef = useRef<HTMLDivElement>(null);
  /** 已掛載的遠端軌（key 為 track key），離線時只移除該參與者自己的元素。 */
  const remoteTracksRef = useRef(new Map<string, MountedRemoteTrack>());
  const stageRef = useRef<HTMLDivElement>(null);
  const leaveConfirmRef = useRef<HTMLButtonElement>(null);
  const [stage, setStage] = useState<MediaStage>('idle');
  const [joining, setJoining] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [teacherPresence, setTeacherPresence] =
    useState<TeacherMediaPresence>('absent');
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onStageChange?.(stage);
  }, [onStageChange, stage]);

  const connected = stage !== 'idle';

  // 真正可以發言 = 教師已授權，而且 LiveKit 權限也允許發布。
  // 兩者不同步時以按鈕實際能不能用為準，避免出現「已開啟發言權」但按鈕鎖死。
  const speakingGranted = speakingAllowed && canPublish;

  // 把「實際可不可以發言」回報給外層，讓頁面上的發言權狀態與按鈕保持一致。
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

  // 進入專注 stage 時把焦點交給 stage，離開時也能用 Escape 縮小回課堂。
  useEffect(() => {
    if (stage === 'focused') stageRef.current?.focus();
  }, [stage]);

  useEffect(() => {
    if (stage !== 'focused') return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setStage('minimized');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage]);

  useEffect(() => {
    if (!confirmingLeave) return;
    leaveConfirmRef.current?.focus();
  }, [confirmingLeave]);

  // 課堂結束時自動離開視訊房間，避免留下無用的連線與畫面。
  useEffect(() => {
    if (sessionStatus !== 'ended') return;
    if (!roomRef.current) return;
    roomRef.current.disconnect();
    roomRef.current = null;
    setStage('idle');
    setCanPublish(false);
    setTeacherPresence('absent');
    clearMediaElements();
  }, [sessionStatus]);

  function syncTeacherPresence(room: Room) {
    setTeacherPresence(teacherMediaPresence(room.remoteParticipants.values()));
  }

  /** 清掉所有已掛載的視訊／音訊元素，避免離線後留下殘影。 */
  function clearMediaElements() {
    localRef.current?.replaceChildren();
    remoteRef.current?.replaceChildren();
    remoteTracksRef.current.clear();
  }

  /** 記錄已掛載的遠端軌與它的主人，離線時才能只移除該參與者的畫面。 */
  function mountRemoteTrack(
    track: RemoteTrack,
    element: HTMLElement,
    participant?: { identity?: string },
  ) {
    const ownerKey = participant?.identity ?? '';
    const trackKey =
      track.sid ?? `${ownerKey}-${track.source}-${remoteTracksRef.current.size}`;
    remoteTracksRef.current.set(trackKey, { ownerKey, element });
  }

  /**
   * 某個參與者離線時只移除他自己的畫面。
   * 以前會直接清空整個遠端容器，導致其他學生的影像也一起消失。
   */
  function removeParticipantTracks(identity?: string) {
    if (!identity) return;
    for (const [key, mounted] of Array.from(remoteTracksRef.current.entries())) {
      if (mounted.ownerKey !== identity) continue;
      mounted.element.remove();
      remoteTracksRef.current.delete(key);
    }
  }

  /**
   * 教師授權／撤銷發言權後，LiveKit 會更新本機的發布權限。
   * 授權只解鎖按鈕，不自動開麥克風或攝影機；
   * 撤銷則同步關閉本機麥克風與攝影機，並清除本機預覽。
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
    } catch (cause) {
      setError(getErrorMessage(cause));
    }
    setMicEnabled(false);
    setCameraEnabled(false);
    localRef.current?.replaceChildren();
  }

  const attachLocalPreview = useCallback(() => {
    const room = roomRef.current;
    const container = localRef.current;
    if (!room || !container) return;
    const publication = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const videoTrack = publication?.videoTrack;
    if (!videoTrack) return;
    container.replaceChildren();
    const element = videoTrack.attach();
    element.classList.add('w-full', 'rounded-xl');
    element.setAttribute('aria-label', '本機攝影機');
    container.appendChild(element);
  }, []);

  // 攝影機發布狀態改變後重新掛載自己的畫面。
  useEffect(() => {
    if (stage === 'idle' || !canPublish) return;
    attachLocalPreview();
  }, [stage, canPublish, cameraEnabled, attachLocalPreview]);

  async function join() {
    const token = getToken();
    if (!token && !sessionToken) return;
    setJoining(true);
    setError(null);
    try {
      const issued = await apiClient.getLiveKitToken(sessionId, token, sessionToken);
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _publication, participant) => {
        const element = track.attach();
        if (track.kind === Track.Kind.Video) {
          element.classList.add('w-full', 'rounded-xl', 'bg-black');
          remoteRef.current?.appendChild(element);
        } else {
          // 音訊不需要畫面，隱藏元素避免佔位。
          element.classList.add('hidden');
          element.setAttribute('aria-hidden', 'true');
          remoteRef.current?.appendChild(element);
        }
        mountRemoteTrack(track, element, participant);
        syncTeacherPresence(room);
      });
      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        for (const element of track.detach()) element.remove();
        for (const [key, mounted] of Array.from(remoteTracksRef.current.entries())) {
          if (mounted.element.isConnected) continue;
          remoteTracksRef.current.delete(key);
        }
        syncTeacherPresence(room);
      });
      room.on(RoomEvent.ParticipantConnected, () => syncTeacherPresence(room));
      room.on(RoomEvent.ParticipantDisconnected, (participant) => {
        // 只移除離線者自己的畫面，其他學生的影像要保留。
        removeParticipantTracks(participant?.identity);
        syncTeacherPresence(room);
      });
      room.on(RoomEvent.ParticipantPermissionsChanged, (_prevPermissions, participant) => {
        if (participant !== room.localParticipant) return;
        void applyPublishPermission(Boolean(room.localParticipant.permissions?.canPublish));
      });
      room.on(RoomEvent.TrackMuted, () => syncTeacherPresence(room));
      room.on(RoomEvent.TrackUnmuted, () => syncTeacherPresence(room));
      room.on(RoomEvent.LocalTrackPublished, (publication) => {
        if (publication.source === Track.Source.Microphone) {
          setMicEnabled(true);
        }
        if (publication.source === Track.Source.Camera) {
          setCameraEnabled(true);
          attachLocalPreview();
        }
      });
      room.on(RoomEvent.LocalTrackUnpublished, (publication) => {
        if (publication.source === Track.Source.Microphone) {
          setMicEnabled(false);
        }
        if (publication.source === Track.Source.Camera) {
          setCameraEnabled(false);
          localRef.current?.replaceChildren();
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        setStage('idle');
        setCanPublish(false);
        setTeacherPresence('absent');
        setMicEnabled(false);
        setCameraEnabled(false);
        clearMediaElements();
      });
      await room.connect(issued.url, issued.token);
      setCanPublish(issued.canPublish);
      setStage('focused');
      syncTeacherPresence(room);
      if (issued.canPublish) {
        await room.localParticipant.enableCameraAndMicrophone();
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
      toast.show({ title: '無法加入視訊', description: getErrorMessage(cause), variant: 'error' });
      roomRef.current?.disconnect();
      roomRef.current = null;
      setStage('idle');
      setCanPublish(false);
      setTeacherPresence('absent');
      clearMediaElements();
    } finally {
      setJoining(false);
    }
  }

  function leave() {
    roomRef.current?.disconnect();
    roomRef.current = null;
    setStage('idle');
    setCanPublish(false);
    setTeacherPresence('absent');
    setMicEnabled(false);
    setCameraEnabled(false);
    setConfirmingLeave(false);
    clearMediaElements();
  }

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

  const statusText = !connected
    ? '加入後會等待老師上線；老師發布攝影機／麥克風時會自動顯示。'
    : canPublish
      ? micEnabled || cameraEnabled
        ? '已發布攝影機與麥克風；錄影會錄下這個房間。'
        : '你已取得開麥權限，可以自己開啟麥克風或攝影機。'
      : viewerMediaStatusText(teacherPresence);

  const leaveConfirm = (
    <div
      role="alertdialog"
      aria-label="確認離開視訊"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-panel px-3 py-2"
    >
      <p className="text-sm font-semibold text-text-primary">{LEAVE_HINT}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" className="min-h-12" onClick={() => setConfirmingLeave(false)}>
          取消
        </Button>
        <Button
          variant="danger"
          className="min-h-12"
          ref={leaveConfirmRef}
          onClick={leave}
        >
          <AppIcon icon={PhoneOff} />
          確定離開
        </Button>
      </div>
    </div>
  );

  if (sessionStatus === 'ended') {
    return (
      <GlassPanel className="rounded-2xl p-4">
        <h2 className="text-lg font-bold">課堂視訊畫面</h2>
        <p className="mt-2 text-sm text-text-secondary">課堂已結束，視訊房間已關閉。</p>
      </GlassPanel>
    );
  }

  const stageOverlay = (
    <>
      {/*
        專注 stage。未聚焦時仍保留在 DOM 中，讓已掛載的視訊元素不會被卸載，
        重新放大時可以立刻回到同一個畫面。
      */}
      <div
        ref={stageRef}
        role="dialog"
        aria-modal="true"
        aria-label="視訊全螢幕模式"
        tabIndex={-1}
        hidden={stage !== 'focused'}
        className={
          stage === 'focused'
            ? 'fixed inset-0 z-50 flex flex-col bg-surface-canvas'
            : 'hidden'
        }
      >
        {stage === 'focused' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-glass px-3 py-2 backdrop-blur-[20px]">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold">視訊全螢幕模式</h2>
              <p className="text-sm text-text-secondary" role="status" aria-live="polite">
                {statusText}
              </p>
            </div>
            <Button
              variant="secondary"
              className="min-h-12"
              onClick={() => setStage('minimized')}
            >
              縮小回課堂
            </Button>
          </div>
        ) : null}

        <div className="relative min-h-0 flex-1 overflow-hidden bg-surface-elevated p-2">
          <div
            ref={remoteRef}
            className="grid h-full w-full content-center justify-items-center gap-2 overflow-auto"
          />
          {canPublish ? (
            <div className="absolute bottom-3 right-3 w-36 overflow-hidden rounded-2xl border border-border-subtle bg-surface-canvas shadow-lg sm:w-56">
              <div ref={localRef} className="aspect-video w-full overflow-hidden rounded-2xl bg-black" />
              <p className="px-2 py-1 text-center text-xs text-text-secondary">我的畫面</p>
            </div>
          ) : null}
        </div>

        {stage === 'focused' ? (
          <div className="border-t border-border-subtle bg-surface-glass px-3 py-3 backdrop-blur-[20px]">
            <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-center gap-2">
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={!canPublish}
                onClick={() => void toggleMicrophone()}
              >
                <AppIcon icon={micEnabled ? MicOff : Mic} />
                {micEnabled ? '關閉麥克風' : '開啟麥克風'}
              </Button>
              <Button
                variant="secondary"
                className="min-h-12"
                disabled={!canPublish}
                onClick={() => void toggleCamera()}
              >
                <AppIcon icon={cameraEnabled ? VideoOff : Video} />
                {cameraEnabled ? '關閉攝影機' : '開啟攝影機'}
              </Button>
              {onRequestSpeaking ? (
                speakingGranted ? (
                  <span className="rounded-xl bg-surface-panel px-3 py-2 font-semibold">
                    麥克風已開啟，可以發言
                  </span>
                ) : speakingRequested ? (
                  <span className="rounded-xl bg-surface-panel px-3 py-2 font-semibold">
                    已送出開麥申請，等待老師回應
                  </span>
                ) : (
                  <Button variant="secondary" className="min-h-12" onClick={onRequestSpeaking}>
                    <AppIcon icon={Mic} />
                    申請開麥發言
                  </Button>
                )
              ) : null}
              <Button
                variant="danger"
                className="min-h-12"
                onClick={() => setConfirmingLeave(true)}
              >
                <AppIcon icon={PhoneOff} />
                離開視訊
              </Button>
            </div>
            {!canPublish ? (
              <p className="mt-2 text-center text-sm text-text-secondary">
                你目前是旁聽，麥克風與攝影機由教師授權後才會開啟。
              </p>
            ) : null}
            {confirmingLeave ? leaveConfirm : null}
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <>
      {createPortal(stageOverlay, document.body)}

      {stage === 'idle' ? (
        <GlassPanel className="rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">課堂視訊畫面</h2>
            <Button className="min-h-12" disabled={joining} onClick={() => void join()}>
              <AppIcon icon={Video} />
              {joining ? '加入中…' : '加入視訊'}
            </Button>
          </div>
          <p className="mt-2 text-sm text-text-secondary" role="status" aria-live="polite">
            {statusText}
          </p>
          {error ? <p className="mt-2 text-sm text-accent-warn">{error}</p> : null}
        </GlassPanel>
      ) : null}

      {stage === 'minimized' ? (
        <GlassPanel className="rounded-2xl p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-bold">視訊進行中</h2>
              <p className="text-sm text-text-secondary" role="status" aria-live="polite">
                {statusText}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" className="min-h-12" onClick={() => setStage('focused')}>
                <AppIcon icon={Video} />
                回到視訊
              </Button>
              <Button
                variant="danger"
                className="min-h-12"
                onClick={() => setConfirmingLeave(true)}
              >
                <AppIcon icon={PhoneOff} />
                離開視訊
              </Button>
            </div>
          </div>
          {error ? <p className="mt-2 text-sm text-accent-warn">{error}</p> : null}
          {confirmingLeave ? leaveConfirm : null}
        </GlassPanel>
      ) : null}
    </>
  );
}
