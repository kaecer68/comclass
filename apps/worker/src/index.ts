import { createDb } from '@comclass/db';
import { Pool } from 'pg';
import { startHubWorker } from './hub.js';
import { parseEnv } from '@comclass/contracts';
import {
  startArtifactsWorker,
  startAssignmentsWorker,
  startCommunityWorker,
  startImpactWorker,
  startImportWorker,
  startLearningBlocksWorker,
  startMediaWorker,
} from './queue.js';
import { startVideoIngestWorker } from './video-ingest.js';
import { startIntegrationsWorker } from './integrations.js';
import { createS3DeletionStore, startVideoDeletionWorker } from './video-deletion.js';

const env = parseEnv(process.env);
const { db, pool } = createDb(env.DATABASE_URL);
const hubPool = env.HUB_DATABASE_URL
  ? new Pool({ connectionString: env.HUB_DATABASE_URL })
  : null;
const hub = hubPool
  ? await startHubWorker({ hubDb: hubPool, env: process.env })
  : null;

const integrations = await startIntegrationsWorker({
  db,
  redisUrl: env.REDIS_URL,
  allowedHosts: (env.INTEGRATION_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean),
});
const media = await startMediaWorker({ db });
const importer = await startImportWorker({ db });
const impact = await startImpactWorker({ db });
const artifacts = await startArtifactsWorker({ db });
const community = await startCommunityWorker({ db });
const assignments = await startAssignmentsWorker({ db });
const learningBlocks = await startLearningBlocksWorker({ db });
const videoDeletion = startVideoDeletionWorker({
  db,
  store: createS3DeletionStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  }),
  localRootDir: env.EGRESS_OUTPUT_DIR,
  sttEnabled: Boolean(env.STT_BASE_URL),
});

const videoIngest = env.EGRESS_OUTPUT_DIR
  ? startVideoIngestWorker({
      db,
      rootDir: env.EGRESS_OUTPUT_DIR,
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      stt: env.STT_BASE_URL
        ? {
            baseUrl: env.STT_BASE_URL,
            apiKey: env.STT_API_KEY,
            model: env.STT_MODEL,
            language: env.STT_LANGUAGE,
          }
        : null,
    })
  : null;

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`worker shutting down: ${signal}`);
  const errors: unknown[] = [];
  await Promise.all([
    media.close().catch((error) => errors.push(error)),
    integrations.close().catch((error) => errors.push(error)),
    importer.worker.close().catch((error) => errors.push(error)),
    impact.worker.close().catch((error) => errors.push(error)),
    Promise.resolve(artifacts.close()).catch((error) => errors.push(error)),
    Promise.resolve(community.close()).catch((error) => errors.push(error)),
    Promise.resolve(assignments.close()).catch((error) => errors.push(error)),
    Promise.resolve(learningBlocks.close()).catch((error) => errors.push(error)),
    Promise.resolve(videoIngest?.close()).catch((error) => errors.push(error)),
    Promise.resolve(videoDeletion.close()).catch((error) => errors.push(error)),
    Promise.resolve(hub?.close()).catch((error) => errors.push(error)),
  ]);
  await pool.end().catch((error) => errors.push(error));
  await hubPool?.end().catch((error) => errors.push(error));
  if (errors.length > 0) {
    console.error('shutdown errors', errors);
    process.exit(1);
  }
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
