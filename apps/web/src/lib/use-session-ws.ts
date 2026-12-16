import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectedRoomState } from '@comclass/contracts';
import { SessionWsClient } from './ws-client.js';

export type SessionWsConnection = 'connecting' | 'connected' | 'disconnected';

export interface UseSessionWsOptions {
  sessionId: string | undefined;
  token: string | undefined | null;
  enabled?: boolean;
  /** 初始連線狀態（例如學生端在第一次連線前預設視為連線中）。 */
  initialConnected?: boolean;
  onConnectionChange?: (connected: boolean) => void;
}

export interface UseSessionWsResult {
  state: ProjectedRoomState | null;
  connection: SessionWsConnection;
  connected: boolean;
  client: SessionWsClient | null;
  clientRef: { current: SessionWsClient | null };
  send: (type: string, payload: unknown, clientMutationId?: string) => string | undefined;
  close: () => void;
}

/**
 * 課堂即時連線 Hook。
 *
 * 收斂 SessionWsClient 的建立、狀態接收、連線狀態與卸載清理；
 * 各課堂頁面不再各自複製 useEffect 與 cleanup。
 */
export function useSessionWs({
  sessionId,
  token,
  enabled = true,
  initialConnected = false,
  onConnectionChange,
}: UseSessionWsOptions): UseSessionWsResult {
  const [state, setState] = useState<ProjectedRoomState | null>(null);
  const [connection, setConnection] = useState<SessionWsConnection>(
    initialConnected ? 'connected' : 'connecting',
  );
  const [client, setClient] = useState<SessionWsClient | null>(null);
  const clientRef = useRef<SessionWsClient | null>(null);
  const connectionCallbackRef = useRef(onConnectionChange);
  connectionCallbackRef.current = onConnectionChange;

  useEffect(() => {
    if (!enabled || !sessionId || !token) {
      setClient(null);
      clientRef.current = null;
      return;
    }
    let active = true;
    const ws = new SessionWsClient({
      sessionId,
      token,
      onState: (next) => {
        if (active) setState(next);
      },
      onConnectionChange: (connected) => {
        if (!active) return;
        setConnection(connected ? 'connected' : 'disconnected');
        connectionCallbackRef.current?.(connected);
      },
    });
    clientRef.current = ws;
    setClient(ws);
    ws.connect();
    return () => {
      active = false;
      ws.close();
      if (clientRef.current === ws) clientRef.current = null;
      setClient((current) => (current === ws ? null : current));
    };
  }, [enabled, sessionId, token]);

  const send = useCallback((type: string, payload: unknown, clientMutationId?: string) => {
    return clientRef.current?.send(type, payload, clientMutationId);
  }, []);

  const close = useCallback(() => {
    clientRef.current?.close();
  }, []);

  return {
    state,
    connection,
    connected: connection === 'connected',
    client,
    clientRef,
    send,
    close,
  };
}
