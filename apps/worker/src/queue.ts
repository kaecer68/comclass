import { Queue, Worker } from 'bullmq';
import { createLlmClient, parseEnv } from '@comclass/contracts';
import type { createDb } from '@comclass/db';
import {
  cleanupExpiredAssets,
  cleanupOrphanObjects,
  createS3MediaStore,
  deleteMediaAsset,
  processMediaAsset,
} from './processor.js';
import { createAllowAllScanner, createClamAvScanner } from './scanner.js';
import { cleanupExpiredGuests } from './retention.js';
import { processImportJob } from './import.js';
import { processAttestation } from './impact.js';
import { findMissingEndedSessions, runArtifactGeneration } from './artifacts.js';
import { runArtifactExport } from './artifact-exports.js';
import { cleanupExpiredCommunityAttachments, processCommunityAttachment } from './community.js';
import { processAssignmentAttachment, processSubmissionVersion } from './assignments.js';
import {
  processErrorPrintExport,
  processLearningBlockPhoto,
  processSelfDirectedExport,
} from './learning-blocks.js';

export const MEDIA_QUEUE = 'comclass-media';
export const IMPORT_QUEUE = 'comclass-import';
export const IMPACT_QUEUE = 'comclass-impact';
export const ARTIFACTS_QUEUE = 'comclass-artifacts';
export const COMMUNITY_QUEUE = 'comclass-community';
export const ASSIGNMENTS_QUEUE = 'comclass-assignments';
export const LEARNING_BLOCKS_QUEUE = 'comclass-learning-blocks';

export async function startMediaWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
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

  return {
    worker,
    async close() {
      clearInterval(maintenanceTimer);
      await worker.close();
    },
  };
}

export async function startImportWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });

  const worker = new Worker(
    IMPORT_QUEUE,
    async (job) => {
      const data = job.data as { orgId?: unknown; jobId?: unknown };
      if (typeof data.orgId !== 'string' || typeof data.jobId !== 'string') {
        throw new Error('匯入工作參數錯誤');
      }
      await processImportJob(data.orgId, data.jobId, {
        db,
        store,
        aiBaseUrl: env.AI_BASE_URL,
        aiApiKey: env.AI_API_KEY,
        visionModel: env.VISION_MODEL,
      });
    },
    { connection: { url: env.REDIS_URL } },
  );
  worker.on('failed', (job, error) => {
    console.error('import job failed', job?.id, error);
  });
  console.log('import worker started');
  return { worker };
}

export async function startImpactWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
  const worker = new Worker(
    IMPACT_QUEUE,
    async (job) => {
      const data = job.data as { orgId?: unknown; attestationId?: unknown };
      if (typeof data.orgId !== 'string' || typeof data.attestationId !== 'string') {
        throw new Error('影響力證明工作參數錯誤');
      }
      await processAttestation(data.orgId, data.attestationId, { db, store });
    },
    { connection: { url: env.REDIS_URL } },
  );
  worker.on('failed', (job, error) => {
    console.error('impact attestation failed', job?.id, error);
  });
  console.log('impact worker started');
  return { worker };
}

export async function startArtifactsWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
  const llm = createLlmClient({
    baseUrl: env.AI_BASE_URL,
    apiKey: env.AI_API_KEY,
    model: env.LLM_MODEL,
  });
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
  const worker = new Worker(
    ARTIFACTS_QUEUE,
    async (job) => {
      const data = job.data as {
        action?: unknown;
        orgId?: unknown;
        sessionId?: unknown;
        exportId?: unknown;
      };
      if (typeof data.orgId !== 'string') {
        throw new Error('歷程工作參數錯誤');
      }
      if (data.action === 'export') {
        if (typeof data.exportId !== 'string') {
          throw new Error('歷程匯出參數錯誤');
        }
        await runArtifactExport({ db, store }, { orgId: data.orgId, exportId: data.exportId });
        return;
      }
      if (typeof data.sessionId !== 'string') {
        throw new Error('歷程工作參數錯誤');
      }
      await runArtifactGeneration({ db, llm }, { orgId: data.orgId, sessionId: data.sessionId });
    },
    { connection: { url: env.REDIS_URL } },
  );
  worker.on('failed', (job, error) => {
    console.error('artifacts job failed', job?.id, error);
  });
  const queue = new Queue(ARTIFACTS_QUEUE, { connection: { url: env.REDIS_URL } });
  async function reconcile() {
    const missing = await findMissingEndedSessions({ db });
    for (const item of missing) {
      await queue.add('generate', item, {
        removeOnComplete: true,
        jobId: `artifacts-${item.sessionId}`,
      });
    }
  }
  const reconcileTimer = setInterval(() => {
    void reconcile().catch((error) => console.error('artifacts reconcile failed', error));
  }, 30_000);
  return {
    worker,
    async close() {
      clearInterval(reconcileTimer);
      await queue.close();
      await worker.close();
    },
  };
}

export async function startCommunityWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
  if (env.NODE_ENV === 'production' && !env.CLAMAV_HOST) {
    throw new Error('社群附件強制需要 ClamAV：production 請設定 CLAMAV_HOST');
  }
  const scanner = env.CLAMAV_HOST
    ? createClamAvScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT })
    : createAllowAllScanner();
  const worker = new Worker(
    COMMUNITY_QUEUE,
    async (job) => {
      const data = job.data as { orgId?: unknown; attachmentId?: unknown };
      if (typeof data.orgId !== 'string' || typeof data.attachmentId !== 'string') {
        throw new Error('社群附件工作參數錯誤');
      }
      await processCommunityAttachment(
        db,
        store,
        { orgId: data.orgId, attachmentId: data.attachmentId },
        scanner,
      );
    },
    { connection: { url: env.REDIS_URL } },
  );
  worker.on('failed', (job, error) => {
    console.error('community attachment job failed', job?.id, error);
  });
  async function runMaintenance() {
    const expired = await cleanupExpiredCommunityAttachments(db, store);
    if (expired > 0) console.log(`community maintenance: expiredAttachments=${expired}`);
  }
  const maintenanceTimer = setInterval(() => {
    void runMaintenance().catch((error) => {
      console.error('community maintenance failed', error);
    });
  }, 60 * 60 * 1000);
  void runMaintenance().catch((error) => {
    console.error('community maintenance failed', error);
  });
  return {
    worker,
    async close() {
      clearInterval(maintenanceTimer);
      await worker.close();
    },
  };
}

export async function startAssignmentsWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
  if (env.NODE_ENV === 'production' && !env.CLAMAV_HOST) {
    throw new Error('作業繳交強制需要 ClamAV：production 請設定 CLAMAV_HOST');
  }
  const scanner = env.CLAMAV_HOST
    ? createClamAvScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT })
    : createAllowAllScanner();
  const worker = new Worker(
    ASSIGNMENTS_QUEUE,
    async (job) => {
      const data = job.data as {
        orgId?: unknown;
        versionId?: unknown;
        assignmentId?: unknown;
        attachmentId?: unknown;
      };
      if (typeof data.orgId !== 'string') {
        throw new Error('作業工作參數錯誤');
      }
      if (typeof data.assignmentId === 'string' && typeof data.attachmentId === 'string') {
        await processAssignmentAttachment(
          db,
          store,
          { orgId: data.orgId, assignmentId: data.assignmentId, attachmentId: data.attachmentId },
          scanner,
        );
        return;
      }
      if (typeof data.versionId !== 'string') {
        throw new Error('作業繳交工作參數錯誤');
      }
      await processSubmissionVersion(
        db,
        store,
        { orgId: data.orgId, versionId: data.versionId },
        scanner,
      );
    },
    { connection: { url: env.REDIS_URL } },
  );
  worker.on('failed', (job, error) => {
    console.error('assignment submission job failed', job?.id, error);
  });
  console.log('assignments worker started');
  return {
    worker,
    async close() {
      await worker.close();
    },
  };
}

export async function startLearningBlocksWorker(deps: { db: ReturnType<typeof createDb>['db'] }) {
  const env = parseEnv(process.env);
  const { db } = deps;
  const store = createS3MediaStore({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
  if (env.NODE_ENV === 'production' && !env.CLAMAV_HOST) {
    throw new Error('自主學習與錯題本照片強制需要 ClamAV：production 請設定 CLAMAV_HOST');
  }
  const scanner = env.CLAMAV_HOST
    ? createClamAvScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT })
    : createAllowAllScanner();
  const worker = new Worker(
    LEARNING_BLOCKS_QUEUE,
    async (job) => {
      const data = job.data as {
        action?: unknown;
        orgId?: unknown;
        scope?: unknown;
        recordId?: unknown;
        exportId?: unknown;
      };
      if (typeof data.orgId !== 'string') {
        throw new Error('學習區塊工作參數錯誤');
      }
      if (data.action === 'scan-photo') {
        if (
          (data.scope !== 'self-directed' && data.scope !== 'error-notebook') ||
          typeof data.recordId !== 'string'
        ) {
          throw new Error('學習區塊照片工作參數錯誤');
        }
        await processLearningBlockPhoto(
          db,
          store,
          { orgId: data.orgId, scope: data.scope, recordId: data.recordId },
          scanner,
        );
        return;
      }
      if (typeof data.exportId !== 'string') {
        throw new Error('學習區塊匯出工作參數錯誤');
      }
      if (data.action === 'self-directed-pdf') {
        await processSelfDirectedExport(db, store, {
          orgId: data.orgId,
          exportId: data.exportId,
        });
        return;
      }
      if (data.action === 'error-print-pdf') {
        await processErrorPrintExport(db, store, {
          orgId: data.orgId,
          exportId: data.exportId,
        });
        return;
      }
      throw new Error('未知的學習區塊工作類型');
    },
    { connection: { url: env.REDIS_URL } },
  );
  worker.on('failed', (job, error) => {
    console.error('learning block job failed', job?.id, error);
  });
  console.log('learning blocks worker started');
  return {
    worker,
    async close() {
      await worker.close();
    },
  };
}

export { HUB_QUEUE, processHubMediaAsset, runHubLinkPatrol } from './hub.js';
