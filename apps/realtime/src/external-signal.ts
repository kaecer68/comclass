import Redis from 'ioredis';
import {
  SESSION_EXTERNAL_CHANNEL_PREFIX,
  SessionExternalSignalSchema,
} from '@comclass/contracts';
import type { SessionExternalSignal } from '@comclass/contracts';

/**
 * 訂閱 API 端 PATCH /sessions/:id/status 發出的外部狀態訊號。
 * 只有持有房間 lease 的節點會訂閱（ensureActor 內），其他節點靠 eventBus 全狀態同步。
 */
export async function subscribeExternalSignals(
  redisUrl: string,
  sessionId: string,
  handler: (signal: SessionExternalSignal) => void,
): Promise<() => Promise<void>> {
  const subscriber = new Redis(redisUrl);
  const channel = `${SESSION_EXTERNAL_CHANNEL_PREFIX}${sessionId}`;
  await subscriber.subscribe(channel);
  subscriber.on('message', (_channel, payload) => {
    let raw: unknown;
    try {
      raw = JSON.parse(payload);
    } catch {
      return;
    }
    const parsed = SessionExternalSignalSchema.safeParse(raw);
    if (parsed.success && parsed.data.sessionId === sessionId) {
      handler(parsed.data);
    }
  });
  return async () => {
    await subscriber.unsubscribe(channel);
    await subscriber.quit();
  };
}
