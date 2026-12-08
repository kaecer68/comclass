import { Worker } from 'bullmq';
import { createDb } from '@comclass/db';
import { parseEnv } from '@comclass/contracts';
import { createS3MediaStore } from './processor.js';
import { processMediaAsset } from './processor.js';

export const MEDIA_QUEUE = 'comclass-media';

export async function startMediaWorker() {
  const env = parseEnv(process.env);
  const { db, pool } = createDb(env.DATABASE_URL);
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });

  const worker = new Worker(
    MEDIA_QUEUE,
    async (job) => {
      const data = job.data as { orgId?: unknown; assetId?: unknown };
      if (typeof data.orgId !== 'string' || typeof data.assetId !== 'string') {
        throw new Error('媒體工作參數錯誤');
      }
      await processMediaAsset(db, store, {
        orgId: data.orgId,
        assetId: data.assetId,
      });
    },
    { connection: { url: env.REDIS_URL } },
  );

  worker.on('failed', (job, error) => {
    console.error('media job failed', job?.id, error);
  });

  async function shutdown(signal: string) {
    console.log(`media worker shutting down: ${signal}`);
    await worker.close();
    await pool.end();
    process.exit(0);
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  return worker;
}
