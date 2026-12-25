import { useEffect, useRef, useState } from 'react';
import {
  LayoutGrid,
  LayoutPanelTop,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  ScreenShare,
  ScreenShareOff,
  Settings2,
  User,
  Video,
  VideoOff,
} from 'lucide-react';
import { Button } from '@comclass/ui';
import { AppIcon } from '../AppIcon.js';
import { formatElapsed, useElapsedSeconds } from '../../lib/use-elapsed-seconds.js';
import {
  MEDIA_LAYOUT_LABELS,
  MEDIA_LAYOUT_SHORT_LABELS,
  MEDIA_VIEW_LABELS,
  nextMediaLayout,
  type MediaLayout,
  type MediaView,
} from './media-layout.js';
import type { MediaDeviceInventory, MediaDeviceKind } from './media-devices.js';
import type { MediaConnectionState } from './media-participant.js';

/** 學生端的發言狀態。 */
export type SpeakingState = 'none' | 'requested' | 'granted';

export interface MediaRecordingShortcut {
  /** 是否正在錄影（由錄影面板回報，不自行猜測）。 */
  active: boolean;
  /** 錄影開始時間（epoch 毫秒）。 */
  startedAt: number | null;
}

export interface MediaControlBarProps {
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  /** 是否可以發布（旁聽者為 false，麥克風與攝影機要鎖住）。 */
  canPublish: boolean;
  speakingState: SpeakingState;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onRequestSpeaking?: () => void;
  onLeave: () => void;
  layout: MediaLayout;
  onLayoutChange: (layout: MediaLayout) => void;
  view: MediaView;
  onViewChange: (view: MediaView) => void;
  devices: MediaDeviceInventory;
  activeDevices: { cameraId?: string; microphoneId?: string; speakerId?: string };
  onDeviceChange: (kind: MediaDeviceKind, deviceId: string) => void;
  /** 瀏覽器不支援分享螢幕時要直接說清楚，不要留一個沒反應的按鈕。 */
  screenShareSupported: boolean;
  /** 教師端的錄影快捷狀態。 */
  recording?: MediaRecordingShortcut | null;
  /** 點擊錄影快捷鈕切到錄影分頁。 */
  onOpenRecording?: () => void;
  /** 控制列高度變化時回報（浮動小窗要避開控制列）。 */
  onHeightChange?: (height: number) => void;
  /** 目前連線狀態；中斷時顯示一鍵重連。 */
  connection?: MediaConnectionState;
  /** 目前降級模式；audio_priority 時顯示單行降級提示。 */
  degradeMode?: 'normal' | 'audio_priority';
  /** 手動恢復完整視訊。 */
  onRestoreFullVideo?: () => void;
  /** 一鍵重新連線。 */
  onReconnect?: () => void | Promise<void>;
  /** 重連中：避免重複點擊。 */
  reconnecting?: boolean;
}

/**
 * 課堂視訊控制列：固定在畫面下方，圖示加台灣標籤，熱區至少 48px。
 */
export function MediaControlBar({
  micEnabled,
  cameraEnabled,
  screenSharing,
  canPublish,
  speakingState,
  onToggleMic,
  onToggleCamera,
  onToggleScreenShare,
  onRequestSpeaking,
  onLeave,
  layout,
  onLayoutChange,
  view,
  onViewChange,
  devices,
  activeDevices,
  onDeviceChange,
  screenShareSupported,
  recording = null,
  onOpenRecording,
  onHeightChange,
  connection,
  degradeMode = 'normal',
  onRestoreFullVideo,
  onReconnect,
  reconnecting = false,
}: MediaControlBarProps) {
  const [devicesOpen, setDevicesOpen] = useState(false);
  const elapsed = useElapsedSeconds(recording?.active ? recording.startedAt : null);
  const barRef = useRef<HTMLDivElement>(null);

  // 控制列會隨按鈕換行而改變高度，浮動小窗要跟著避開。
  useEffect(() => {
    const element = barRef.current;
    if (!element) return;
    const update = () => {
      const height = element.getBoundingClientRect().height;
      if (height > 0) onHeightChange?.(height);
    };
    update();
    // 按鈕換行不一定會觸發 window resize（例如版面標籤變長），用 ResizeObserver 追實際高度。
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [onHeightChange]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] px-2 pb-2">
      <div
        ref={barRef}
        className="pointer-events-auto mx-auto flex max-w-[1400px] flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-glass p-2 backdrop-blur-[20px]"
      >
        {degradeMode === 'audio_priority' && onRestoreFullVideo ? (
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
              onClick={onRestoreFullVideo}
            >
              恢復完整視訊
            </Button>
          </div>
        ) : null}
        {connection === 'disconnected' && onReconnect ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-danger/30 bg-surface-panel px-3 py-2"
          >
            <span className="text-sm font-semibold text-text-primary">
              網路中斷，課堂內容已保留。
            </span>
            <Button
              className="min-h-12 shrink-0"
              disabled={reconnecting}
              onClick={() => void onReconnect()}
            >
              {reconnecting ? '重新連線中…' : '重新連線'}
            </Button>
          </div>
        ) : null}
        {devicesOpen ? (
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1 text-sm font-semibold">
              攝影機
              <select
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={activeDevices.cameraId ?? ''}
                onChange={(event) => onDeviceChange('camera', event.target.value)}
              >
                <option value="">預設攝影機</option>
                {devices.cameras.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              麥克風
              <select
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={activeDevices.microphoneId ?? ''}
                onChange={(event) => onDeviceChange('microphone', event.target.value)}
              >
                <option value="">預設麥克風</option>
                {devices.microphones.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              喇叭
              <select
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={activeDevices.speakerId ?? ''}
                onChange={(event) => onDeviceChange('speaker', event.target.value)}
              >
                <option value="">預設喇叭</option>
                {devices.speakers.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {/* 手機寬度時控制列是一列可水平捲動的按鈕，避免吃掉太多畫面高度。 */}
        <div className="flex flex-nowrap items-center justify-start gap-2 overflow-x-auto sm:flex-wrap sm:justify-center sm:overflow-x-visible">
          <Button
            variant={micEnabled ? 'secondary' : 'danger'}
            className="min-h-12 shrink-0"
            aria-pressed={micEnabled}
            disabled={!canPublish}
            onClick={onToggleMic}
          >
            <AppIcon icon={micEnabled ? Mic : MicOff} />
            {micEnabled ? '麥克風開啟' : '麥克風關閉'}
          </Button>
          <Button
            variant={cameraEnabled ? 'secondary' : 'danger'}
            className="min-h-12 shrink-0"
            aria-pressed={cameraEnabled}
            disabled={!canPublish}
            onClick={onToggleCamera}
          >
            <AppIcon icon={cameraEnabled ? Video : VideoOff} />
            {cameraEnabled ? '攝影機開啟' : '攝影機關閉'}
          </Button>
          <Button
            variant={screenSharing ? 'primary' : 'secondary'}
            className="min-h-12 shrink-0"
            aria-pressed={screenSharing}
            disabled={!canPublish || !screenShareSupported}
            onClick={onToggleScreenShare}
          >
            <AppIcon icon={screenSharing ? ScreenShareOff : ScreenShare} />
            {screenSharing ? '停止分享螢幕畫面' : '分享螢幕畫面'}
          </Button>
          {!screenShareSupported ? (
            <span className="text-sm text-text-secondary">此瀏覽器不支援分享螢幕畫面</span>
          ) : null}

          {onRequestSpeaking ? (
            speakingState === 'granted' ? (
              <span className="rounded-xl bg-surface-panel px-3 py-2 font-semibold">
                麥克風已開啟，可以發言
              </span>
            ) : speakingState === 'requested' ? (
              <span className="rounded-xl bg-surface-panel px-3 py-2 font-semibold">
                已送出開麥申請，等待老師回應
              </span>
            ) : (
              <Button variant="secondary" className="min-h-12 shrink-0" onClick={onRequestSpeaking}>
                <AppIcon icon={Mic} />
                申請開麥發言
              </Button>
            )
          ) : null}

          {recording ? (
            <Button
              variant={recording.active ? 'danger' : 'secondary'}
              className="min-h-12 shrink-0"
              title={recording.active ? '正在錄影，前往錄影分頁' : '前往錄影分頁'}
              onClick={() => onOpenRecording?.()}
            >
              <span
                className={
                  recording.active
                    ? 'h-3 w-3 rounded-full bg-on-accent'
                    : 'h-3 w-3 rounded-full bg-border-subtle'
                }
                aria-hidden="true"
              />
              {recording.active ? `錄影中 ${formatElapsed(elapsed)}` : '前往錄影'}
            </Button>
          ) : null}

          <Button
            variant="secondary"
            className="min-h-12 shrink-0"
            aria-pressed={view === 'grid'}
            onClick={() => onViewChange(view === 'grid' ? 'speaker' : 'grid')}
          >
            <AppIcon icon={view === 'grid' ? LayoutGrid : User} />
            {MEDIA_VIEW_LABELS[view]}
          </Button>

          <Button
            variant="secondary"
            className="min-h-12 shrink-0"
            aria-pressed={devicesOpen}
            onClick={() => setDevicesOpen((open) => !open)}
          >
            <AppIcon icon={Settings2} />
            裝置設定
          </Button>

          <Button
            variant="secondary"
            className="min-h-12 shrink-0"
            title={`目前版面：${MEDIA_LAYOUT_LABELS[layout]}`}
            aria-label={`版面：${MEDIA_LAYOUT_LABELS[nextMediaLayout(layout)]}`}
            onClick={() => onLayoutChange(nextMediaLayout(layout))}
          >
            <AppIcon icon={LayoutPanelTop} />
            版面：{MEDIA_LAYOUT_SHORT_LABELS[nextMediaLayout(layout)]}
          </Button>

          <Button variant="danger" className="min-h-12 shrink-0" onClick={onLeave}>
            <AppIcon icon={PhoneOff} />
            離開視訊
          </Button>
        </div>

        {screenSharing ? (
          <p className="flex items-center justify-center gap-2 text-sm font-semibold text-text-secondary">
            <AppIcon icon={MonitorUp} />
            正在分享螢幕畫面，主舞台會優先顯示分享內容。
          </p>
        ) : null}
      </div>
    </div>
  );
}
