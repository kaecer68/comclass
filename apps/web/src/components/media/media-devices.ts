/**
 * 攝影機／麥克風／喇叭的裝置處理。
 *
 * 進房前用瀏覽器原生 API 預檢與切換，進房後交給 livekit-client 的
 * switchActiveDevice；這裡只放瀏覽器層的薄包裝，方便測試取代。
 */

export type MediaDeviceKind = 'camera' | 'microphone' | 'speaker';

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}

export interface MediaDeviceInventory {
  cameras: MediaDeviceOption[];
  microphones: MediaDeviceOption[];
  speakers: MediaDeviceOption[];
}

export const EMPTY_DEVICE_INVENTORY: MediaDeviceInventory = {
  cameras: [],
  microphones: [],
  speakers: [],
};

const DEVICE_FALLBACK_LABELS: Record<MediaDeviceKind, string> = {
  camera: '攝影機',
  microphone: '麥克風',
  speaker: '喇叭',
};

/** 瀏覽器是否支援分享螢幕畫面；不支援時要直接說清楚，不要留一個沒反應的按鈕。 */
export function supportsScreenShare(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  );
}

/** 瀏覽器是否支援切換喇叭輸出（HTMLMediaElement.setSinkId）。 */
export function supportsSpeakerSelection(): boolean {
  return (
    typeof HTMLMediaElement !== 'undefined' &&
    'setSinkId' in HTMLMediaElement.prototype
  );
}

/** 讀取可用的攝影機／麥克風／喇叭；權限尚未允許時瀏覽器會回空標籤。 */
export async function listMediaDevices(): Promise<MediaDeviceInventory> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return EMPTY_DEVICE_INVENTORY;
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inventory: MediaDeviceInventory = {
    cameras: [],
    microphones: [],
    speakers: [],
  };
  devices.forEach((device, index) => {
    const label = device.label.trim();
    if (device.kind === 'videoinput') {
      inventory.cameras.push({
        deviceId: device.deviceId,
        label: label || `${DEVICE_FALLBACK_LABELS.camera} ${index + 1}`,
        kind: 'camera',
      });
      return;
    }
    if (device.kind === 'audioinput') {
      inventory.microphones.push({
        deviceId: device.deviceId,
        label: label || `${DEVICE_FALLBACK_LABELS.microphone} ${index + 1}`,
        kind: 'microphone',
      });
      return;
    }
    if (device.kind === 'audiooutput') {
      inventory.speakers.push({
        deviceId: device.deviceId,
        label: label || `${DEVICE_FALLBACK_LABELS.speaker} ${index + 1}`,
        kind: 'speaker',
      });
    }
  });
  return inventory;
}

/** 停止預覽用的所有 track；取消預檢時一定要呼叫，避免相機燈一直亮著。 */
export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // 已經停止的 track 再停止一次不會造成問題，略過即可。
    }
  }
}
