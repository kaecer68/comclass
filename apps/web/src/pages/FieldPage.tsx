import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import type { ProjectedRoomState } from '@comclass/contracts';
import { SessionWsClient } from '../lib/ws-client.js';
import { FieldSyncEngine, canSafelyLogout } from '@comclass/offline-sync';
import type { UploadHttpClient } from '@comclass/offline-sync';

export function FieldPage() {
  const { id: sessionId = '' } = useParams();
  const toast = useToast();
  const [wsToken, setWsToken] = useState('');
  const [room, setRoom] = useState<ProjectedRoomState | null>(null);
  const [pending, setPending] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [lastLocation, setLastLocation] = useState<{ lat: number; lng: number } | null>(null);
  const engineRef = useRef<FieldSyncEngine | null>(null);
  const clientRef = useRef<SessionWsClient | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    // 離線冷重開（sessionStorage 已清空）：先以本機快取 wsToken 復活外景端與 outbox 續傳
    const cachedRaw = localStorage.getItem(`comclass.field.${sessionId}`);
    let cachedToken: string | null = null;
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as { sessionId: string; token: string };
        if (cached.token) {
          cachedToken = cached.token;
          setWsToken(cached.token);
        }
      } catch {
        localStorage.removeItem(`comclass.field.${sessionId}`);
      }
    }
    const token = getToken();
    if (!token) {
      // 無登入憑證：僅能以快取 wsToken 續傳既有 outbox
      if (cachedToken) setWsToken(cachedToken);
      return;
    }
    let active = true;
    const enter = () =>
      void apiClient
        .enterSessionAsField(sessionId, token)
        .then((entered) => {
          if (!active) return;
          setWsToken(entered.wsToken);
          localStorage.setItem(
            `comclass.field.${sessionId}`,
            JSON.stringify({ sessionId, token: entered.wsToken }),
          );
        })
        .catch((error) => {
          toast.show({ title: '進入外景模式失敗', description: getErrorMessage(error), variant: 'error' });
        });
    enter();
    const onOnline = () => enter();
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
    };
  }, [sessionId]);

  useEffect(() => {
    if (!wsToken) return;
    const client = new SessionWsClient({ sessionId, token: wsToken, onState: setRoom });
    client.connect();
    clientRef.current = client;
    const http: UploadHttpClient = {
      init: (input) => apiClient.initFieldUpload(input, wsToken),
      sendChunk: (input) => apiClient.sendFieldChunk(input.assetId, input.offset, input.chunk, wsToken),
      finalize: async (input) => {
        await apiClient.finalizeFieldUpload(input.assetId, wsToken);
        return { assetId: input.assetId, status: 'scanning' };
      },
      status: (input) => apiClient.getFieldUploadStatus(input.assetId, wsToken),
    };
    const engine = new FieldSyncEngine({ http, authToken: () => wsToken, logger: (m) => console.warn(m) });
    engineRef.current = engine;
    engine.start();
    engine.counter.subscribe((stats) => {
      setPending(stats.pendingCount);
      setFailedCount(stats.failedCount);
    });
    void navigator.storage?.persist?.().catch(() => undefined);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      client.close();
      engine.stop();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [wsToken, sessionId]);

  async function capture(kind: 'photo' | 'video', file: File | undefined) {
    if (!file) return;
    if (kind === 'video' && file.size > 60 * 1024 * 1024) {
      toast.show({ title: '影片過大（限 15–30 秒）', variant: 'error' });
      return;
    }
    const location = gpsEnabled ? lastLocation : null;
    await engineRef.current?.enqueue({
      id: crypto.randomUUID(),
      sessionId,
      kind,
      blob: file,
      mimeType: file.type.split(';')[0]!.trim().toLowerCase() || (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
      caption: null,
      lat: location?.lat ?? null,
      lng: location?.lng ?? null,
      createdAt: Date.now(),
    });
    toast.show({ title: online ? '素材送出中' : '已離線暫存', variant: 'success' });
  }

  function toggleGps() {
    if (gpsEnabled) {
      setGpsEnabled(false);
      setLastLocation(null);
      return;
    }
    navigator.geolocation?.getCurrentPosition(
      (position) => {
        setLastLocation({ lat: position.coords.latitude, lng: position.coords.longitude });
        setGpsEnabled(true);
      },
      () => toast.show({ title: '無法取得定位', variant: 'error' }),
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  async function toggleVoiceNote() {
    if (recording) {
      mediaRecorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        void engineRef.current
          ?.enqueue({
            id: crypto.randomUUID(),
            sessionId,
            kind: 'voice',
            blob,
            mimeType: blob.type.split(';')[0]!.trim().toLowerCase() || 'audio/webm',
            caption: null,
            lat: gpsEnabled ? (lastLocation?.lat ?? null) : null,
            lng: gpsEnabled ? (lastLocation?.lng ?? null) : null,
            createdAt: Date.now(),
          })
          .then(() => toast.show({ title: online ? '語音送出中' : '已離線暫存', variant: 'success' }));
      };
      recorder.start();
      setRecording(true);
      // 15 秒自動停止（對應短影音級的輕量筆記）
      window.setTimeout(() => {
        if (mediaRecorderRef.current?.state === 'recording') recorder.stop();
      }, 15_000);
    } catch {
      toast.show({ title: '無法使用麥克風', variant: 'error' });
    }
  }

  const logoutBlocked = !canSafelyLogout({ pendingCount: pending, failedCount });

  useEffect(() => {
    if (!logoutBlocked) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [logoutBlocked]);

  return (
    <main data-theme="field" className="min-h-screen bg-surface-canvas px-4 py-4 text-text-primary">
      <section className="mx-auto grid max-w-xl gap-4">
        <GlassPanel className="rounded-3xl p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-accent-primary">外景採集</p>
              <h1 className="text-2xl font-bold">單手空投</h1>
            </div>
            <span
              className={`rounded-full px-3 py-2 text-sm font-semibold ${
                online ? 'bg-surface-panel' : 'bg-danger text-white'
              }`}
            >
              {online ? '線上同步中' : `離線暫存中（待上傳 ${pending} 筆）`}
            </span>
          </div>
          {room?.fieldTask ? (
            <div className="mt-4 rounded-2xl bg-surface-panel p-4">
              <p className="text-sm font-semibold text-accent-primary">目前任務</p>
              <p className="mt-1 text-xl font-bold">{room.fieldTask.text}</p>
            </div>
          ) : (
            <p className="mt-4 text-sm text-text-secondary">教師尚未指派任務，可自由拍攝上傳。</p>
          )}
        </GlassPanel>

        <div className="grid grid-cols-2 gap-3">
          <Button className="min-h-24 text-xl" onClick={() => photoInputRef.current?.click()}>
            拍照空投
          </Button>
          <Button className="min-h-24 text-xl" variant="secondary" onClick={() => videoInputRef.current?.click()}>
            錄影空投
          </Button>
        </div>
        <Button
          className="min-h-16 w-full text-lg"
          variant={recording ? 'danger' : 'ghost'}
          onClick={() => void toggleVoiceNote()}
        >
          {recording ? '停止語音筆記（最長 15 秒）' : '語音筆記'}
        </Button>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(event) => {
            void capture('photo', event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          className="hidden"
          onChange={(event) => {
            void capture('video', event.target.files?.[0]);
            event.target.value = '';
          }}
        />

        <div className="flex flex-wrap gap-2">
          <Button variant={gpsEnabled ? 'secondary' : 'ghost'} className="min-h-12" onClick={toggleGps}>
            {gpsEnabled ? `GPS 開（約略定位）` : '開啟粗略 GPS'}
          </Button>
          <Button variant="ghost" className="min-h-12" onClick={() => void engineRef.current?.syncNow()}>
            立即同步（{pending} 筆待傳）
          </Button>
          {failedCount > 0 ? (
            <>
              <Button
                variant="secondary"
                className="min-h-12"
                onClick={() => void engineRef.current?.retryFailed()}
              >
                重試失敗（{failedCount} 筆）
              </Button>
              <Button
                variant="danger"
                className="min-h-12"
                onClick={() => void engineRef.current?.discardFailed()}
              >
                捨棄失敗素材
              </Button>
            </>
          ) : null}
        </div>
        {logoutBlocked ? (
          <p className="rounded-xl bg-surface-panel px-4 py-3 text-sm font-semibold text-accent-danger">
            尚有 {pending + failedCount} 筆素材未送達，請同步完成後再離開，以免素材遺失。
          </p>
        ) : null}
      </section>
    </main>
  );
}
