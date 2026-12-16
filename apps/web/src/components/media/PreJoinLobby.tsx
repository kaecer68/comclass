import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Video, VideoOff, X } from 'lucide-react';
import { Button, GlassPanel } from '@comclass/ui';
import { AppIcon } from '../AppIcon.js';
import {
  listMediaDevices,
  stopMediaStream,
  supportsSpeakerSelection,
  type MediaDeviceInventory,
} from './media-devices.js';
import {
  evaluateNetworkPreflight,
  preflightStatusClass,
  startNetworkPreflight,
  type NetworkPreflightResult,
} from '../../lib/media-transport/network-preflight.js';

export interface PreJoinOptions {
  /** 進房後要不要開麥克風。 */
  micEnabled: boolean;
  /** 進房後要不要開攝影機。 */
  cameraEnabled: boolean;
  cameraDeviceId?: string;
  microphoneDeviceId?: string;
  speakerDeviceId?: string;
}

export interface PreJoinLobbyProps {
  /** 旁聽者進房後不能發布；true 時麥克風控制要鎖住。 */
  canPublish?: boolean;
  /** 取消預檢：一定要停掉所有預覽 track，不能讓相機燈一直亮著。 */
  onCancel: () => void;
  /** 立即加入：把使用者選好的裝置與開關交給外層。 */
  onJoin: (options: PreJoinOptions) => void;
  /** 連線中：避免重複點擊加入而重開房間。 */
  joining?: boolean;
  /** 後端 token 端點回報的 TURN over TLS 狀態。 */
  turnTlsEnabled?: boolean;
}

const EMPTY_DEVICES: MediaDeviceInventory = { cameras: [], microphones: [], speakers: [] };

/**
 * 進房前的預檢區：先看得到自己、可以換裝置、可以決定要不要開麥克風與攝影機，
 * 再按「立即加入」才真的進房。取消時會把所有預覽 track 停掉。
 */
export function PreJoinLobby({
  canPublish = true,
  onCancel,
  onJoin,
  joining = false,
  turnTlsEnabled = false,
}: PreJoinLobbyProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [streamVersion, setStreamVersion] = useState(0);
  const [preflight, setPreflight] = useState<NetworkPreflightResult>(() =>
    evaluateNetworkPreflight({ micAvailable: false, turnTlsEnabled }),
  );
  const [devices, setDevices] = useState<MediaDeviceInventory>(EMPTY_DEVICES);
  const [cameraId, setCameraId] = useState('');
  const [microphoneId, setMicrophoneId] = useState('');
  const [speakerId, setSpeakerId] = useState('');
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [speakerFallback, setSpeakerFallback] = useState<string | null>(null);

  /** 把預覽用的 stream 掛到畫面上。 */
  function applyPreview(stream: MediaStream) {
    const element = videoRef.current;
    if (element) element.srcObject = stream;
  }

  /** 換掉同一種 kind 的舊 track，並停掉舊 track（避免相機燈亮著）。 */
  function replaceTrack(kind: 'video' | 'audio', next: MediaStreamTrack) {
    const stream = streamRef.current;
    if (!stream) return;
    for (const track of stream.getTracks()) {
      if (track.kind !== kind) continue;
      stream.removeTrack(track);
      track.stop();
    }
    stream.addTrack(next);
    applyPreview(stream);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (cancelled) {
          stopMediaStream(media);
          return;
        }
        streamRef.current = media;
        applyPreview(media);
        setPreviewReady(true);
        const inventory = await listMediaDevices();
        if (cancelled) return;
        setDevices(inventory);
        setCameraId(inventory.cameras[0]?.deviceId ?? '');
        setMicrophoneId(inventory.microphones[0]?.deviceId ?? '');
        setSpeakerId(inventory.speakers[0]?.deviceId ?? '');
      } catch {
        if (!cancelled) {
          setError('無法開啟攝影機與麥克風，請在瀏覽器允許權限後再試一次。');
        }
      }
    })();
    return () => {
      cancelled = true;
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    const controller = startNetworkPreflight({
      stream: previewReady ? streamRef.current : null,
      turnTlsEnabled,
      onUpdate: setPreflight,
    });
    return () => controller.stop();
  }, [previewReady, streamVersion, turnTlsEnabled]);

  function toggleMic() {
    const next = !micEnabled;
    setMicEnabled(next);
    for (const track of streamRef.current?.getAudioTracks() ?? []) {
      track.enabled = next;
    }
  }

  function toggleCamera() {
    const next = !cameraEnabled;
    setCameraEnabled(next);
    for (const track of streamRef.current?.getVideoTracks() ?? []) {
      track.enabled = next;
    }
  }

  async function changeCamera(deviceId: string) {
    setCameraId(deviceId);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId } },
      });
      const track = media.getVideoTracks()[0];
      if (!track) return;
      track.enabled = cameraEnabled;
      replaceTrack('video', track);
      for (const extra of media.getTracks()) {
        if (extra !== track) extra.stop();
      }
    } catch {
      setError('無法切換攝影機，請再試一次。');
    }
  }

  async function changeMicrophone(deviceId: string) {
    setMicrophoneId(deviceId);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } },
      });
      const track = media.getAudioTracks()[0];
      if (!track) return;
      track.enabled = micEnabled;
      replaceTrack('audio', track);
      setStreamVersion((version) => version + 1);
      for (const extra of media.getTracks()) {
        if (extra !== track) extra.stop();
      }
    } catch {
      setError('無法切換麥克風，請再試一次。');
    }
  }

  async function changeSpeaker(deviceId: string) {
    setSpeakerId(deviceId);
    setSpeakerFallback(null);
    if (!supportsSpeakerSelection()) {
      setSpeakerFallback('此瀏覽器不支援切換喇叭，請到系統的輸出裝置設定調整。');
      return;
    }
    const element = videoRef.current as
      | (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (!element?.setSinkId) {
      setSpeakerFallback('此瀏覽器不支援切換喇叭，請到系統的輸出裝置設定調整。');
      return;
    }
    try {
      await element.setSinkId(deviceId);
    } catch {
      setSpeakerFallback('切換喇叭失敗，請到系統的輸出裝置設定調整。');
    }
  }

  function cancel() {
    // 先停掉預覽 track，再通知外層關閉預檢區。
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setPreviewReady(false);
    onCancel();
  }

  function join() {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setPreviewReady(false);
    onJoin({
      micEnabled: canPublish ? micEnabled : false,
      cameraEnabled: cameraEnabled,
      cameraDeviceId: cameraId || undefined,
      microphoneDeviceId: microphoneId || undefined,
      speakerDeviceId: speakerId || undefined,
    });
  }

  return (
    <GlassPanel className="rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">加入課堂視訊</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" className="min-h-12" disabled={joining} onClick={cancel}>
            <AppIcon icon={X} />
            取消
          </Button>
          <Button className="min-h-12" disabled={joining} onClick={join}>
            {joining ? '加入中…' : '立即加入'}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-sm text-text-secondary">
        先確認畫面與聲音，沒問題再按「立即加入」。
      </p>

      <div
        className="mt-3 grid gap-2 rounded-2xl border border-border-subtle bg-surface-panel p-3"
        aria-label="加入前網路檢查"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">加入前網路檢查</p>
          <p className="text-xs text-text-secondary">僅供參考，不會阻擋加入</p>
        </div>
        <ul className="grid gap-2 sm:grid-cols-3">
          {preflight.indicators.map((indicator) => (
            <li key={indicator.key} className="flex min-w-0 items-start gap-2 text-sm">
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${preflightStatusClass(indicator.status)}`}
              />
              <span className="text-text-secondary">{indicator.label}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-1">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>麥克風音量</span>
            <span>
              {preflight.microphone.available
                ? `${Math.round(preflight.microphone.level * 100)}%`
                : '尚未取得'}
            </span>
          </div>
          <div
            role="meter"
            aria-label="麥克風音量"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(preflight.microphone.level * 100)}
            className="h-2 overflow-hidden rounded-full bg-surface-canvas"
          >
            <div
              className={`h-full rounded-full ${preflightStatusClass(preflight.microphone.status)}`}
              style={{ width: `${Math.round(preflight.microphone.level * 100)}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3">
        <div className="relative overflow-hidden rounded-2xl border border-border-subtle bg-surface-elevated">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="攝影機預覽"
            className="aspect-video w-full bg-surface-canvas object-cover"
          />
          {!cameraEnabled ? (
            <p className="absolute inset-0 grid place-items-center text-sm font-semibold text-text-secondary">
              攝影機已關閉
            </p>
          ) : null}
        </div>

        <div className="grid content-start gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant={micEnabled ? 'secondary' : 'danger'}
              className="min-h-12"
              aria-pressed={micEnabled}
              disabled={!canPublish}
              onClick={toggleMic}
            >
              <AppIcon icon={micEnabled ? Mic : MicOff} />
              {micEnabled ? '麥克風開啟' : '麥克風關閉'}
            </Button>
            <Button
              variant={cameraEnabled ? 'secondary' : 'danger'}
              className="min-h-12"
              aria-pressed={cameraEnabled}
              onClick={toggleCamera}
            >
              <AppIcon icon={cameraEnabled ? Video : VideoOff} />
              {cameraEnabled ? '攝影機開啟' : '攝影機關閉'}
            </Button>
          </div>
          {!canPublish ? (
            <p className="text-sm text-text-secondary">
              你目前是旁聽，進房後麥克風會由教師授權才能開啟。
            </p>
          ) : null}

          <label className="grid gap-1 text-sm font-semibold">
            攝影機
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={cameraId}
              onChange={(event) => void changeCamera(event.target.value)}
            >
              {devices.cameras.length === 0 ? <option value="">找不到攝影機</option> : null}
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
              value={microphoneId}
              onChange={(event) => void changeMicrophone(event.target.value)}
            >
              {devices.microphones.length === 0 ? <option value="">找不到麥克風</option> : null}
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
              value={speakerId}
              onChange={(event) => void changeSpeaker(event.target.value)}
            >
              {devices.speakers.length === 0 ? <option value="">找不到喇叭</option> : null}
              {devices.speakers.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
          </label>
          {speakerFallback ? (
            <p className="text-sm text-text-secondary">{speakerFallback}</p>
          ) : null}
          {error ? <p className="text-sm text-accent-danger">{error}</p> : null}
        </div>
      </div>

    </GlassPanel>
  );
}
