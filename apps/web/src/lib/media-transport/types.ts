import type { TeacherMediaPresence } from '../../components/media-room-status.js';
import type {
  MediaConnectionState,
  MediaParticipantView,
} from '../../components/media/media-participant.js';
import type {
  MediaDeviceInventory,
  MediaDeviceKind,
} from '../../components/media/media-devices.js';

/** 與底層 SFU 無關的媒體品質等級。 */
export type MediaQualityLevel = 'unknown' | 'excellent' | 'good' | 'poor' | 'lost';

/** 網路降級模式；normal 為預設，audio_priority 保留給 Wave 2 韌性底座。 */
export type MediaDegradeMode = 'normal' | 'audio_priority';

/**
 * 加入媒體傳輸層的選項。
 *
 * Wave 2 會在此擴充 fallback transport、重連預算與降級策略，
 * 呼叫端只需傳這個型別，不需要再次改動介面。
 */
export interface MediaJoinOptions {
  /** 由後端 LiveKit／媒體服務簽發的連線位置。 */
  url: string;
  /** 由後端簽發的短期連線權杖。 */
  token: string;
  /** 後端授予的發布權限（旁聽者為 false）。 */
  canPublish: boolean;
  /** 進房後是否開啟麥克風。 */
  micEnabled?: boolean;
  /** 進房後是否開啟攝影機。 */
  cameraEnabled?: boolean;
  cameraDeviceId?: string;
  microphoneDeviceId?: string;
  speakerDeviceId?: string;
  /** Wave 2 預留：降級模式。 */
  degradeMode?: MediaDegradeMode;
  /** Wave 2 預留：允許的備援傳輸順序（例如 sfu、relay、p2p）。 */
  fallbackTransports?: readonly string[];
  /** Wave 2 預留：最大重連次數。 */
  reconnectAttempts?: number;
}

/** 媒體傳輸層對 UI 提供的不可變狀態快照。 */
export interface MediaTransportSnapshot {
  stage: 'idle' | 'joined';
  connection: MediaConnectionState;
  canPublish: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  teacherPresence: TeacherMediaPresence;
  participants: MediaParticipantView[];
  devices: MediaDeviceInventory;
  activeDevices: {
    cameraId?: string;
    microphoneId?: string;
    speakerId?: string;
  };
  quality: MediaQualityLevel;
  degradeMode: MediaDegradeMode;
  error: string | null;
  screenShareSupported: boolean;
}

/** 課堂媒體傳輸埠：所有課堂頁面只透過這個介面使用視訊能力。 */
export interface ClassroomMediaPort {
  connect(options: MediaJoinOptions): Promise<void>;
  disconnect(): void;
  setMicrophoneEnabled(enabled: boolean): Promise<void>;
  setCameraEnabled(enabled: boolean): Promise<void>;
  setScreenShareEnabled(enabled: boolean): Promise<void>;
  switchDevice(kind: MediaDeviceKind, deviceId: string): Promise<void>;
  refreshDevices(): Promise<void>;
  setDegradeMode(mode: MediaDegradeMode): void;
  getSnapshot(): MediaTransportSnapshot;
  subscribe(listener: (snapshot: MediaTransportSnapshot) => void): () => void;
  dispose(): void;
}
