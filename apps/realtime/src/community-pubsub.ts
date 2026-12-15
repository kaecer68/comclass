import Redis from 'ioredis';
import type { CommunityServerMessage } from '@comclass/contracts';

export interface CommunityEventBus {
  publish(groupId: string, event: CommunityServerMessage): Promise<void>;
  subscribe(
    groupId: string,
    handler: (event: CommunityServerMessage) => void,
  ): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

export class InMemoryCommunityEventBus implements CommunityEventBus {
  private readonly handlers = new Map<string, Set<(event: CommunityServerMessage) => void>>();

  async publish(groupId: string, event: CommunityServerMessage): Promise<void> {
    for (const handler of this.handlers.get(groupId) ?? []) {
      handler(event);
    }
  }

  async subscribe(
    groupId: string,
    handler: (event: CommunityServerMessage) => void,
  ): Promise<() => Promise<void>> {
    const handlers = this.handlers.get(groupId) ?? new Set();
    handlers.add(handler);
    this.handlers.set(groupId, handlers);
    return async () => {
      handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
  }
}

export class RedisCommunityEventBus implements CommunityEventBus {
  private readonly publisher: Redis;
  private readonly subscriber: Redis;
  private readonly localHandlers = new Map<
    string,
    Set<(event: CommunityServerMessage) => void>
  >();

  constructor(redisUrl: string) {
    this.publisher = new Redis(redisUrl);
    this.subscriber = new Redis(redisUrl);
    this.subscriber.on('message', (channel, payload) => {
      const groupId = channel.slice('comclass:community:'.length);
      const handlers = this.localHandlers.get(groupId);
      if (!handlers) return;
      let event: CommunityServerMessage;
      try {
        event = JSON.parse(payload) as CommunityServerMessage;
      } catch {
        return;
      }
      for (const handler of handlers) handler(event);
    });
  }

  async publish(groupId: string, event: CommunityServerMessage): Promise<void> {
    await this.publisher.publish(
      `comclass:community:${groupId}`,
      JSON.stringify(event),
    );
  }

  async subscribe(
    groupId: string,
    handler: (event: CommunityServerMessage) => void,
  ): Promise<() => Promise<void>> {
    const handlers = this.localHandlers.get(groupId) ?? new Set();
    const first = handlers.size === 0;
    handlers.add(handler);
    this.localHandlers.set(groupId, handlers);
    if (first) {
      await this.subscriber.subscribe(`comclass:community:${groupId}`);
    }
    return async () => {
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.localHandlers.delete(groupId);
        await this.subscriber.unsubscribe(`comclass:community:${groupId}`);
      }
    };
  }

  async close(): Promise<void> {
    await Promise.all([this.publisher.quit(), this.subscriber.quit()]);
  }
}
