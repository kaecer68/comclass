import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient, getErrorMessage, getToken } from '../api-client.js';
import type { PreJoinOptions } from '../../components/media/PreJoinLobby.js';
import type { MediaDeviceKind } from '../../components/media/media-devices.js';
import { LiveKitMediaAdapter } from './livekit-adapter.js';
import type {
  ClassroomMediaPort,
  MediaTransportSnapshot,
} from './types.js';

export interface ClassroomMediaStatus extends MediaTransportSnapshot {
  busy: boolean;
  lobbyOpen: boolean;
  lobbyCanPublish: boolean;
}

export interface ClassroomMediaActions {
  openLobby: () => Promise<void>;
  join: (options?: PreJoinOptions) => Promise<void>;
  cancelLobby: () => void;
  leave: () => void;
  toggleMic: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  changeDevice: (kind: MediaDeviceKind, deviceId: string) => Promise<void>;
  /** 手動恢復完整視訊（離開語音優先降級）。 */
  restoreFullVideo: () => void;
  /** 一鍵重新連線，保留課堂內容與最後一次加入選項。 */
  reconnect: () => Promise<void>;
}

interface JoinTicket {
  url: string;
  token: string;
  canPublish: boolean;
  turnTlsEnabled: boolean;
}

export interface UseClassroomMediaResult {
  status: ClassroomMediaStatus;
  participants: MediaTransportSnapshot['participants'];
  devices: MediaTransportSnapshot['devices'];
  activeDevices: MediaTransportSnapshot['activeDevices'];
  actions: ClassroomMediaActions;
}

/**
 * 課堂媒體 React Hook。
 *
 * 課堂頁面只透過這個 Hook 取得媒體狀態與動作，不直接依賴 LiveKit；
 * 底層實作由 ClassroomMediaPort 封裝，Wave 2 可替換傳輸層而不改頁面。
 */
export function useClassroomMedia(input: {
  sessionId: string;
  sessionToken?: string;
  sessionStatus?: string;
  /** 教室內學生可設 false，省下視訊頻寬；預設 true。 */
  receiveVideo?: boolean;
}): UseClassroomMediaResult {
  const { sessionId, sessionToken, sessionStatus, receiveVideo = true } = input;
  const adapterRef = useRef<ClassroomMediaPort | null>(null);
  if (!adapterRef.current) adapterRef.current = new LiveKitMediaAdapter();
  const adapter = adapterRef.current;
  const ticketRef = useRef<JoinTicket | null>(null);
  const [snapshot, setSnapshot] = useState<MediaTransportSnapshot>(() => adapter.getSnapshot());
  const [busy, setBusy] = useState(false);
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyCanPublish, setLobbyCanPublish] = useState(true);
  const [ticketTurnTlsEnabled, setTicketTurnTlsEnabled] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = adapter.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      adapter.dispose();
    };
  }, [adapter]);

  const requestToken = useCallback(async (): Promise<JoinTicket> => {
    const token = getToken();
    if (!token && !sessionToken) {
      throw new Error('請先登入或重新進入課堂。');
    }
    const issued = await apiClient.getLiveKitToken(sessionId, token, sessionToken);
    return {
      url: issued.url,
      token: issued.token,
      canPublish: issued.canPublish,
      turnTlsEnabled: Boolean(issued.turnTlsEnabled),
    };
  }, [sessionId, sessionToken]);

  const openLobby = useCallback(async () => {
    setBusy(true);
    setLocalError(null);
    try {
      const ticket = await requestToken();
      ticketRef.current = ticket;
      setLobbyCanPublish(ticket.canPublish);
      setTicketTurnTlsEnabled(ticket.turnTlsEnabled);
      setLobbyOpen(true);
    } catch (cause) {
      setLocalError(getErrorMessage(cause));
      throw cause;
    } finally {
      setBusy(false);
    }
  }, [requestToken]);

  const join = useCallback(
    async (options?: PreJoinOptions) => {
      setBusy(true);
      setLocalError(null);
      try {
        const ticket = ticketRef.current ?? (await requestToken());
        ticketRef.current = ticket;
        setTicketTurnTlsEnabled(ticket.turnTlsEnabled);
        await adapter.connect({
          url: ticket.url,
          token: ticket.token,
          canPublish: ticket.canPublish,
          turnTlsEnabled: ticket.turnTlsEnabled,
          micEnabled: options?.micEnabled,
          cameraEnabled: options?.cameraEnabled,
          cameraDeviceId: options?.cameraDeviceId,
          microphoneDeviceId: options?.microphoneDeviceId,
          speakerDeviceId: options?.speakerDeviceId,
          receiveVideo,
        });
        setLobbyOpen(false);
      } catch (cause) {
        setLocalError(getErrorMessage(cause));
        setLobbyOpen(false);
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [adapter, requestToken, receiveVideo],
  );

  const cancelLobby = useCallback(() => {
    setLobbyOpen(false);
  }, []);

  const leave = useCallback(() => {
    adapter.disconnect();
    ticketRef.current = null;
    setTicketTurnTlsEnabled(false);
    setLobbyOpen(false);
  }, [adapter]);

  const toggleMic = useCallback(async () => {
    const current = adapter.getSnapshot();
    await adapter.setMicrophoneEnabled(!current.micEnabled);
  }, [adapter]);

  const toggleCamera = useCallback(async () => {
    const current = adapter.getSnapshot();
    await adapter.setCameraEnabled(!current.cameraEnabled);
  }, [adapter]);

  const toggleScreenShare = useCallback(async () => {
    const current = adapter.getSnapshot();
    await adapter.setScreenShareEnabled(!current.screenSharing);
  }, [adapter]);

  const changeDevice = useCallback(
    async (kind: MediaDeviceKind, deviceId: string) => {
      await adapter.switchDevice(kind, deviceId);
    },
    [adapter],
  );

  const restoreFullVideo = useCallback(() => {
    adapter.setDegradeMode('normal');
  }, [adapter]);

  const reconnect = useCallback(async () => {
    setBusy(true);
    setLocalError(null);
    try {
      const ticket = await requestToken();
      ticketRef.current = ticket;
      setTicketTurnTlsEnabled(ticket.turnTlsEnabled);
      const current = adapter.getSnapshot();
      await adapter.reconnect({
        url: ticket.url,
        token: ticket.token,
        canPublish: ticket.canPublish,
        turnTlsEnabled: ticket.turnTlsEnabled,
        micEnabled: current.micEnabled,
        cameraEnabled: current.cameraEnabled,
        cameraDeviceId: current.activeDevices.cameraId,
        microphoneDeviceId: current.activeDevices.microphoneId,
        speakerDeviceId: current.activeDevices.speakerId,
        degradeMode: current.degradeMode,
        receiveVideo: current.receiveVideo,
      });
    } catch (cause) {
      setLocalError(getErrorMessage(cause));
      throw cause;
    } finally {
      setBusy(false);
    }
  }, [adapter, requestToken]);

  useEffect(() => {
    if (sessionStatus !== 'ended') return;
    adapter.disconnect();
    ticketRef.current = null;
    setLobbyOpen(false);
  }, [adapter, sessionStatus]);

  const actions = useMemo<ClassroomMediaActions>(
    () => ({
      openLobby,
      join,
      cancelLobby,
      leave,
      toggleMic,
      toggleCamera,
      toggleScreenShare,
      changeDevice,
      restoreFullVideo,
      reconnect,
    }),
    [
      openLobby,
      join,
      cancelLobby,
      leave,
      toggleMic,
      toggleCamera,
      toggleScreenShare,
      changeDevice,
      restoreFullVideo,
      reconnect,
    ],
  );

  const status = useMemo<ClassroomMediaStatus>(
    () => ({
      ...snapshot,
      turnTlsEnabled: snapshot.turnTlsEnabled || ticketTurnTlsEnabled,
      error: localError ?? snapshot.error,
      busy,
      lobbyOpen,
      lobbyCanPublish,
    }),
    [snapshot, ticketTurnTlsEnabled, localError, busy, lobbyOpen, lobbyCanPublish],
  );

  return {
    status,
    participants: snapshot.participants,
    devices: snapshot.devices,
    activeDevices: snapshot.activeDevices,
    actions,
  };
}
