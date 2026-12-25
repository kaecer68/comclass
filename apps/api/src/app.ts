import { sql } from 'drizzle-orm';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { validatorCompiler } from 'fastify-type-provider-zod';
import { ZodError } from 'zod';
import type { Database } from '@comclass/db';
import { createApiError, parseCorsOrigin } from '@comclass/contracts';
import { AppError } from './errors.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerLessonRoutes } from './modules/lessons/routes.js';
import { registerSessionRoutes } from './modules/sessions/routes.js';
import { registerBridgeRoutes } from './modules/sessions/bridge-routes.js';
import { registerHubBridgeRoutes } from './modules/sessions/hub-bridge-routes.js';
import { registerRemoteRoutes } from './modules/remote/routes.js';
import { registerWhiteboardRoutes } from './modules/whiteboards/routes.js';
import { registerMediaRoutes } from './modules/media/routes.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { registerCourseRoutes } from './modules/courses/routes.js';
import { registerParentRoutes } from './modules/parents/routes.js';
import type { MediaService } from './modules/media/service.js';
import type { ExternalSignalPublisher } from './modules/sessions/external-signal.js';
import { registerFieldRoutes } from './modules/field/routes.js';
import { registerFieldGuestRoutes } from './modules/field/guest-routes.js';
import type { BridgePlatformClient } from './modules/field/bridge-platform-client.js';
import { registerCurriculumRoutes } from './modules/curriculum/routes.js';
import { registerImportRoutes } from './modules/import/routes.js';
import { registerImpactRoutes } from './modules/impact/routes.js';
import type { EmbeddingClient } from './modules/ai/embeddings.js';
import type { LlmClient } from './modules/ai/llm.js';
import type { AiTutorHintClient } from './modules/ai/platform-client.js';
import { registerAiRoutes } from './modules/ai/routes.js';
import { registerTutorRoutes } from './modules/ai/tutor-routes.js';
import { registerByokRoutes } from './modules/ai/byok-routes.js';
import { registerAiRegistryRoutes } from './modules/ai/registry-routes.js';
import { registerAiAuditRoutes } from './modules/ai/audit-routes.js';
import type { OidcService } from './modules/auth/oidc.js';
import { registerVideoRoutes } from './modules/video/routes.js';
import { registerM78Routes } from './modules/m7-8/routes.js';
import { registerArtifactRoutes } from './modules/artifacts/routes.js';
import { registerCommunityRoutes } from './modules/community/routes.js';
import { registerAssignmentRoutes } from './modules/assignments/routes.js';
import { registerLearningBlocksRoutes } from './modules/learning-blocks/routes.js';
import { registerIntegrationRoutes } from './modules/integrations/routes.js';
import { registerLtiRoutes } from './modules/lti/routes.js';
import { registerPublicSessionRoutes } from './modules/sessions/public-routes.js';
import type { EgressClient } from './modules/video/egress.js';
import type { SystemCapabilities } from '@comclass/contracts';
import { deriveSystemCapabilities } from './modules/system/capabilities.js';
import { registerSystemRoutes } from './modules/system/routes.js';
import type { VideoStore } from './modules/video/storage.js';
import type { LiveKitTokenConfig } from './modules/video/livekit.js';

export interface ApiDeps {
  db: Database;
  jwtSecret: string;
  corsOrigin?: string | boolean;
  allowRegistration?: boolean;
  oidc?: OidcService;
  media?: MediaService;
  videoStore?: VideoStore;
  egress?: EgressClient | null;
  egressWebhook?: { apiKey: string; apiSecret: string } | null;
  publicBaseUrl?: string;
  hubApiUrl?: string;
  hubBridgeHmacSecret?: string;
  hubFetch?: typeof fetch;
  livekit?: LiveKitTokenConfig | null;
  publishExternalSignal?: ExternalSignalPublisher['publish'];
  embedding?: EmbeddingClient | null;
  llm?: LlmClient | null;
  aiPlatform?: AiTutorHintClient | null;
  /** ADR-026 P3 S2：platform 模式外景控制面 adapter；未注入＝完全現行本地路徑。 */
  bridgePlatform?: BridgePlatformClient | null;
  enqueueImport?: (orgId: string, jobId: string) => Promise<void>;
  enqueueImpact?: (orgId: string, attestationId: string) => Promise<void>;
  enqueueArtifacts?: (input: { orgId: string; sessionId: string }) => Promise<void>;
  enqueueArtifactExport?: (input: { orgId: string; exportId: string }) => Promise<void>;
  enqueueCommunityAttachment?: (input: { orgId: string; attachmentId: string }) => Promise<void>;
  enqueueSubmissionScan?: (input: { orgId: string; versionId: string }) => Promise<void>;
  enqueueAssignmentAttachmentScan?: (input: { orgId: string; assignmentId: string; attachmentId: string }) => Promise<void>;
  enqueueLearningBlockPhoto?: (input: { orgId: string; scope: 'self-directed' | 'error-notebook'; recordId: string }) => Promise<void>;
  enqueueSelfDirectedExport?: (input: { orgId: string; exportId: string }) => Promise<void>;
  enqueueErrorPrintExport?: (input: { orgId: string; exportId: string }) => Promise<void>;
  enqueueXapiDelivery?: (input: {
    orgId: string;
    endpointId: string;
    deliveryId: string;
    statement: import('@comclass/contracts').XapiStatement;
  }) => Promise<void>;
  integrationFetch?: typeof fetch;
  integrationAllowedHosts?: string[];
  integrationAllowPrivateHosts?: boolean;
  integrationByosAdapterFactory?: import('./modules/integrations/routes.js').IntegrationRoutesDeps['byosAdapterFactory'];
  byosAdapterFactory?: import('./modules/integrations/routes.js').IntegrationRoutesDeps['byosAdapterFactory'];
  /** 系統能力宣告（ADR-026 P1b）；未注入時以空環境推導（ce、未設定的保守預設） */
  systemCapabilities?: SystemCapabilities;
  purgeIntegrationTemp?: import('./modules/integrations/routes.js').IntegrationRoutesDeps['purgeIntegrationTemp'];
  publishCommunityEvent?: (groupId: string, event: import('@comclass/contracts').CommunityServerMessage) => Promise<void>;
  logger?: boolean;
}

export function buildApiApp(deps: ApiDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });
  app.setValidatorCompiler(validatorCompiler);

  void app.register(cors, { origin: parseCorsOrigin(deps.corsOrigin) });
  void app.register(rateLimit, { global: false });

  app.get('/healthz', async () => ({ status: 'ok' }));
  registerSystemRoutes(app, {
    capabilities: deps.systemCapabilities ?? deriveSystemCapabilities({}),
  });
  app.get('/readyz', async (_request, reply) => {
    await deps.db.execute(sql`SELECT 1`);
    return reply.send({ status: 'ready' });
  });

  registerAuthRoutes(app, deps);
  registerLessonRoutes(app, deps);
  registerSessionRoutes(app, deps);
  registerBridgeRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    publishExternalSignal: deps.publishExternalSignal,
    bridgePlatform: deps.bridgePlatform ?? null,
  });
  registerHubBridgeRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    hubApiUrl: deps.hubApiUrl,
    hubBridgeHmacSecret: deps.hubBridgeHmacSecret,
    hubFetch: deps.hubFetch,
  });
  registerRemoteRoutes(app, deps);
  registerWhiteboardRoutes(app, deps);
  registerMediaRoutes(app, deps);
  registerAdminRoutes(app, deps);
  registerVideoRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    videoStore: deps.videoStore,
    egress: deps.egress ?? null,
    egressWebhook: deps.egressWebhook ?? null,
    livekit: deps.livekit ?? null,
    publicBaseUrl: deps.publicBaseUrl,
  });
  registerCourseRoutes(app, deps);
  registerParentRoutes(app, deps);
  registerM78Routes(app, { db: deps.db, jwtSecret: deps.jwtSecret });
  registerArtifactRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: deps.media,
    enqueueArtifacts: deps.enqueueArtifacts,
    enqueueArtifactExport: deps.enqueueArtifactExport,
  });
  registerCommunityRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: deps.media,
    enqueueCommunityAttachment: deps.enqueueCommunityAttachment,
    publishCommunityEvent: deps.publishCommunityEvent,
  });
  registerAssignmentRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: deps.media,
    llm: deps.llm ?? null,
    enqueueSubmissionScan: deps.enqueueSubmissionScan,
    enqueueAssignmentAttachmentScan: deps.enqueueAssignmentAttachmentScan,
  });
  registerLearningBlocksRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: deps.media,
    llm: deps.llm ?? null,
    enqueueLearningBlockPhoto: deps.enqueueLearningBlockPhoto,
    enqueueSelfDirectedExport: deps.enqueueSelfDirectedExport,
    enqueueErrorPrintExport: deps.enqueueErrorPrintExport,
  });
  registerIntegrationRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    oidc: deps.oidc,
    enqueueXapiDelivery: deps.enqueueXapiDelivery,
    fetchImpl: deps.integrationFetch,
    byosAdapterFactory: deps.integrationByosAdapterFactory ?? deps.byosAdapterFactory,
    allowedHosts: deps.integrationAllowedHosts,
    allowPrivateHosts: deps.integrationAllowPrivateHosts,
    purgeIntegrationTemp: deps.purgeIntegrationTemp,
  });
  registerLtiRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    publicBaseUrl: deps.publicBaseUrl,
    fetchImpl: deps.integrationFetch,
    allowedHosts: deps.integrationAllowedHosts,
    allowPrivateHosts: deps.integrationAllowPrivateHosts,
  });
  registerPublicSessionRoutes(app, { db: deps.db, jwtSecret: deps.jwtSecret });
  // 測試環境未注入 media 時，僅在實際呼叫外景路由才拋錯（惰性）
  const lazyMedia = (deps.media ?? new Proxy({} as MediaService, {
    get() {
      throw new Error('Media service is required for field routes');
    },
  })) as MediaService;
  registerAiRoutes(app, { jwtSecret: deps.jwtSecret, llm: deps.llm ?? null });
  registerTutorRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    llm: deps.llm ?? null,
    aiPlatform: deps.aiPlatform ?? null,
  });
  registerByokRoutes(app, { db: deps.db, jwtSecret: deps.jwtSecret });
  registerAiRegistryRoutes(app, { db: deps.db, jwtSecret: deps.jwtSecret });
  registerAiAuditRoutes(app, { db: deps.db, jwtSecret: deps.jwtSecret });
  registerImportRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: lazyMedia,
    enqueueImport: deps.enqueueImport ?? (async () => undefined),
  });
  registerImpactRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: lazyMedia,
    enqueueImpact: deps.enqueueImpact ?? (async () => undefined),
  });
  registerCurriculumRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    embedding: deps.embedding ?? null,
  });
  registerFieldRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    media: lazyMedia,
    publishExternalSignal: deps.publishExternalSignal,
  });
  registerFieldGuestRoutes(app, {
    db: deps.db,
    jwtSecret: deps.jwtSecret,
    livekit: deps.livekit ?? null,
    publishExternalSignal: deps.publishExternalSignal,
    bridgePlatform: deps.bridgePlatform ?? null,
  });

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(createApiError('NOT_FOUND', '找不到路由', request.id));
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.statusCode)
        .send(createApiError(error.code, error.message, request.id, error.details));
    }
    if (error instanceof ZodError) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '輸入資料格式錯誤', request.id, error.issues));
    }
    const fastifyError = error as { validation?: unknown; statusCode?: number; message?: string };
    if (fastifyError.validation) {
      return reply
        .status(400)
        .send(
          createApiError(
            'VALIDATION_ERROR',
            '輸入資料格式錯誤',
            request.id,
            fastifyError.validation,
          ),
        );
    }
    const statusCode = fastifyError.statusCode ?? 500;
    const code =
      statusCode === 404 ? 'NOT_FOUND' : statusCode === 401 ? 'UNAUTHORIZED' : 'INTERNAL_ERROR';
    return reply
      .status(statusCode)
      .send(
        createApiError(code, fastifyError.message ?? '伺服器內部錯誤', request.id),
      );
  });

  return app;
}
