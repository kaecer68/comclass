import { createHubDb } from '@comclass/hub-db';
import { Queue } from 'bullmq';
import { buildHubApiApp } from './app.js';
import { readHubEnv } from './env.js';

const env = readHubEnv(process.env);
const { db, pool } = createHubDb(env.HUB_DATABASE_URL);
const mediaQueue = env.REDIS_URL
  ? new Queue('comclass-hub', { connection: { url: env.REDIS_URL } })
  : null;

const app = buildHubApiApp({
  db: db as unknown as { query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> },
  jwtSecret: env.HUB_JWT_SECRET,
  bridgeHmacSecret: env.HUB_BRIDGE_HMAC_SECRET,
  corsOrigin: env.CORS_ORIGIN,
  logger: env.NODE_ENV === 'production',
  enqueueHubMedia: mediaQueue
    ? async ({ assetId }) => {
        await mediaQueue.add('scan-media', { action: 'scan', assetId }, { removeOnComplete: true });
      }
    : undefined,
});

async function shutdown(signal: string) {
  console.log(`hub-api shutting down: ${signal}`);
  await app.close();
  await mediaQueue?.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.PORT, host: '0.0.0.0' });
