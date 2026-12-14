import { useEffect, useRef } from 'react';
import { Mic, MicOff, MonitorUp } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import type { AttachableTrack, MediaParticipantView } from './media-participant.js';

const VIDEO_CLASS = 'h-full w-full object-cover';

/**
 * 把 track 掛到容器上；容器換掉時（例如切換版面）會重新掛載，
 * 但不會重新訂閱，所以不會重連房間。
 */
function useTrackAttachment(track: AttachableTrack | undefined, className: string) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!container || !track) return;
    const element = track.attach();
    element.setAttribute('playsinline', 'true');
    element.className = className;
    container.replaceChildren(element);
    return () => {
      // livekit-client 的 detach(element) 回傳單一元素；不帶參數才回傳陣列。
      const detached = track.detach(element);
      for (const item of Array.isArray(detached) ? detached : [detached]) {
        item.remove();
      }
    };
  }, [track, className]);

  return ref;
}

export interface MediaParticipantCardProps {
  participant: MediaParticipantView;
  /** 螢幕分享的軌要自動上主舞台，這張卡片會加外框標示。 */
  highlighted?: boolean;
  /** 卡片額外樣式（版面模式會調整大小）。 */
  className?: string;
}

/**
 * 參與者卡片：姓名牌、麥克風靜音小圖示、正在說話的高亮外框，
 * 關鏡頭時顯示姓名頭像佔位卡（不是黑塊）。
 */
export function MediaParticipantCard({
  participant,
  highlighted = false,
  className = '',
}: MediaParticipantCardProps) {
  const mainTrack = participant.screenTrack ?? participant.cameraTrack;
  const videoRef = useTrackAttachment(mainTrack, VIDEO_CLASS);
  const cameraRef = useTrackAttachment(
    participant.screenTrack ? participant.cameraTrack : undefined,
    VIDEO_CLASS,
  );
  const audioRef = useTrackAttachment(participant.audioTrack, 'hidden');

  const showPlaceholder = !mainTrack;
  const initial = participant.name.trim().charAt(0) || '?';
  const speaking = participant.isSpeaking;

  return (
    <div
      className={[
        'relative overflow-hidden rounded-2xl border bg-surface-elevated',
        speaking ? 'border-accent-live ring-2 ring-accent-live' : 'border-border-subtle',
        highlighted ? 'border-accent-primary ring-2 ring-accent-primary' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      data-participant={participant.identity}
      aria-label={`${participant.name} 的畫面`}
    >
      <div className="relative aspect-video w-full bg-surface-canvas">
        <div ref={videoRef} className="h-full w-full" />
        {showPlaceholder ? (
          <div className="absolute inset-0 grid place-items-center bg-surface-panel">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-surface-elevated text-2xl font-bold text-text-primary">
              {initial}
            </span>
          </div>
        ) : null}

        {participant.screenTrack && participant.cameraTrack ? (
          <div className="absolute bottom-2 right-2 h-20 w-28 overflow-hidden rounded-xl border border-border-subtle bg-surface-canvas">
            <div ref={cameraRef} className="h-full w-full" />
          </div>
        ) : null}

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-surface-glass px-2 py-1">
          <span className="truncate text-sm font-semibold text-text-primary">
            {participant.name}
            {participant.isLocal ? '（我）' : ''}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {participant.screenSharing ? (
              <span
                className="rounded-full bg-accent-primary px-2 py-0.5 text-xs font-bold text-on-accent"
                title="正在分享螢幕畫面"
              >
                <AppIcon icon={MonitorUp} className="h-4 w-4" />
                <span className="sr-only">正在分享螢幕畫面</span>
              </span>
            ) : null}
            <span
              className={
                participant.micEnabled
                  ? 'rounded-full bg-surface-panel px-2 py-0.5 text-text-secondary'
                  : 'rounded-full bg-accent-warn px-2 py-0.5 text-on-accent'
              }
              title={participant.micEnabled ? '麥克風開啟' : '麥克風已關閉'}
            >
              <AppIcon icon={participant.micEnabled ? Mic : MicOff} className="h-4 w-4" />
              <span className="sr-only">
                {participant.micEnabled ? '麥克風開啟' : '麥克風已關閉'}
              </span>
            </span>
          </span>
        </div>

        {participant.connection !== 'connected' ? (
          <span className="absolute left-2 top-2 rounded-full bg-accent-warn px-2 py-0.5 text-xs font-bold text-on-accent">
            {participant.connection === 'reconnecting' ? '重連中' : '連線中斷'}
          </span>
        ) : null}
      </div>
      <div ref={audioRef} className="hidden" aria-hidden="true" />
    </div>
  );
}
