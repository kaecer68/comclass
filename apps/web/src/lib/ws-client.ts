import type { ProjectedRoomState } from '@comclass/contracts';

const DRAFT_PREFIX = 'comclass.draft';

export function uuidv7(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const timestamp = Date.now();
  bytes[0] = (timestamp / 2 ** 40) & 0xff;
  bytes[1] = (timestamp / 2 ** 32) & 0xff;
  bytes[2] = (timestamp / 2 ** 24) & 0xff;
  bytes[3] = (timestamp / 2 ** 16) & 0xff;
  bytes[4] = (timestamp / 2 ** 8) & 0xff;
  bytes[5] = timestamp & 0xff;
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function draftKey(sessionId: string, blockId: string): string {
  return `${DRAFT_PREFIX}:${sessionId}:${blockId}`;
}

export function saveDraftSilently(sessionId: string, blockId: string, data: unknown): void {
  try {
    sessionStorage.setItem(draftKey(sessionId, blockId), JSON.stringify(data));
  } catch (error) {
    void error;
  }
}

export function loadDraft<T = unknown>(sessionId: string, blockId: string): T | null {
  try {
    const raw = sessionStorage.getItem(draftKey(sessionId, blockId));
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

interface PendingCommand {
  type: string;
  requestId: string;
  clientMutationId?: string;
  payload: unknown;
}

export interface SessionWsClientOptions {
  sessionId: string;
  token: string;
  onState: (state: ProjectedRoomState) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export class SessionWsClient {
  private socket: WebSocket | null = null;
  private closed = false;
  private attempt = 0;
  private lastVersion = 0;
  private pending: PendingCommand[] = [];
  private readonly options: SessionWsClientOptions;

  constructor(options: SessionWsClientOptions) {
    this.options = options;
  }

  connect(): void {
    this.closed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/sessions/${this.options.sessionId}?session=${encodeURIComponent(this.options.sessionId)}&token=${encodeURIComponent(this.options.token)}`;
    const socket = new WebSocket(url);
    this.socket = socket;

    socket.addEventListener('open', () => {
      this.attempt = 0;
      this.options.onConnectionChange?.(true);
      if (this.lastVersion > 0) {
        this.send('state.resync', { lastVersion: this.lastVersion });
      }
      for (const command of this.pending) this.rawSend(command);
      this.pending = [];
    });

    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as
        | { type: 'state.snapshot'; state: ProjectedRoomState }
        | { type: 'ack'; ok: boolean };
      if (message.type !== 'state.snapshot') return;
      const state = message.state;
      if (state.version < this.lastVersion) {
        this.send('state.resync', { lastVersion: this.lastVersion });
        return;
      }
      this.lastVersion = state.version;
      this.options.onState(state);
    });

    socket.addEventListener('close', () => {
      this.options.onConnectionChange?.(false);
      if (this.closed) return;
      const delay = Math.min(4000, 500 * 2 ** this.attempt) + Math.random() * 250;
      this.attempt += 1;
      window.setTimeout(() => this.connect(), delay);
    });
  }

  send(type: string, payload: unknown, clientMutationId?: string): string {
    const requestId = uuidv7();
    const command: PendingCommand = {
      type,
      requestId,
      payload,
      ...(clientMutationId ? { clientMutationId } : {}),
    };
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.rawSend(command);
    } else {
      this.pending.push(command);
    }
    return requestId;
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
  }

  private rawSend(command: PendingCommand): void {
    this.socket?.send(JSON.stringify(command));
  }
}
