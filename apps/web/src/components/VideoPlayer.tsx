import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import type { PlaybackSession } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';

interface VideoPlayerProps {
  recordingId: string;
  title: string;
  initialSeconds?: number;
  trackProgress?: boolean;
}

export function VideoPlayer({
  recordingId,
  title,
  initialSeconds = 0,
  trackProgress = true,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastSentRef = useRef(0);
  const currentRef = useRef(0);
  const [playback, setPlayback] = useState<PlaybackSession | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('timeupdate', onTime);
      hls?.destroy();
    };
  }, [playback, recordingId, initialSeconds, trackProgress]);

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
      <p className="text-xs text-text-secondary">
        播放連結 {new Date(playback.expiresAt).toLocaleTimeString('zh-TW')} 到期；進度會自動保存。
      </p>
    </div>
  );
}
