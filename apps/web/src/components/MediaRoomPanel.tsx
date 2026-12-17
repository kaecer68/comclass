import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Video } from 'lucide-react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { getErrorMessage } from '../lib/api-client.js';
import { useClassroomMedia } from '../lib/media-transport/use-classroom-media.js';
import {
  mediaRoomStatusText,
  type TeacherMediaPresence,
} from './media-room-status.js';
import { AppIcon } from './AppIcon.js';
import { MediaControlBar, type SpeakingState } from './media/MediaControlBar.js';
import { MediaStage } from './media/MediaStage.js';
import { PreJoinLobby, type PreJoinOptions } from './media/PreJoinLobby.js';
import type { MediaDeviceKind } from './media/media-devices.js';
import type { MediaLayout, MediaView } from './media/media-layout.js';
import { MEDIA_CONNECTION_LABELS } from './media/media-participant.js';
import { preflightStatusClass, type PreflightStatus } from '../lib/media-transport/network-preflight.js';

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
   * null 代表尚未加入視訊、還不知道媒體傳輸層權限。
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
  /** 是否接收遠端攝影機視訊；教室內學生可設 false 省頻寬。 */
  receiveVideo?: boolean;
}
export interface MediaRoomControls {
  openLobby: () => Promise<void>;
  toggleMic: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  leave: () => void;
}
/**
 * 課堂視訊：純 UI 呈現層。
 *
 * 媒體連線、軌道訂閱、權限同步與裝置切換都封裝在 media-transport；
 * 這個元件只負責預檢區、舞台與控制列的畫面。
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
  receiveVideo = true,
}: MediaRoomPanelProps) {
  const toast = useToast();
  const { status, participants, devices, activeDevices, actions } = useClassroomMedia({
    sessionId,
    sessionToken,
    sessionStatus,
    receiveVideo,
  });
  const [view, setView] = useState<MediaView>('speaker');
  const [controlBarHeight, setControlBarHeight] = useState(72);
  const stage = status.stage;
  const canPublish = status.canPublish;
  const micEnabled = status.micEnabled;
  const cameraEnabled = status.cameraEnabled;
  const screenSharing = status.screenSharing;
  const speakingGranted = speakingAllowed && canPublish;
  const statusText = mediaRoomStatusText({
    stage,
    canPublish,
    micEnabled,
    cameraEnabled,
    teacherPresence: status.teacherPresence,
  });
  useEffect(() => {
    onStageChange?.(stage);
  }, [onStageChange, stage]);
  useEffect(() => {
    if (!onSpeakingAllowedChange) return;
    if (stage === 'idle') {
      onSpeakingAllowedChange(null);
      return;
    }
    onSpeakingAllowedChange(speakingGranted);
  }, [onSpeakingAllowedChange, stage, speakingGranted]);

  useEffect(() => {
    onStatusChange?.({
      stage,
      canPublish,
      micEnabled,
      cameraEnabled,
      screenSharing,
      teacherPresence: status.teacherPresence,
      participantCount: participants.length,
      layout,
      statusText,
      error: status.error,
    });
  }, [
    onStatusChange,
    stage,
    canPublish,
    micEnabled,
    cameraEnabled,
    screenSharing,
    status.teacherPresence,
    status.error,
    participants.length,
    layout,
    statusText,
  ]);

  async function handleOpenLobby() {
    try {
      await actions.openLobby();
    } catch (cause) {
      toast.show({
        title: '無法開啟加入視訊',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    }
  }

  async function handleJoin(options?: PreJoinOptions) {
    try {
      await actions.join(options);
    } catch (cause) {
      toast.show({
        title: '無法加入視訊',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    }
  }

  async function handleReconnect() {
    try {
      await actions.reconnect();
    } catch (cause) {
      toast.show({
        title: '無法重新連線',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    }
  }

  useEffect(() => {
    if (!controlsRef) return;
    controlsRef.current = {
      openLobby: handleOpenLobby,
      toggleMic: actions.toggleMic,
      toggleCamera: actions.toggleCamera,
      toggleScreenShare: actions.toggleScreenShare,
      leave: actions.leave,
    };
    return () => {
      controlsRef.current = null;
    };
  });

  const speakingState: SpeakingState = speakingGranted
    ? 'granted'
    : speakingRequested
      ? 'requested'
      : 'none';
  const healthStatus: PreflightStatus =
    status.connection === 'disconnected'
      ? 'bad'
      : status.connection === 'reconnecting' ||
          status.quality === 'poor' ||
          status.quality === 'lost' ||
          status.quality === 'unknown'
        ? 'warn'
        : 'good';
  const healthLabel =
    healthStatus === 'bad'
      ? '連線中斷'
      : healthStatus === 'warn'
        ? status.connection === 'reconnecting'
          ? '重新連線中'
          : '網路不穩'
        : '連線良好';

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
      style={{ '--media-control-bar-height': `${controlBarHeight}px` } as CSSProperties}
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
              <>
                <span className="rounded-full bg-surface-panel px-2 py-1 text-xs font-semibold text-text-secondary">
                  {MEDIA_CONNECTION_LABELS[status.connection]}
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface-panel px-2 py-1 text-xs font-semibold text-text-secondary"
                  aria-label={`網路狀態：${healthLabel}`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${preflightStatusClass(healthStatus)}`}
                  />
                  {healthLabel}
                </span>
              </>
            ) : null}
          </div>
          {status.lobbyOpen ? null : (
            <p className="text-sm text-text-secondary">{statusText}</p>
          )}
          {stage === 'joined' ? (
            <p className="text-xs text-text-secondary">
              離開視訊只會離開視訊房間，仍會留在這堂課，隨時可以重新加入。
            </p>
          ) : null}
        </div>
        {stage === 'idle' && !status.lobbyOpen ? (
          <Button className="min-h-12" disabled={status.busy} onClick={() => void handleOpenLobby()}>
            <AppIcon icon={Video} />
            {status.busy ? '開啟中…' : '加入視訊'}
          </Button>
        ) : null}
      </div>

      {status.error ? <p className="text-sm text-accent-warn">{status.error}</p> : null}

      {status.lobbyOpen ? (
        <PreJoinLobby
          canPublish={status.lobbyCanPublish}
          onCancel={actions.cancelLobby}
          onJoin={(options) => void handleJoin(options)}
          joining={status.busy}
          turnTlsEnabled={status.turnTlsEnabled}
        />
      ) : null}

      {stage === 'joined' ? (
        <>
          {hideControlBar && status.degradeMode === 'audio_priority' ? (
            <div
              role="status"
              className="flex min-w-0 flex-nowrap items-center gap-2 overflow-hidden rounded-xl border border-accent-warn/30 bg-accent-warn-soft px-3 py-2"
            >
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">
                網路不穩，已暫停同學視訊，先保留聲音與螢幕分享。
              </span>
              <Button
                variant="secondary"
                className="min-h-12 shrink-0"
                onClick={actions.restoreFullVideo}
              >
                恢復完整視訊
              </Button>
            </div>
          ) : null}
          {hideControlBar && status.connection === 'disconnected' ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-danger/30 bg-surface-panel px-3 py-2"
            >
              <span className="text-sm font-semibold text-text-primary">
                網路中斷，課堂內容已保留。
              </span>
              <Button
                className="min-h-12 shrink-0"
                disabled={status.busy}
                onClick={() => void handleReconnect()}
              >
                {status.busy ? '重新連線中…' : '重新連線'}
              </Button>
            </div>
          ) : null}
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
              onToggleMic={() => void actions.toggleMic()}
              onToggleCamera={() => void actions.toggleCamera()}
              onToggleScreenShare={() => void actions.toggleScreenShare()}
              onRequestSpeaking={onRequestSpeaking}
              onLeave={actions.leave}
              layout={layout}
              onLayoutChange={(next) => onLayoutChange?.(next)}
              view={view}
              onViewChange={setView}
              devices={devices}
              activeDevices={activeDevices}
              onDeviceChange={(kind: MediaDeviceKind, deviceId: string) =>
                void actions.changeDevice(kind, deviceId)
              }
              screenShareSupported={status.screenShareSupported}
              recording={recording}
              onOpenRecording={onOpenRecording}
              onHeightChange={setControlBarHeight}
              connection={status.connection}
              degradeMode={status.degradeMode}
              onRestoreFullVideo={actions.restoreFullVideo}
              onReconnect={handleReconnect}
              reconnecting={status.busy}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
