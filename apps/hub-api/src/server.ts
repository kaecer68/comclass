import { Pool } from 'pg';
import { Queue } from 'bullmq';
import { buildHubApiApp } from './app.js';
import { readHubEnv } from './env.js';
import { buildHubListenOptions } from './listen-options.js';
import { createMemoryHubMediaStore, createS3HubMediaStore } from './media-store.js';

const env = readHubEnv(process.env);
const pool = new Pool({ connectionString: env.HUB_DATABASE_URL });
const mediaQueue = env.REDIS_URL
  ? new Queue('comclass-hub', { connection: { url: env.REDIS_URL } })
  : null;

const mediaStore =
  env.NODE_ENV === 'test'
    ? createMemoryHubMediaStore()
    : env.S3_ENDPOINT && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
      ? createS3HubMediaStore({
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          bucket: env.HUB_S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY_ID,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        })
      : undefined;

const app = buildHubApiApp({
  db: pool,
  mediaStore,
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

await app.listen(buildHubListenOptions(env.PORT));
