/**
 * M8.2 社群 WebSocket 封裝。
 *
 * - 只帶 POST /community/groups/:id/ws-token 取得的短效 wsToken（10 分鐘、scope=community）。
 * - 長效登入 JWT 絕不進 URL。
 * - 重連前重新取 wsToken，並用 before= 補齊漏掉的訊息（由頁面層負責）。
 */
import type { CommunityClientMessage, CommunityServerMessage } from '@comclass/contracts';

export type CommunitySocketStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting';

export interface CommunitySocketOptions {
  groupId: string;
  /** 取短效 wsToken */
  getWsToken: () => Promise<string>;
  /** 收到伺服器事件 */
  onMessage: (message: CommunityServerMessage) => void;
  /** 連線狀態變化 */
  onStatus?: (status: CommunitySocketStatus) => void;
  /** 重新連線（重連前） */
  onReconnect?: () => void;
}

const RECONNECT_DELAY_MS = 2000;

export class CommunitySocket {
  private socket: WebSocket | null = null;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private readonly options: CommunitySocketOptions;

  constructor(options: CommunitySocketOptions) {
    this.options = options;
  }

  connect(): void {
    this.closed = false;
    void this.open();
  }

  private async open(): Promise<void> {
    this.options.onStatus?.(this.attempt === 0 ? 'connecting' : 'reconnecting');
    let token: string;
    try {
      token = await this.options.getWsToken();
    } catch {
      this.scheduleReconnect();
      return;
    }
    if (this.closed) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws/community/${encodeURIComponent(
      this.options.groupId,
    )}?token=${encodeURIComponent(token)}`;
    const socket = new WebSocket(url);
    this.socket = socket;

    socket.addEventListener('open', () => {
      this.attempt = 0;
      this.options.onStatus?.('connected');
    });

    socket.addEventListener('message', (event) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const message = parsed as CommunityServerMessage;
      if (!message || typeof message.type !== 'string') return;
      this.options.onMessage(message);
    });

    socket.addEventListener('close', () => {
      if (this.closed) return;
      this.scheduleReconnect();
    });

    socket.addEventListener('error', () => {
      socket.close();
    });
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    this.options.onStatus?.('reconnecting');
    this.attempt += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.options.onReconnect?.();
      void this.open();
    }, RECONNECT_DELAY_MS);
  }

  /** 送指令；連線未就緒時丟棄（送出前會先用 REST 建立訊息） */
  send(command: CommunityClientMessage): boolean {
    if (!this.socket || this.socket.readyState !== 1) return false;
    this.socket.send(JSON.stringify(command));
    return true;
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.socket?.close();
    this.socket = null;
  }
}
