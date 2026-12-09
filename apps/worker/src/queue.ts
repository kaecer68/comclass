import { Worker } from 'bullmq';
import { createDb } from '@comclass/db';
import { parseEnv } from '@comclass/contracts';
import {
  cleanupExpiredAssets,
  cleanupOrphanObjects,
  createS3MediaStore,
  deleteMediaAsset,
  processMediaAsset,
} from './processor.js';
import { createAllowAllScanner, createClamAvScanner } from './scanner.js';
import { cleanupExpiredGuests } from './retention.js';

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
  const scanner = env.CLAMAV_HOST
    ? createClamAvScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT })
    : createAllowAllScanner();

  const worker = new Worker(
    MEDIA_QUEUE,
    async (job) => {
      const data = job.data as {
        action?: unknown;
        orgId?: unknown;
        assetId?: unknown;
      };
      if (data.action === 'cleanup') {
        await runMaintenance();
        return;
      }
      if (typeof data.orgId !== 'string' || typeof data.assetId !== 'string') {
        throw new Error('媒體工作參數錯誤');
      }
      if (data.action === 'delete') {
        await deleteMediaAsset(db, store, {
          orgId: data.orgId,
          assetId: data.assetId,
        });
        return;
      }
      await processMediaAsset(
        db,
        store,
        { orgId: data.orgId, assetId: data.assetId },
        scanner,
        env.MEDIA_RETENTION_DAYS,
        env.MEDIA_REQUIRE_REVIEW,
      );
    },
    { connection: { url: env.REDIS_URL } },
  );

  worker.on('failed', (job, error) => {
    console.error('media job failed', job?.id, error);
  });

  async function runMaintenance() {
    const expired = await cleanupExpiredAssets(db, store);
    const orphans = await cleanupOrphanObjects(db, store);
    const guests = await cleanupExpiredGuests(db);
    console.log(
      `maintenance: expiredAssets=${expired} orphanObjects=${orphans} expiredGuests=${guests}`,
    );
  }

  const maintenanceTimer = setInterval(() => {
    void runMaintenance().catch((error) => {
      console.error('media maintenance failed', error);
    });
  }, 60 * 60 * 1000);
  void runMaintenance().catch((error) => {
    console.error('media maintenance failed', error);
  });

  async function shutdown(signal: string) {
    console.log(`media worker shutting down: ${signal}`);
    clearInterval(maintenanceTimer);
    await worker.close();
    await pool.end();
    process.exit(0);
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  return worker;
}
