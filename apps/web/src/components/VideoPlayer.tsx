import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Gauge, RotateCcw, RotateCw } from 'lucide-react';
import type { PlaybackSession } from '@comclass/contracts';
import { Button } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import { AppIcon } from './AppIcon.js';

/** 可選的播放倍速 */
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

/** 快轉／後退的秒數 */
const SKIP_SECONDS = 10;

/** 補課進度：全部來自既有指派資料，不新增後端欄位 */
export interface MakeupProgress {
  /** 後端累積的觀看秒數 */
  watchedSeconds: number;
  /** 完成補課所需的秒數 */
  requiredSeconds: number;
  /** 課堂錄影總長（秒） */
  durationSeconds: number;
  /** 後端已標記完成 */
  completed?: boolean;
}

interface VideoPlayerProps {
  recordingId: string;
  title: string;
  initialSeconds?: number;
  trackProgress?: boolean;
  /** 有帶入時才顯示補課進度區塊 */
  makeup?: MakeupProgress;
}

function formatRate(rate: number): string {
  return `${rate}x`;
}

export function VideoPlayer({
  recordingId,
  title,
  initialSeconds = 0,
  trackProgress = true,
  makeup,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSentRef = useRef(0);
  const currentRef = useRef(0);
  const rateRef = useRef<number>(1);
  const rateSelectId = useId();
  const [playback, setPlayback] = useState<PlaybackSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState<number>(1);
  const [makeupState, setMakeupState] = useState<MakeupProgress | null>(makeup ?? null);
  const makeupKey = makeup
    ? `${makeup.watchedSeconds}|${makeup.requiredSeconds}|${makeup.durationSeconds}|${makeup.completed ? 'y' : 'n'}`
    : '';

  useEffect(() => {
    setMakeupState(makeup ?? null);
  }, [makeupKey]);

  useEffect(() => {
    rateRef.current = rate;
    const video = videoRef.current;
    if (!video) return;
    // 改變倍速只調整 playbackRate，不會重設播放進度
    video.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let active = true;
    setPlayback(null);
    setError(null);
    void apiClient
      .createPlaybackSession(recordingId, token)
      .then((session) => {
        if (active) setPlayback(session);
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause));
      });
    return () => {
      active = false;
      const video = videoRef.current;
      if (trackProgress && video && currentRef.current > 0) {
        void apiClient.updateVideoProgress(recordingId, Math.floor(currentRef.current), token).catch(() => undefined);
      }
    };
  }, [recordingId, trackProgress]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playback) return;
    const stored = Math.max(
      Number(localStorage.getItem(`comclass.video.${recordingId}`) ?? '0'),
      initialSeconds,
    );
    const onLoaded = () => {
      video.playbackRate = rateRef.current;
      if (stored > 0 && stored < video.duration - 3) video.currentTime = stored;
    };
    const onTime = () => {
      currentRef.current = video.currentTime;
      localStorage.setItem(`comclass.video.${recordingId}`, String(Math.floor(video.currentTime)));
      if (trackProgress && video.currentTime - lastSentRef.current >= 15) {
        lastSentRef.current = video.currentTime;
        const token = getToken();
        if (token) {
          void apiClient
            .updateVideoProgress(recordingId, Math.floor(video.currentTime), token)
            .then((assignment) => {
              setMakeupState((current) =>
                current
                  ? {
                      ...current,
                      watchedSeconds: Math.max(current.watchedSeconds, assignment.watchedSeconds),
                      completed: current.completed === true || assignment.status === 'completed',
                    }
                  : current,
              );
            })
            .catch(() => undefined);
        }
      }
    };
    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('timeupdate', onTime);

    let hls: Hls | null = null;
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = playback.url;
    } else if (Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(playback.url);
      hls.attachMedia(video);
    } else {
      setError('此瀏覽器不支援 HLS 播放');
    }
    video.playbackRate = rateRef.current;
    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('timeupdate', onTime);
      hls?.destroy();
    };
  }, [playback, recordingId, initialSeconds, trackProgress]);

  const seekBy = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const duration = Number.isFinite(video.duration) ? video.duration : null;
    const target =
      duration === null
        ? Math.max(0, video.currentTime + seconds)
        : Math.min(Math.max(0, video.currentTime + seconds), duration);
    const wasPlaying = !video.paused;
    video.currentTime = target;
    currentRef.current = target;
    if (wasPlaying && video.paused) {
      const resumed = video.play();
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => undefined);
    }
  };

  const makeupSummary = useMemo(() => {
    if (!makeupState) return null;
    const duration = Math.max(0, makeupState.durationSeconds);
    const required = Math.max(0, makeupState.requiredSeconds);
    const watched = Math.max(0, makeupState.watchedSeconds);
    const base = duration > 0 ? duration : Math.max(required, 1);
    const percent = Math.min(100, Math.max(0, Math.round((watched / base) * 100)));
    const thresholdPercent =
      duration > 0 ? Math.min(100, Math.max(0, Math.round((required / duration) * 100))) : 100;
    const completed = makeupState.completed === true || (required > 0 && watched >= required);
    return { percent, thresholdPercent, completed };
  }, [makeupState]);

  if (error) {
    return <p className="rounded-xl border border-accent-danger px-3 py-2 text-sm text-accent-danger">{error}</p>;
  }
  if (!playback) {
    return <p className="text-sm text-text-secondary">正在準備播放…</p>;
  }
  return (
    <div className="grid gap-2">
      <video
        ref={videoRef}
        className="w-full rounded-2xl bg-black"
        controls
        playsInline
        preload="metadata"
        aria-label={title}
      >
        {playback.captions.map((caption) => (
          <track
            key={caption.language}
            kind="subtitles"
            src={caption.url ?? undefined}
            srcLang={caption.language}
            label={caption.language === 'zh-TW' ? '繁體中文' : caption.language}
            default={caption.language === 'zh-TW'}
          />
        ))}
      </video>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => seekBy(-SKIP_SECONDS)}>
          <AppIcon icon={RotateCcw} />
          後退 10 秒
        </Button>
        <Button variant="secondary" onClick={() => seekBy(SKIP_SECONDS)}>
          <AppIcon icon={RotateCw} />
          快轉 10 秒
        </Button>
        <label
          htmlFor={rateSelectId}
          className="flex min-h-12 items-center gap-2 text-sm font-semibold text-text-primary"
        >
          <AppIcon icon={Gauge} />
          倍速
          <select
            id={rateSelectId}
            value={rate}
            onChange={(event) => setRate(Number(event.target.value))}
            className="min-h-12 min-w-24 rounded-xl border border-border-subtle bg-surface-elevated px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            {PLAYBACK_RATES.map((value) => (
              <option key={value} value={value}>
                {formatRate(value)}
              </option>
            ))}
          </select>
        </label>
        <span aria-live="polite" className="text-sm text-text-secondary">
          目前倍速 {formatRate(rate)}
        </span>
      </div>
      {makeupSummary ? (
        <div className="grid gap-1">
          <p className="text-sm font-semibold text-text-primary">
            {makeupSummary.completed
              ? '補課已完成'
              : `已完成 ${makeupSummary.percent}%，達 ${makeupSummary.thresholdPercent}% 即完成補課`}
          </p>
          <div
            role="progressbar"
            aria-label="補課完成進度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={makeupSummary.percent}
            className="h-2 w-full overflow-hidden rounded-full bg-surface-panel"
          >
            <div
              className="h-2 rounded-full bg-accent-primary"
              style={{ width: `${makeupSummary.percent}%` }}
            />
          </div>
        </div>
      ) : null}
      <p className="text-xs text-text-secondary">
        播放連結 {new Date(playback.expiresAt).toLocaleTimeString('zh-TW')} 到期；進度會自動保存。
      </p>
    </div>
  );
}
