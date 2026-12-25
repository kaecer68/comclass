import { createDb } from '@comclass/db';
import { parseEnv } from '@comclass/contracts';
import { createIntegrationTempPurger } from './modules/integrations/purge.js';
import { buildApiApp } from './app.js';
import { deriveSystemCapabilities } from './modules/system/capabilities.js';
import { createMediaService } from './modules/media/service.js';
import { createS3VideoStore } from './modules/video/storage.js';
import { createEgressClient } from './modules/video/egress.js';
import { createOidcRuntime, createOidcService } from './modules/auth/oidc.js';
import { createExternalSignalPublisher } from './modules/sessions/external-signal.js';
import { createEmbeddingClient } from './modules/ai/embeddings.js';
import { createLlmClient } from './modules/ai/llm.js';
import { createAiTutorHintClient } from './modules/ai/platform-client.js';
import { createBridgePlatformClient } from './modules/field/bridge-platform-client.js';
import { Queue } from 'bullmq';
import Redis from 'ioredis';

const IMPORT_QUEUE = 'comclass-import';
const IMPACT_QUEUE = 'comclass-impact';
const ARTIFACTS_QUEUE = 'comclass-artifacts';
const COMMUNITY_QUEUE = 'comclass-community';
const ASSIGNMENTS_QUEUE = 'comclass-assignments';
const LEARNING_BLOCKS_QUEUE = 'comclass-learning-blocks';
const INTEGRATIONS_QUEUE = 'comclass-integrations';

const env = parseEnv(process.env);
const { db, pool } = createDb(env.DATABASE_URL);
const oidc = createOidcService(createOidcRuntime(env));
const media = createMediaService({
  endpoint: env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT,
  region: env.S3_REGION,
  bucket: env.S3_BUCKET,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  redisUrl: env.REDIS_URL,
});
const videoStore = createS3VideoStore({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  bucket: env.S3_BUCKET,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
});
const egress =
  env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
    ? createEgressClient({
        url: env.LIVEKIT_URL,
        apiKey: env.LIVEKIT_API_KEY,
        apiSecret: env.LIVEKIT_API_SECRET,
        localPrefix: env.LIVEKIT_EGRESS_LOCAL_PREFIX,
      })
    : null;
const livekit =
  env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
    ? {
        url: env.LIVEKIT_URL,
        apiKey: env.LIVEKIT_API_KEY,
        apiSecret: env.LIVEKIT_API_SECRET,
        turnTlsEnabled: env.LIVEKIT_TURN_TLS_PORT > 0,
      }
    : null;
const externalSignals = createExternalSignalPublisher(env.REDIS_URL);
const embedding = createEmbeddingClient({
  baseUrl: env.EMBEDDING_BASE_URL ?? env.AI_BASE_URL,
  apiKey: env.EMBEDDING_API_KEY ?? env.AI_API_KEY,
  model: env.EMBEDDING_MODEL,
});
const importQueue = new Queue(IMPORT_QUEUE, { connection: { url: env.REDIS_URL } });
const impactQueue = new Queue(IMPACT_QUEUE, { connection: { url: env.REDIS_URL } });
const artifactsQueue = new Queue(ARTIFACTS_QUEUE, { connection: { url: env.REDIS_URL } });
const communityQueue = new Queue(COMMUNITY_QUEUE, { connection: { url: env.REDIS_URL } });
const assignmentsQueue = new Queue(ASSIGNMENTS_QUEUE, { connection: { url: env.REDIS_URL } });
const learningBlocksQueue = new Queue(LEARNING_BLOCKS_QUEUE, { connection: { url: env.REDIS_URL } });
const integrationsQueue = new Queue(INTEGRATIONS_QUEUE, { connection: { url: env.REDIS_URL } });
const integrationTempPurger = createIntegrationTempPurger({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  bucket: env.S3_BUCKET,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
});
const communityPublisher = new Redis(env.REDIS_URL);
const llm = createLlmClient({
  baseUrl: env.AI_BASE_URL,
  apiKey: env.AI_API_KEY,
  model: env.LLM_MODEL,
});
const aiPlatform =
  env.AI_PLATFORM_URL && env.AI_PLATFORM_HMAC_SECRET
    ? createAiTutorHintClient({
        url: env.AI_PLATFORM_URL,
        hmacSecret: env.AI_PLATFORM_HMAC_SECRET,
      })
    : null;
const bridgePlatform =
  env.BRIDGE_PLATFORM_URL && env.BRIDGE_PLATFORM_HMAC_SECRET && env.BRIDGE_DEPLOYMENT_ID
    ? createBridgePlatformClient({
        url: env.BRIDGE_PLATFORM_URL,
        hmacSecret: env.BRIDGE_PLATFORM_HMAC_SECRET,
        // ipHash pepper 派生自僅存在於 CE 的 JWT_SECRET：平台無法反推明文 IP（複審 MAJOR-1）。
        ipPepperSecret: env.JWT_SECRET,
        deploymentId: env.BRIDGE_DEPLOYMENT_ID,
      })
    : null;
const app = buildApiApp({
  db,
  jwtSecret: env.JWT_SECRET,
  systemCapabilities: deriveSystemCapabilities(env),
  bridgePlatform,
  publishExternalSignal: externalSignals.publish,
  hubApiUrl: env.HUB_API_URL,
  hubBridgeHmacSecret: env.HUB_BRIDGE_HMAC_SECRET,
  embedding,
  llm,
  aiPlatform,
  enqueueImport: async (orgId: string, jobId: string) => {
    await importQueue.add('import', { orgId, jobId }, { removeOnComplete: true });
  },
  enqueueImpact: async (orgId: string, attestationId: string) => {
    await impactQueue.add('attest', { orgId, attestationId }, { removeOnComplete: true });
  },
  enqueueArtifacts: async ({ orgId, sessionId }) => {
    await artifactsQueue.add('generate', { orgId, sessionId }, {
      removeOnComplete: true,
      jobId: `artifacts-${sessionId}`,
    });
  },
  enqueueArtifactExport: async ({ orgId, exportId }) => {
    await artifactsQueue.add('export', { action: 'export', orgId, exportId }, {
      removeOnComplete: true,
      jobId: `artifact-export-${exportId}`,
    });
  },
  enqueueCommunityAttachment: async ({ orgId, attachmentId }) => {
    await communityQueue.add('scan', { orgId, attachmentId }, {
      removeOnComplete: true,
      jobId: `community-attachment-${attachmentId}`,
    });
  },
  enqueueSubmissionScan: async ({ orgId, versionId }) => {
    await assignmentsQueue.add('scan', { orgId, versionId }, {
      removeOnComplete: true,
      jobId: `assignment-version-${versionId}`,
    });
  },
  enqueueAssignmentAttachmentScan: async ({ orgId, assignmentId, attachmentId }) => {
    await assignmentsQueue.add('scan-attachment', { orgId, assignmentId, attachmentId }, {
      removeOnComplete: true,
      jobId: `assignment-attachment-${attachmentId}`,
    });
  },
  enqueueLearningBlockPhoto: async ({ orgId, scope, recordId }) => {
    await learningBlocksQueue.add(
      'scan-photo',
      { action: 'scan-photo', orgId, scope, recordId },
      { removeOnComplete: true, jobId: `learning-block-photo-${scope}-${recordId}` },
    );
  },
  enqueueSelfDirectedExport: async ({ orgId, exportId }) => {
    await learningBlocksQueue.add(
      'self-directed-pdf',
      { action: 'self-directed-pdf', orgId, exportId },
      { removeOnComplete: true, jobId: `learning-block-export-${exportId}` },
    );
  },
  enqueueErrorPrintExport: async ({ orgId, exportId }) => {
    await learningBlocksQueue.add(
      'error-print-pdf',
      { action: 'error-print-pdf', orgId, exportId },
      { removeOnComplete: true, jobId: `learning-block-print-${exportId}` },
    );
  },
  enqueueXapiDelivery: async ({ orgId, endpointId, deliveryId, statement }) => {
    await integrationsQueue.add(
      'xapi-delivery',
      { action: 'xapi-delivery', orgId, endpointId, deliveryId, statement },
      {
        removeOnComplete: true,
        jobId: `xapi-delivery-${deliveryId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
      },
    );
  },
  integrationAllowedHosts: (env.INTEGRATION_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean),
  purgeIntegrationTemp: async (input) => {
    if (!input.tempKey) return;
    await integrationTempPurger.purge(input.tempKey);
  },
  publishCommunityEvent: async (groupId, event) => {
    await communityPublisher.publish(`comclass:community:${groupId}`, JSON.stringify(event));
  },
  corsOrigin: env.CORS_ORIGIN,
  allowRegistration: env.ALLOW_REGISTRATION,
  oidc,
  media,
  videoStore,
  egress,
  egressWebhook:
    env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
      ? { apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET }
      : null,
  livekit,
  logger: env.NODE_ENV === 'production',
});

async function shutdown(signal: string) {
  app.log.info({ signal }, '關閉 API 服務');
  await app.close();
  await media.close();
  await externalSignals.close();
  await importQueue.close();
  await artifactsQueue.close();
  await communityQueue.close();
  await assignmentsQueue.close();
  await learningBlocksQueue.close();
  await integrationsQueue.close();
  await communityPublisher.quit();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.PORT, host: '0.0.0.0' });
