import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { SESSION_EXTERNAL_CHANNEL_PREFIX } from '@comclass/contracts';
import type { SessionExternalSignal } from '@comclass/contracts';

/**
 * REST PATCH /sessions/:id/status 成功後，透過 Redis 通知線上房間的 realtime 節點。
 * 只有持有房間 lease 的節點會消費（見 apps/realtime/src/external-signal.ts）。
 */
export function createExternalSignalPublisher(redisUrl: string): {
  publish: (signal: Omit<SessionExternalSignal, 'nonce'>) => Promise<void>;
  close: () => Promise<void>;
} {
  const publisher = new Redis(redisUrl);
  return {
    publish: async (signal) => {
      const payload: SessionExternalSignal = { ...signal, nonce: randomUUID() };
      await publisher.publish(
        `${SESSION_EXTERNAL_CHANNEL_PREFIX}${signal.sessionId}`,
        JSON.stringify(payload),
      );
    },
    close: async () => {
      await publisher.quit();
    },
  };
}

export type ExternalSignalPublisher = ReturnType<typeof createExternalSignalPublisher>;
