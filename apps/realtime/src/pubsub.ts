import Redis from 'ioredis';
import type { InternalRoomState } from '@comclass/contracts';

export interface RoomStateBroadcast {
  sessionId: string;
  originNodeId: string;
  state: InternalRoomState;
}

export interface EventBus {
  publish(message: RoomStateBroadcast): Promise<void>;
  subscribe(
    sessionId: string,
    handler: (message: RoomStateBroadcast) => void,
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export class InMemoryEventBus implements EventBus {
  private readonly handlers = new Map<string, Set<(message: RoomStateBroadcast) => void>>();

  async publish(message: RoomStateBroadcast): Promise<void> {
    for (const handler of this.handlers.get(message.sessionId) ?? []) {
      handler(message);
    }
  }

  async subscribe(
    sessionId: string,
    handler: (message: RoomStateBroadcast) => void,
  ): Promise<() => Promise<void>> {
    const handlers = this.handlers.get(sessionId) ?? new Set();
    handlers.add(handler);
    this.handlers.set(sessionId, handlers);
    return async () => {
      handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}

export class RedisEventBus implements EventBus {
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private readonly localHandlers = new Map<
    string,
    Set<(message: RoomStateBroadcast) => void>
  >();

  constructor(redisUrl: string) {
    this.publisher = new Redis(redisUrl);
    this.subscriber = new Redis(redisUrl);
    this.subscriber.on('message', (channel, payload) => {
      const sessionId = channel.slice('comclass:session:'.length);
      const handlers = this.localHandlers.get(sessionId);
      if (!handlers) return;
      const message = JSON.parse(payload) as RoomStateBroadcast;
      for (const handler of handlers) handler(message);
    });
  }

  async publish(message: RoomStateBroadcast): Promise<void> {
    await this.publisher.publish(
      `comclass:session:${message.sessionId}`,
      JSON.stringify(message),
    );
  }

  async subscribe(
    sessionId: string,
    handler: (message: RoomStateBroadcast) => void,
  ): Promise<() => Promise<void>> {
    const handlers = this.localHandlers.get(sessionId) ?? new Set();
    const first = handlers.size === 0;
    handlers.add(handler);
    this.localHandlers.set(sessionId, handlers);
    if (first) {
      await this.subscriber.subscribe(`comclass:session:${sessionId}`);
    }
    return async () => {
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.localHandlers.delete(sessionId);
        await this.subscriber.unsubscribe(`comclass:session:${sessionId}`);
      }
    };
  }

  async close(): Promise<void> {
    await Promise.all([this.publisher.quit(), this.subscriber.quit()]);
  }
}
