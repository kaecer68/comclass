import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import {
  ltiGradeSyncLogs,
  withTenantContext,
} from '@comclass/db';
import {
  CreateLtiPlatformSchema,
  LtiAgsSyncSchema,
  LtiDeepLinkingResponseRequestSchema,
  LtiLaunchBodySchema,
  LtiLoginInitiationSchema,
  LtiNrpsRequestSchema,
  LtiTicketExchangeSchema,
  UpdateLtiPlatformSchema,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { requireAuth } from '../auth/guard.js';
import {
  createPlatform,
  exchangeLtiTicket,
  buildDeepLinkingResponse,
  importLtiNrps,
  initiateLogin,
  launchLti,
  listPlatforms,
  previewLtiNrps,
  renderLtiStorageBridgeHtml,
  syncLtiAgs,
  updatePlatform,
  type LtiDeps,
} from './service.js';
import {
  createLtiKey,
  listLtiKeys,
  promoteLtiKey,
  retireLtiKey,
  getPublicToolJwks,
} from './keys.js';

function parseOrThrow<T>(
  schema: {
    safeParse: (value: unknown) =>
      | { success: true; data: T }
      | { success: false; error: { issues: Array<{ message: string; path: ReadonlyArray<PropertyKey> }> } };
  },
  value: unknown,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(
      'VALIDATION_ERROR',
      parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ') ||
        '參數格式錯誤',
      400,
    );
  }
  return parsed.data;
}

async function requireAdmin(request: FastifyRequest, jwtSecret: string) {
  const auth = await requireAuth(request, jwtSecret);
  if (auth.role !== 'org_admin' && auth.role !== 'super_admin') {
    throw new AppError('FORBIDDEN', '僅學校管理員可使用 LTI 管理功能', 403);
  }
  return auth;
}

async function requireTeacherOrAdmin(request: FastifyRequest, jwtSecret: string) {
  const auth = await requireAuth(request, jwtSecret);
  if (!['teacher', 'org_admin', 'super_admin'].includes(auth.role)) {
    throw new AppError('FORBIDDEN', '僅教師或學校管理員可使用此功能', 403);
  }
  return auth;
}

export function registerLtiRoutes(app: FastifyInstance, deps: LtiDeps): void {
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_request, body, done) => {
      const params = new URLSearchParams(String(body));
      done(null, Object.fromEntries(params.entries()));
    },
  );

  app.get('/api/v1/lti/jwks.json', async (_request, reply) => {
    const keys = await getPublicToolJwks(deps.db);
    return reply.send({ keys });
  });

  const sendLoginResponse = (
    reply: { type: (value: string) => { send: (payload: string) => unknown }; redirect: (url: string) => unknown },
    result: Awaited<ReturnType<typeof initiateLogin>>,
  ) => {
    if (result.storageMode === 'top_level') {
      return reply.redirect(result.redirectUrl);
    }
    const html = renderLtiStorageBridgeHtml({
      state: result.state,
      redirectUrl: result.redirectUrl,
      platformOrigin: result.platformOrigin,
    });
    return reply.type('text/html; charset=utf-8').send(html);
  };

  app.get('/api/v1/lti/login', async (request, reply) => {
    const input = parseOrThrow(LtiLoginInitiationSchema, request.query ?? {});
    const result = await initiateLogin(deps, input);
    return sendLoginResponse(reply, result);
  });

  app.post('/api/v1/lti/login', async (request, reply) => {
    const input = parseOrThrow(LtiLoginInitiationSchema, request.body ?? {});
    const result = await initiateLogin(deps, input);
    return sendLoginResponse(reply, result);
  });

  app.post('/api/v1/lti/launch', async (request, reply) => {
    const body = parseOrThrow(LtiLaunchBodySchema, request.body ?? {});
    const result = await launchLti(deps, body);
    return reply.send(result);
  });

  app.post('/api/v1/lti/ticket/exchange', async (request, reply) => {
    const body = parseOrThrow(LtiTicketExchangeSchema, request.body ?? {});
    const result = await exchangeLtiTicket(deps, body.ticket);
    return reply.send(result);
  });

  app.get('/api/v1/lti/platforms', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const platforms = await listPlatforms(deps, auth.orgId, auth.sub);
    return reply.send({ platforms });
  });

  app.post('/api/v1/lti/platforms', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const input = parseOrThrow(CreateLtiPlatformSchema, request.body ?? {});
    const platform = await createPlatform(deps, auth.orgId, auth.sub, input);
    return reply.status(201).send(platform);
  });

  app.patch('/api/v1/lti/platforms/:id', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const params = request.params as { id: string };
    const input = parseOrThrow(UpdateLtiPlatformSchema, request.body ?? {});
    const platform = await updatePlatform(deps, auth.orgId, auth.sub, params.id, input);
    return reply.send(platform);
  });

  app.get('/api/v1/lti/tool-config', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const base = (deps.publicBaseUrl ?? 'https://comclass.org').replace(/\/$/, '');
    return reply.send({
      title: 'ComClass 班聯網 LTI 1.3 Tool',
      description: 'ComClass 班聯網 LTI 1.3 Advantage Tool（Moodle 4.x／Canvas）',
      issuer: base,
      client_id: `comclass-lti-${auth.orgId}`,
      oidc_initiation_url: `${base}/api/v1/lti/login`,
      target_link_uri: `${base}/api/v1/lti/launch`,
      public_jwks_url: `${base}/api/v1/lti/jwks.json`,
      redirect_uris: [`${base}/api/v1/lti/launch`],
      deep_linking_url: `${base}/api/v1/lti/launch`,
      custom_fields: {
        default_launch_mode: 'new_tab',
      },
    });
  });

  app.get('/api/v1/lti/keys', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const keys = await listLtiKeys(deps.db, auth.orgId, auth.sub);
    return reply.send({ keys });
  });

  app.post('/api/v1/lti/keys/rotate', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const created = await createLtiKey(deps.db, { orgId: auth.orgId, userId: auth.sub });
    return reply.status(201).send(created);
  });

  app.post('/api/v1/lti/keys/:id/promote', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const params = request.params as { id: string };
    const keys = await promoteLtiKey(deps.db, { orgId: auth.orgId, userId: auth.sub, id: params.id });
    return reply.send({ keys });
  });

  app.post('/api/v1/lti/keys/:id/retire', async (request, reply) => {
    const auth = await requireAdmin(request, deps.jwtSecret);
    const params = request.params as { id: string };
    const keys = await retireLtiKey(deps.db, { orgId: auth.orgId, userId: auth.sub, id: params.id });
    return reply.send({ keys });
  });

  app.post('/api/v1/lti/deep-linking/response', async (request, reply) => {
    const auth = await requireTeacherOrAdmin(request, deps.jwtSecret);
    const input = parseOrThrow(LtiDeepLinkingResponseRequestSchema, request.body ?? {});
    const result = await buildDeepLinkingResponse(deps, auth.orgId, auth.sub, input);
    return reply.send(result);
  });

  app.post('/api/v1/lti/ags/sync', async (request, reply) => {
    const auth = await requireTeacherOrAdmin(request, deps.jwtSecret);
    const input = parseOrThrow(LtiAgsSyncSchema, request.body ?? {});
    const result = await syncLtiAgs(deps, auth.orgId, auth.sub, input);
    return reply.send(result);
  });

  app.get('/api/v1/lti/ags/logs', async (request, reply) => {
    const auth = await requireTeacherOrAdmin(request, deps.jwtSecret);
    const query = request.query as { resourceLinkId?: string };
    const logs = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      (tx) =>
        tx
          .select()
          .from(ltiGradeSyncLogs)
          .where(
            query.resourceLinkId
              ? and(
                  eq(ltiGradeSyncLogs.orgId, auth.orgId),
                  eq(ltiGradeSyncLogs.resourceLinkId, query.resourceLinkId),
                )
              : eq(ltiGradeSyncLogs.orgId, auth.orgId),
          )
          .orderBy(desc(ltiGradeSyncLogs.createdAt))
          .limit(100),
    );
    return reply.send({
      logs: logs.map((row) => ({
        id: row.id,
        resourceLinkId: row.resourceLinkId,
        assignmentId: row.assignmentId,
        userId: row.userId,
        idempotencyKey: row.idempotencyKey,
        scoreGiven: Number(row.scoreGiven),
        scoreMaximum: Number(row.scoreMaximum),
        status: row.status,
        errorMessage: row.errorMessage,
        syncedAt: row.syncedAt ? row.syncedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  });

  app.post('/api/v1/lti/nrps/preview', async (request, reply) => {
    const auth = await requireTeacherOrAdmin(request, deps.jwtSecret);
    const input = parseOrThrow(LtiNrpsRequestSchema, request.body ?? {});
    const result = await previewLtiNrps(deps, auth.orgId, auth.sub, input);
    return reply.send(result);
  });

  app.post('/api/v1/lti/nrps/import', async (request, reply) => {
    const auth = await requireTeacherOrAdmin(request, deps.jwtSecret);
    const input = parseOrThrow(LtiNrpsRequestSchema, request.body ?? {});
    const result = await importLtiNrps(deps, auth.orgId, auth.sub, input);
    return reply.send(result);
  });
}
