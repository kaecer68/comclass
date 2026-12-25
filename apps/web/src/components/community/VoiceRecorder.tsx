import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';
import { ErrorState } from '../ui/StateViews.js';
import { formatDuration } from '../../lib/community-labels.js';

export type VoiceRecorderState = 'recording' | 'denied' | 'error';

/**
 * 語音錄製條（M8.2 視覺規格 §3.8）。
 *
 * - 麥克風權限被拒時顯示白話說明與重試鈕。
 * - 超過上限自動停止。
 */
export function VoiceRecorder({
  onCancel,
  onSubmit,
  maxSeconds = 300,
}: {
  onCancel: () => void;
  onSubmit: (blob: Blob, durationMs: number) => void;
  maxSeconds?: number;
}) {
  const [state, setState] = useState<VoiceRecorderState>('recording');
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const mimeTypeCandidates = ['audio/webm', 'audio/ogg', 'audio/mp4'];
    const mimeType = mimeTypeCandidates.find((type) => MediaRecorder.isTypeSupported?.(type));
    const stream = navigator.mediaDevices?.getUserMedia?.({ audio: true });
    if (!stream) {
      setState('denied');
      return;
    }
    void stream.then((mediaStream) => {
      if (cancelled) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return;
      }
      try {
        const recorder = new MediaRecorder(
          mediaStream,
          mimeType ? { mimeType } : undefined,
        );
        recorderRef.current = recorder;
        chunksRef.current = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunksRef.current.push(event.data);
        };
        recorder.onstop = () => {
          mediaStream.getTracks().forEach((track) => track.stop());
          const durationMs = Date.now() - startedAtRef.current;
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          onSubmit(blob, durationMs);
        };
        recorder.start();
        startedAtRef.current = Date.now();
        timerRef.current = setInterval(() => {
          setSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
        }, 500);
      } catch {
        setState('error');
      }
    }).catch(() => {
      if (!cancelled) setState('denied');
    });
    return () => {
      cancelled = true;
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    };
    // 錄製元件掛載一次即開始錄製（離開元件即取消）
  }, []);

  useEffect(() => {
    if (seconds >= maxSeconds) {
      recorderRef.current?.stop();
    }
  }, [seconds, maxSeconds]);

  if (state === 'denied') {
    return (
      <ErrorState
        title="無法使用麥克風"
        message="請在瀏覽器設定允許麥克風後重試。"
        onRetry={onCancel}
      />
    );
  }

  if (state === 'error') {
    return (
      <ErrorState title="語音錄製失敗" message="請改用文字訊息，或稍後再試一次。" onRetry={onCancel} />
    );
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-tile border border-accent-warn/30 bg-accent-warn-soft p-3"
    >
      <AppIcon icon={Mic} className="h-5 w-5 text-accent-warn" />
      <p className="text-body font-bold text-text-primary tabular-nums">
        語音錄製中 {formatDuration(seconds * 1000)}
      </p>
      <button
        type="button"
        onClick={onCancel}
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-border-control bg-transparent px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
      >
        取消
      </button>
      <button
        type="button"
        onClick={() => recorderRef.current?.stop()}
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-accent-warn px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
      >
        <AppIcon icon={Square} className="h-5 w-5" />
        完成並送出語音
      </button>
    </div>
  );
}
