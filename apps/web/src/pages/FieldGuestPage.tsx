import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mic, MicOff, PhoneOff, SwitchCamera, Video } from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import type { FieldGuestJoinResponse } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { useSessionWs } from '../lib/use-session-ws.js';
import type { MediaTransportSnapshot } from '../lib/media-transport/types.js';
import type { LiveKitMediaAdapter } from '../lib/media-transport/livekit-adapter.js';
import { AppIcon } from '../components/AppIcon.js';

const STATUS_LABEL = {
  waiting_preview: '等待主講老師核准',
  approved_on_stage: '已投放大屏直播中',
  disconnected: '連線已切斷',
} as const;

function statusCapsuleClass(status: keyof typeof STATUS_LABEL): string {
  if (status === 'approved_on_stage') return 'bg-accent-live-soft text-text-primary';
  if (status === 'disconnected') return 'bg-accent-warn-soft text-text-primary';
  return 'bg-surface-panel text-text-primary';
}

/**
 * P0-1 外景訪客公開入房頁（免校內帳號）。
 * 6 碼邀請碼／邀請連結入房後預設停留在等待區，僅主講教師核准才上大屏。
 */
export function FieldGuestPage() {
  const [searchParams] = useSearchParams();
  const initialCode = (searchParams.get('code') ?? '').replace(/\D/g, '').slice(0, 6);
  const [inviteToken] = useState(searchParams.get('token') ?? '');
  const [code, setCode] = useState(initialCode);
  const [guestLabel, setGuestLabel] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joined, setJoined] = useState<FieldGuestJoinResponse | null>(null);
  const [mediaStatus, setMediaStatus] = useState<'idle' | 'connecting' | 'live' | 'unavailable'>(
    'idle',
  );
  const [mediaHint, setMediaHint] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [cameraCount, setCameraCount] = useState(0);
  const adapterRef = useRef<LiveKitMediaAdapter | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const attachedTrackRef = useRef<
    MediaTransportSnapshot['participants'][number]['cameraTrack']
  >(undefined);

  const { state, connection } = useSessionWs({
    sessionId: joined?.sessionId,
    token: joined?.wsToken,
    enabled: Boolean(joined),
  });

  useEffect(() => {
    if (!joined) {
      setMediaStatus('idle');
      setMediaHint(null);
      return;
    }
    const livekit = joined.livekit;
    const canUseCamera =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function';
    if (!livekit || !canUseCamera) {
      setMediaStatus('unavailable');
      setMediaHint(
        !livekit
          ? '這堂課目前尚未開啟即時影像，你仍會留在等待區，主講老師可隨時與你聯繫。'
          : '此裝置無法開啟攝影機；你可以稍後再試，或請主講老師協助。',
      );
      return;
    }
    let cancelled = false;
    setMediaStatus('connecting');
    setMediaHint(null);
    void import('../lib/media-transport/livekit-adapter.js').then(async ({ LiveKitMediaAdapter }) => {
      if (cancelled) return;
      const adapter = new LiveKitMediaAdapter();
      adapterRef.current = adapter;
      const unsubscribe = adapter.subscribe((snapshot) => {
        if (cancelled) return;
        const local = snapshot.participants.find((participant) => participant.isLocal);
        const track = local?.cameraTrack;
        if (track && videoRef.current && attachedTrackRef.current !== track) {
          attachedTrackRef.current = track;
          track.attach(videoRef.current);
        }
      });
      try {
        await adapter.connect({
          url: livekit.url,
          token: livekit.token,
          canPublish: true,
          micEnabled: true,
          cameraEnabled: true,
          receiveVideo: false,
        });
        if (cancelled) {
          unsubscribe();
          adapter.dispose();
          return;
        }
        setMediaStatus('live');
        setMicEnabled(true);
        await adapter.refreshDevices();
        setCameraCount(adapter.getSnapshot().devices.cameras.length);
        setCameraIndex(0);
      } catch (error) {
        if (cancelled) return;
        setMediaStatus('unavailable');
        setMediaHint('目前無法開啟攝影機，你仍會留在等待區，請確認瀏覽器已允許使用鏡頭。');
        void error;
        unsubscribe();
        adapter.dispose();
        if (adapterRef.current === adapter) adapterRef.current = null;
      }
    });
    return () => {
      cancelled = true;
      attachedTrackRef.current = undefined;
      adapterRef.current?.dispose();
      adapterRef.current = null;
    };
  }, [joined]);

  const selfStatus = state?.fieldGuest?.selfStatus;
  const displayStatus =
    selfStatus ?? (joined && connection === 'disconnected' ? 'disconnected' : 'waiting_preview');

  useEffect(() => {
    if (displayStatus !== 'disconnected') return;
    adapterRef.current?.dispose();
    adapterRef.current = null;
  }, [displayStatus]);

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (joining) return;
    if (!inviteToken && code.length !== 6) {
      setJoinError('請輸入 6 碼邀請碼');
      return;
    }
    if (!guestLabel.trim()) {
      setJoinError('請輸入暱稱或單位');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const result = await apiClient.joinFieldGuest({
        ...(inviteToken ? { token: inviteToken } : { code }),
        guestLabel: guestLabel.trim(),
      });
      setJoined(result);
    } catch (error) {
      setJoinError(getErrorMessage(error));
    } finally {
      setJoining(false);
    }
  }

  async function handleToggleMic() {
    const next = !micEnabled;
    setMicEnabled(next);
    await adapterRef.current?.setMicrophoneEnabled(next);
  }

  async function handleSwitchCamera() {
    const adapter = adapterRef.current;
    if (!adapter) return;
    await adapter.refreshDevices();
    const cameras = adapter.getSnapshot().devices.cameras;
    setCameraCount(cameras.length);
    if (cameras.length <= 1) {
      setMediaHint('此裝置目前只有一個鏡頭，無法切換。');
      return;
    }
    const nextIndex = (cameraIndex + 1) % cameras.length;
    setCameraIndex(nextIndex);
    await adapter.switchDevice('camera', cameras[nextIndex]!.deviceId);
  }

  function handleLeave() {
    adapterRef.current?.dispose();
    adapterRef.current = null;
    attachedTrackRef.current = undefined;
    setJoined(null);
    setMediaStatus('idle');
    setMediaHint(null);
  }

  if (!joined) {
    return (
      <main data-theme="field" className="min-h-screen bg-surface-canvas px-4 py-6 text-text-primary">
        <section className="mx-auto grid max-w-md gap-4">
          <GlassPanel className="rounded-3xl p-5">
            <p className="text-sm font-bold text-accent-primary">外景即時直播</p>
            <h1 className="mt-1 text-2xl font-bold">加入外景直播</h1>
            <p className="mt-2 text-sm text-text-secondary">
              輸入主講老師提供的 6 碼邀請碼與暱稱，連線後會先停留在等待區，經主講老師核准才會出現在教室大屏。
            </p>
            <form className="mt-4 grid gap-4" onSubmit={(event) => void handleJoin(event)}>
              {inviteToken ? (
                <p className="rounded-xl bg-surface-panel px-3 py-2 text-sm font-semibold">
                  邀請連結已帶入
                </p>
              ) : (
                <label className="grid gap-1 text-sm font-semibold">
                  6 碼邀請碼
                  <input
                    aria-label="6 碼邀請碼"
                    className="min-h-12 w-full rounded-xl border border-border-subtle bg-surface-canvas px-4 text-center text-2xl tracking-[0.4em]"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    placeholder="000000"
                  />
                </label>
              )}
              <label className="grid gap-1 text-sm font-semibold">
                暱稱或單位
                <input
                  aria-label="暱稱或單位"
                  className="min-h-12 w-full rounded-xl border border-border-subtle bg-surface-canvas px-4"
                  value={guestLabel}
                  maxLength={40}
                  onChange={(event) => setGuestLabel(event.target.value)}
                  placeholder="例如：科博館解說員"
                />
              </label>
              {joinError ? (
                <p role="alert" className="rounded-xl bg-accent-warn-soft px-3 py-2 text-sm font-semibold">
                  {joinError}
                </p>
              ) : null}
              <Button
                type="submit"
                className="min-h-16 w-full justify-center text-lg"
                disabled={joining || (!inviteToken && code.length !== 6) || !guestLabel.trim()}
              >
                {joining ? '正在連線…' : '加入直播'}
              </Button>
            </form>
          </GlassPanel>
        </section>
      </main>
    );
  }

  return (
    <main
      data-theme="field"
      className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-surface-canvas text-text-primary"
    >
      <div className="relative flex-1">
        <video
          ref={videoRef}
          data-testid="field-guest-viewfinder"
          className="h-full min-h-[60dvh] w-full bg-surface-panel object-cover"
          autoPlay
          muted
          playsInline
        />
        {mediaStatus !== 'live' ? (
          <div
            data-testid="field-guest-degrade"
            className="absolute inset-0 grid place-items-center bg-surface-panel p-6 text-center"
          >
            <div className="grid max-w-sm gap-2">
              <AppIcon icon={Video} />
              <p className="text-lg font-bold">
                {mediaStatus === 'connecting' ? '正在準備鏡頭…' : '鏡頭尚未開啟'}
              </p>
              <p className="text-base text-text-secondary">
                {mediaHint ??
                  '鏡頭準備中，你可以繼續留在等待區，主講老師核准後畫面會同步到教室大屏。'}
              </p>
            </div>
          </div>
        ) : null}
        <div className="absolute inset-x-0 top-0 flex flex-wrap items-center justify-between gap-2 p-3">
          <span
            data-testid="field-guest-status"
            className={`rounded-full px-3 py-2 text-sm font-bold ${statusCapsuleClass(displayStatus)}`}
          >
            {STATUS_LABEL[displayStatus]}
          </span>
          <span className="rounded-full bg-surface-panel px-3 py-2 text-sm font-semibold">
            {joined.guestLabel}
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-20 px-3">
          <p
            data-testid="field-guest-task"
            className="rounded-2xl bg-surface-glass-strong px-4 py-3 text-base font-semibold text-text-primary"
          >
            {state?.fieldTask?.text
              ? `主講老師指令：${state.fieldTask.text}`
              : '等待主講老師指派任務'}
          </p>
          {displayStatus === 'disconnected' ? (
            <p role="alert" className="mt-2 rounded-2xl bg-accent-warn-soft px-4 py-3 text-sm font-semibold text-text-primary">
              連線已切斷，請重新向主講老師取得新的邀請。
            </p>
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 border-t border-border-subtle bg-surface-elevated p-3">
        <Button
          variant="secondary"
          className="min-h-16 min-w-16 justify-center"
          aria-label="切換前後鏡頭"
          onClick={() => void handleSwitchCamera()}
        >
          <AppIcon icon={SwitchCamera} />
          切換鏡頭
          {cameraCount > 1 ? <span className="sr-only">（{cameraCount} 個鏡頭）</span> : null}
        </Button>
        <Button
          variant={micEnabled ? 'secondary' : 'lock'}
          className="min-h-16 min-w-16 justify-center"
          aria-label={micEnabled ? '麥克風靜音' : '開啟麥克風'}
          onClick={() => void handleToggleMic()}
        >
          <AppIcon icon={micEnabled ? Mic : MicOff} />
          {micEnabled ? '麥克風靜音' : '開啟麥克風'}
        </Button>
        <Button
          variant="danger"
          className="min-h-16 min-w-16 justify-center"
          aria-label="離開直播"
          onClick={handleLeave}
        >
          <AppIcon icon={PhoneOff} />
          離開直播
        </Button>
      </div>
    </main>
  );
}
