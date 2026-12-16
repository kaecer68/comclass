import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ProjectedRoomState } from '@comclass/contracts';
import { useSessionWs } from '../lib/use-session-ws.js';

const wsMock = vi.hoisted(() => {
  interface FakeOptions {
    sessionId: string;
    token: string;
    onState: (state: ProjectedRoomState) => void;
    onConnectionChange?: (connected: boolean) => void;
  }
  class FakeClient {
    static instances: FakeClient[] = [];
    options: FakeOptions;
    connectCalls = 0;
    closeCalls = 0;
    sent: Array<{ type: string; payload: unknown; clientMutationId?: string }> = [];
    constructor(options: FakeOptions) {
      this.options = options;
      FakeClient.instances.push(this);
    }
    connect() {
      this.connectCalls += 1;
    }
    close() {
      this.closeCalls += 1;
    }
    send(type: string, payload: unknown, clientMutationId?: string) {
      this.sent.push({ type, payload, clientMutationId });
      return 'request-id';
    }
  }
  return { FakeClient };
});

vi.mock('../lib/ws-client.js', () => ({
  SessionWsClient: wsMock.FakeClient,
}));

function Harness({ sessionId = 's1', token = 't1' }: { sessionId?: string; token?: string }) {
  const { state, connection, send } = useSessionWs({ sessionId, token });
  return (
    <div>
      <span data-testid="state">{state?.activeBlockId ?? 'none'}</span>
      <span data-testid="connection">{connection}</span>
      <button type="button" onClick={() => send('control.ping', { n: 1 }, 'm-1')}>
        送出
      </button>
    </div>
  );
}

beforeEach(() => {
  wsMock.FakeClient.instances.length = 0;
});

describe('useSessionWs', () => {
  it('連線、接收狀態、斷線與送出命令都收斂在 Hook', () => {
    const { unmount } = render(<Harness />);
    expect(wsMock.FakeClient.instances).toHaveLength(1);
    const client = wsMock.FakeClient.instances[0]!;
    expect(client.connectCalls).toBe(1);
    expect(screen.getByTestId('connection')).toHaveTextContent('connecting');

    act(() => client.options.onConnectionChange?.(true));
    expect(screen.getByTestId('connection')).toHaveTextContent('connected');
    act(() =>
      client.options.onState({ activeBlockId: 'block-9' } as unknown as ProjectedRoomState),
    );
    expect(screen.getByTestId('state')).toHaveTextContent('block-9');

    fireEvent.click(screen.getByRole('button', { name: '送出' }));
    expect(client.sent).toEqual([
      { type: 'control.ping', payload: { n: 1 }, clientMutationId: 'm-1' },
    ]);

    act(() => client.options.onConnectionChange?.(false));
    expect(screen.getByTestId('connection')).toHaveTextContent('disconnected');

    unmount();
    expect(client.closeCalls).toBe(1);
  });

  it('token 變更與元件卸載都會關閉舊連線並建立新連線', () => {
    const { rerender, unmount } = render(<Harness token="t1" />);
    const first = wsMock.FakeClient.instances[0]!;
    rerender(<Harness token="t2" />);
    expect(first.closeCalls).toBe(1);
    expect(wsMock.FakeClient.instances).toHaveLength(2);
    const second = wsMock.FakeClient.instances[1]!;
    expect(second.connectCalls).toBe(1);
    expect(second.options.token).toBe('t2');
    unmount();
    expect(second.closeCalls).toBe(1);
  });

  it('沒有 sessionId 或 token 時不建立連線', () => {
    render(<Harness token="" />);
    expect(wsMock.FakeClient.instances).toHaveLength(0);
  });
});
