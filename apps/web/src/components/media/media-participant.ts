import type { MediaLayout, MediaView } from './media-layout.js';

/**
 * 參與者卡片需要的最小資訊。
 *
 * track 只用 attach／detach 兩個方法描述，讓這一層不必依賴 livekit-client，
 * 元件測試可以用假的 track 取代。
 */
export interface AttachableTrack {
  attach: (element?: HTMLMediaElement) => HTMLMediaElement;
  detach: (
    element?: HTMLMediaElement,
  ) => HTMLMediaElement | HTMLMediaElement[];
}

/** 連線狀態：已連線／連線中／重連中／已中斷。 */
export type MediaConnectionState = 'connected' | 'connecting' | 'reconnecting' | 'disconnected';

export const MEDIA_CONNECTION_LABELS: Record<MediaConnectionState, string> = {
  connected: '已連線',
  connecting: '連線中',
  reconnecting: '重連中',
  disconnected: '連線中斷',
};

export interface MediaParticipantView {
  /** LiveKit 參與者識別碼（唯一）。 */
  identity: string;
  /** 顯示名稱：教師是姓名，學生是匿名代號。 */
  name: string;
  /** 節點角色（lead／co_teacher／student…）。 */
  role: string;
  /** 是否為自己。 */
  isLocal: boolean;
  /** 是否為老師（lead 或 co_teacher）。 */
  isTeacher: boolean;
  /** 是否正在說話（ActiveSpeakersChanged）。 */
  isSpeaking: boolean;
  /** 麥克風是否開啟。 */
  micEnabled: boolean;
  /** 攝影機是否開啟。 */
  cameraEnabled: boolean;
  /** 是否正在分享螢幕畫面。 */
  screenSharing: boolean;
  /** 攝影機軌。 */
  cameraTrack?: AttachableTrack;
  /** 螢幕分享軌。 */
  screenTrack?: AttachableTrack;
  /** 麥克風軌（遠端音訊需要掛到音訊元素才會播放）。 */
  audioTrack?: AttachableTrack;
  /** 連線狀態。 */
  connection: MediaConnectionState;
}

function uniqueByIdentity(participants: MediaParticipantView[]): MediaParticipantView[] {
  const seen = new Set<string>();
  return participants.filter((participant) => {
    if (seen.has(participant.identity)) return false;
    seen.add(participant.identity);
    return true;
  });
}

/**
 * 依版面模式挑出要顯示的參與者。
 *
 * - side-by-side：老師、正在說話的學生與自己（教材旁的小視訊）
 * - pip：正在說話者優先，其次老師（浮動小窗只放一張）
 * - fullscreen：格狀看全部；演講者看則把主講者排第一
 */
export function selectStageParticipants(
  participants: MediaParticipantView[],
  layout: MediaLayout,
  view: MediaView,
): MediaParticipantView[] {
  const teachers = participants.filter((participant) => participant.isTeacher);
  const speakers = participants.filter((participant) => participant.isSpeaking);
  const local = participants.filter((participant) => participant.isLocal);
  // 分享螢幕畫面的人要自動上主舞台，不論是老師還是學生。
  const sharing = participants.filter((participant) => participant.screenTrack);

  if (layout === 'pip') {
    const primary = speakers[0] ?? sharing[0] ?? teachers[0] ?? participants[0];
    return primary ? [primary] : [];
  }

  if (layout === 'fullscreen') {
    if (view === 'grid') return participants;
    const ordered = [
      ...sharing,
      ...speakers,
      ...teachers,
      ...participants.filter(
        (participant) =>
          !participant.isSpeaking && !participant.isTeacher && !participant.screenTrack,
      ),
    ];
    return uniqueByIdentity(ordered);
  }

  return uniqueByIdentity([...sharing, ...teachers, ...speakers, ...local]);
}

/** 螢幕分享的軌要自動上主舞台；本機或遠端都一樣。 */
export function findScreenShareParticipant(
  participants: MediaParticipantView[],
): MediaParticipantView | undefined {
  return participants.find((participant) => Boolean(participant.screenTrack));
}
