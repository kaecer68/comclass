import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import {
  courses,
  courseEnrollments,
  integrationDeliveryLogs,
  integrationEndpoints,
  withTenantContext,
  type Database,
} from '@comclass/db';
import {
  ByosArchiveRequestSchema,
  CreateIntegrationEndpointSchema,
  OidcStatusResponseSchema,
  RosterImportRequestSchema,
  UpdateIntegrationEndpointSchema,
  XapiExportQuerySchema,
  XapiPushRequestSchema,
  OneRosterImportSchema,
  type XapiStatement,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { requireAuth } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { sealSecretString } from '../ai/byok.js';
import { OIDC_CLAIM_MAPPING_TEMPLATES, type OidcService } from '../auth/oidc.js';
import {
  applyRoster,
  previewRoster,
} from './roster.js';
import {
  applyOneRoster,
  exportOneRoster,
  previewOneRoster,
} from './oneroster.js';
import {
  buildClassArchive,
  gradebookToCsv,
  gradebookToXlsx,
  loadPublishedGradebook,
  type PublishedGradebook,
} from './grades.js';
import { buildPadsStatements } from './xapi.js';
import {
  archiveToByos,
  createByosAdapterFromEndpoint,
  validateIntegrationTempKey,
  listDeliveryLogs,
  toEndpointDto,
  type ArchiveTempPurgeInput,
  type IntegrationEndpointRow,
} from './service.js';
import type { ByosArchiveAdapter } from './byos.js';
import { assertSafeOutboundUrl } from './ssrf.js';
import type { XapiVersion } from '@comclass/contracts';

export interface IntegrationRoutesDeps {
  db: Database;
  jwtSecret: string;
  oidc?: OidcService;
  enqueueXapiDelivery?: (input: {
    orgId: string;
    endpointId: string;
    deliveryId: string;
    statement: XapiStatement;
  }) => Promise<void>;
  fetchImpl?: typeof fetch;
  byosAdapterFactory?: (endpoint: IntegrationEndpointRow) => ByosArchiveAdapter;
  purgeIntegrationTemp?: (input: ArchiveTempPurgeInput) => Promise<void>;
  allowedHosts?: string[];
  allowPrivateHosts?: boolean;
}


function integrationUrlPolicy(deps: IntegrationRoutesDeps) {
  const envHosts = (process.env.INTEGRATION_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);
  return {
    allowedHosts: deps.allowedHosts ?? envHosts,
    allowPrivateHosts: deps.allowPrivateHosts,
  };
}

async function validateEndpointConfigUrl(
  kind: IntegrationEndpointRow['kind'],
  config: Record<string, unknown>,
  deps: IntegrationRoutesDeps,
): Promise<void> {
  let raw = '';
  if (kind === 'xapi_lrs') raw = typeof config.url === 'string' ? config.url.trim() : '';
  else if (kind === 'byos_s3') {
    raw =
      typeof config.endpoint === 'string'
        ? config.endpoint.trim()
        : typeof config.baseUrl === 'string'
          ? config.baseUrl.trim()
          : '';
  } else if (kind === 'byos_webdav') {
    raw = typeof config.baseUrl === 'string' ? config.baseUrl.trim() : '';
  } else if (kind === 'byos_google_drive') {
    raw =
      typeof config.apiBaseUrl === 'string' && config.apiBaseUrl.trim()
        ? config.apiBaseUrl.trim()
        : 'https://www.googleapis.com';
  } else if (kind === 'byos_onedrive') {
    raw =
      typeof config.apiBaseUrl === 'string' && config.apiBaseUrl.trim()
        ? config.apiBaseUrl.trim()
        : 'https://graph.microsoft.com';
  }
  if (!raw) throw new AppError('VALIDATION_ERROR', '外部端點 URL 不可為空', 400);
  try {
    await assertSafeOutboundUrl(raw, integrationUrlPolicy(deps));
  } catch (error) {
    throw new AppError(
      'VALIDATION_ERROR',
      error instanceof Error ? error.message : '外部端點 URL 不合法',
      400,
    );
  }
}

async function requireOrgAdmin(request: FastifyRequest, jwtSecret: string): Promise<AuthClaims> {
  const auth = await requireAuth(request, jwtSecret);
  if (auth.role !== 'org_admin' && auth.role !== 'super_admin') {
    throw new AppError('FORBIDDEN', '僅學校管理員可使用外部系統整合', 403);
  }
  return auth;
}

async function requireTeacherOrAdmin(
  request: FastifyRequest,
  jwtSecret: string,
): Promise<AuthClaims> {
  const auth = await requireAuth(request, jwtSecret);
  if (!['teacher', 'org_admin', 'super_admin'].includes(auth.role)) {
    throw new AppError('FORBIDDEN', '僅教師或學校管理員可下載整班封包', 403);
  }
  return auth;
}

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
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ');
    throw new AppError('VALIDATION_ERROR', message || '參數格式錯誤', 400);
  }
  return parsed.data;
}

async function findEndpoint(
  db: Database,
  orgId: string,
  userId: string,
  endpointId: string,
): Promise<IntegrationEndpointRow> {
  const rows = await withTenantContext(db, { orgId, userId }, async (tx) =>
    tx
      .select()
      .from(integrationEndpoints)
      .where(
        and(
          eq(integrationEndpoints.id, endpointId),
          eq(integrationEndpoints.orgId, orgId),
        ),
      )
      .limit(1),
  );
  const endpoint = rows[0];
  if (!endpoint) throw new AppError('NOT_FOUND', '找不到整合端點', 404);
  return endpoint;
}

function buildStatementsForGradebook(
  gradebook: PublishedGradebook,
  options: { orgId: string; assignmentId?: string; version?: XapiVersion },
): XapiStatement[] {
  const statements: XapiStatement[] = [];
  for (const column of gradebook.columns) {
    if (options.assignmentId && column.assignmentId !== options.assignmentId) continue;
    const entries = gradebook.entries
      .filter((entry) => entry.distributionId === column.distributionId)
      .map((entry) => ({
        gradeEntryId: entry.gradeEntryId,
        studentId: entry.studentId,
        finalScore: entry.finalScore,
        updatedAt: entry.updatedAt,
      }));
    if (entries.length === 0) continue;
    statements.push(
      ...buildPadsStatements(
        {
          orgId: options.orgId,
          assignmentId: column.assignmentId,
          assignmentTitle: column.title,
          maxScore: column.maxScore,
          curriculumCodes: column.curriculumCodes,
          entries,
        },
        options.version ?? '1.0.3',
      ),
    );
  }
  return statements;
}

export function registerIntegrationRoutes(
  app: FastifyInstance,
  deps: IntegrationRoutesDeps,
): void {
  app.get('/api/v1/integrations/oidc/status', async (request, reply) => {
    await requireOrgAdmin(request, deps.jwtSecret);
    const service = deps.oidc;
    const templates = service
      ? service.templateStatuses()
      : Object.entries(OIDC_CLAIM_MAPPING_TEMPLATES).map(([id, mapping]) => ({
          id,
          label:
            id === 'educloud'
              ? '教育部教育雲'
              : id === 'county_openid'
                ? '縣市 OpenID'
                : id === 'google'
                  ? 'Google'
                  : id === 'microsoft'
                    ? 'Microsoft'
                    : id === 'dex'
                      ? 'Dex'
                      : '通用 OIDC',
          issuer:
            id === 'educloud'
              ? 'https://oidc.tanet.edu.tw'
              : id === 'google'
                ? 'https://accounts.google.com'
                : '',
          scopes:
            id === 'educloud'
              ? 'openid profile email eduinfo classinfo rolecheck'
              : 'openid email profile',
          enabled: false,
          claimMapping: mapping as unknown as Record<string, string>,
        }));
    const response = OidcStatusResponseSchema.parse({
      templates,
      configuredProviders: service?.listProviders() ?? [],
      defaultRole: service?.config.defaultRole ?? 'student',
      allowedEmailDomains: service?.config.allowedEmailDomains ?? [],
      claimMappingOverride: service?.config.claimMappingOverride
        ? Object.fromEntries(
            Object.entries(service.config.claimMappingOverride).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
          )
        : null,
    });
    return reply.send(response);
  });

  app.get('/api/v1/integrations/endpoints', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .select()
          .from(integrationEndpoints)
          .where(eq(integrationEndpoints.orgId, auth.orgId))
          .orderBy(desc(integrationEndpoints.createdAt)),
    );
    return reply.send({ endpoints: rows.map(toEndpointDto) });
  });

  app.post('/api/v1/integrations/endpoints', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const body = parseOrThrow(CreateIntegrationEndpointSchema, request.body ?? {});
    if (body.kind === 'xapi_lrs') {
      const url = typeof body.config.url === 'string' ? body.config.url : '';
      if (!url) throw new AppError('VALIDATION_ERROR', 'xAPI LRS 端點需要 config.url', 400);
      try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
      } catch {
        throw new AppError('VALIDATION_ERROR', 'xAPI LRS URL 格式錯誤', 400);
      }
    }
    if (body.kind === 'byos_s3' && typeof body.config.bucket !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'S3 歸檔端點需要 config.bucket', 400);
    }
    if (body.kind === 'byos_webdav' && typeof body.config.baseUrl !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'WebDAV 歸檔端點需要 config.baseUrl', 400);
    }
    if (body.kind === 'byos_s3' && typeof body.config.endpoint !== 'string' && typeof body.config.baseUrl !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'S3 歸檔端點需要 config.endpoint', 400);
    }
    await validateEndpointConfigUrl(body.kind, body.config, deps);
    const credentialsEnc = body.credentials
      ? sealSecretString(JSON.stringify(body.credentials))
      : null;
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .insert(integrationEndpoints)
          .values({
            orgId: auth.orgId,
            kind: body.kind,
            name: body.name,
            configJson: body.config,
            credentialsEnc,
            enabled: body.enabled,
            purgeAfterArchive: body.purgeAfterArchive,
            createdBy: auth.sub,
          })
          .returning(),
    );
    return reply.status(201).send(toEndpointDto(rows[0]!));
  });

  app.patch('/api/v1/integrations/endpoints/:id', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const params = request.params as { id: string };
    const endpoint = await findEndpoint(deps.db, auth.orgId, auth.sub, params.id);
    const body = parseOrThrow(UpdateIntegrationEndpointSchema, request.body ?? {});
    const nextConfig = (body.config ?? endpoint.configJson) as Record<string, unknown>;
    await validateEndpointConfigUrl(endpoint.kind, nextConfig, deps);
    const credentialsEnc =
      body.credentials === undefined
        ? endpoint.credentialsEnc
        : sealSecretString(JSON.stringify(body.credentials));
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .update(integrationEndpoints)
          .set({
            name: body.name ?? endpoint.name,
            configJson: body.config ?? endpoint.configJson,
            credentialsEnc,
            enabled: body.enabled ?? endpoint.enabled,
            purgeAfterArchive: body.purgeAfterArchive ?? endpoint.purgeAfterArchive,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(integrationEndpoints.id, endpoint.id),
              eq(integrationEndpoints.orgId, auth.orgId),
            ),
          )
          .returning(),
    );
    return reply.send(toEndpointDto(rows[0]!));
  });

  app.delete('/api/v1/integrations/endpoints/:id', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const params = request.params as { id: string };
    await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) =>
      tx
        .delete(integrationEndpoints)
        .where(
          and(
            eq(integrationEndpoints.id, params.id),
            eq(integrationEndpoints.orgId, auth.orgId),
          ),
        ),
    );
    return reply.status(204).send();
  });

  app.post('/api/v1/integrations/roster/preview', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const body = parseOrThrow(RosterImportRequestSchema, request.body ?? {});
    const result = await previewRoster(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      request: body,
    });
    return reply.send(result);
  });

  app.post('/api/v1/integrations/roster/apply', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const body = parseOrThrow(RosterImportRequestSchema, request.body ?? {});
    const result = await applyRoster(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      request: body,
    });
    return reply.send(result);
  });

  app.post('/api/v1/integrations/oneroster/preview', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const body = parseOrThrow(OneRosterImportSchema, request.body ?? {});
    const result = await previewOneRoster(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      request: body,
    });
    return reply.send(result);
  });

  app.post('/api/v1/integrations/oneroster/apply', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const body = parseOrThrow(OneRosterImportSchema, request.body ?? {});
    const result = await applyOneRoster(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      request: body,
    });
    return reply.send(result);
  });

  app.get('/api/v1/integrations/oneroster/export', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const query = request.query as { courseId?: string; bom?: string };
    if (!query.courseId) throw new AppError('VALIDATION_ERROR', '缺少 courseId', 400);
    const zip = await exportOneRoster(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      courseId: query.courseId,
      bom: query.bom !== '0',
    });
    if (!zip) throw new AppError('NOT_FOUND', '找不到班級', 404);
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', 'attachment; filename="oneroster-export.zip"')
      .send(zip);
  });

  app.get('/api/v1/integrations/courses/:courseId/grades/export', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const params = request.params as { courseId: string };
    const query = request.query as { format?: string; mode?: string };
    const format = query.format === 'xlsx' ? 'xlsx' : 'csv';
    const mode =
      query.mode === 'xinhe' ? 'xinhe' : query.mode === 'standard' ? 'standard' : 'quanyi';
    const gradebook = await loadPublishedGradebook(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      courseId: params.courseId,
    });
    if (!gradebook) throw new AppError('NOT_FOUND', '找不到班級', 404);
    const filenameBase = `grades-${mode}-${gradebook.course.id.slice(0, 8)}`;
    if (format === 'xlsx') {
      const buffer = gradebookToXlsx(gradebook);
      return reply
        .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('content-disposition', `attachment; filename="${filenameBase}.xlsx"`)
        .send(buffer);
    }
    const csv = `\uFEFF${gradebookToCsv(gradebook, mode)}`;
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${filenameBase}.csv"`)
      .send(csv);
  });

  app.get('/api/v1/integrations/courses/:courseId/archive.zip', async (request, reply) => {
    const auth = await requireTeacherOrAdmin(request, deps.jwtSecret);
    const params = request.params as { courseId: string };
    if (auth.role === 'teacher') {
      const courseRows = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .select({ createdBy: courses.createdBy })
            .from(courses)
            .where(and(eq(courses.id, params.courseId), eq(courses.orgId, auth.orgId)))
            .limit(1),
      );
      const course = courseRows[0];
      if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
      if (course.createdBy !== auth.sub) {
        const enroll = await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) =>
            tx
              .select({ role: courseEnrollments.courseRole })
              .from(courseEnrollments)
              .where(
                and(
                  eq(courseEnrollments.courseId, params.courseId),
                  eq(courseEnrollments.userId, auth.sub),
                  eq(courseEnrollments.orgId, auth.orgId),
                ),
              )
              .limit(1),
        );
        if (!enroll[0] || !['teacher', 'co_teacher'].includes(enroll[0].role)) {
          throw new AppError('FORBIDDEN', '您無權下載此班級封包', 403);
        }
      }
    }
    const gradebook = await loadPublishedGradebook(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      courseId: params.courseId,
    });
    if (!gradebook) throw new AppError('NOT_FOUND', '找不到班級', 404);
    const archive = buildClassArchive(gradebook);
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="class-archive-${params.courseId}.zip"`)
      .send(archive.zip);
  });

  app.get('/api/v1/integrations/xapi/export', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const query = parseOrThrow(XapiExportQuerySchema, request.query ?? {});
    let courseIds: string[] = [];
    if (query.courseId) courseIds = [query.courseId];
    else {
      const rows = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .select({ id: courses.id })
            .from(courses)
            .where(eq(courses.orgId, auth.orgId)),
      );
      courseIds = rows.map((row) => row.id);
    }
    const statements: XapiStatement[] = [];
    for (const courseId of courseIds) {
      const gradebook = await loadPublishedGradebook(deps.db, {
        orgId: auth.orgId,
        userId: auth.sub,
        courseId,
      });
      if (!gradebook) continue;
      const built = buildStatementsForGradebook(gradebook, {
        orgId: auth.orgId,
        assignmentId: query.assignmentId,
      });
      statements.push(...built);
    }
    if (query.format === 'ndjson') {
      return reply
        .header('content-type', 'application/x-ndjson; charset=utf-8')
        .header('content-disposition', 'attachment; filename="pads-statements.ndjson"')
        .send(`${statements.map((statement) => JSON.stringify(statement)).join('\n')}\n`);
    }
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', 'attachment; filename="pads-statements.json"')
      .send({ statements });
  });

  app.post('/api/v1/integrations/xapi/push', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const body = parseOrThrow(XapiPushRequestSchema, request.body ?? {});
    if (!body.courseId) throw new AppError('VALIDATION_ERROR', 'xAPI 推送需要 courseId', 400);
    const endpoint = await findEndpoint(deps.db, auth.orgId, auth.sub, body.endpointId);
    if (endpoint.kind !== 'xapi_lrs') {
      throw new AppError('VALIDATION_ERROR', '此端點不是 xAPI LRS', 400);
    }
    if (!endpoint.enabled) throw new AppError('CONFLICT', '此整合端點已停用', 409);
    await validateEndpointConfigUrl(endpoint.kind, (endpoint.configJson ?? {}) as Record<string, unknown>, deps);
    const version =
      typeof (endpoint.configJson as Record<string, unknown>).xapiVersion === 'string' &&
      ['1.0.3', '2.0.0'].includes((endpoint.configJson as Record<string, unknown>).xapiVersion as string)
        ? ((endpoint.configJson as Record<string, unknown>).xapiVersion as XapiVersion)
        : '1.0.3';
    const gradebook = await loadPublishedGradebook(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      courseId: body.courseId,
    });
    if (!gradebook) throw new AppError('NOT_FOUND', '找不到班級', 404);
    const statements = buildStatementsForGradebook(gradebook, {
      orgId: auth.orgId,
      assignmentId: body.assignmentId,
      version,
    });
    let created = 0;
    let queued = 0;
    for (const statement of statements) {
      const payload = JSON.stringify(statement);
      const payloadSha256 = createHash('sha256').update(payload).digest('hex');
      const idempotencyKey = `pads:${statement.id}:${payloadSha256}`;
      const inserted = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .insert(integrationDeliveryLogs)
            .values({
              orgId: auth.orgId,
              endpointId: endpoint.id,
              deliveryKind: 'xapi_statement',
              idempotencyKey,
              status: 'pending',
              attemptCount: 0,
              payloadSha256,
            })
            .onConflictDoNothing()
            .returning(),
      );
      if (inserted[0]) {
        created += 1;
        if (deps.enqueueXapiDelivery) {
          await deps.enqueueXapiDelivery({
            orgId: auth.orgId,
            endpointId: endpoint.id,
            deliveryId: inserted[0].id,
            statement,
          });
          queued += 1;
        }
      }
    }
    return reply.status(202).send({ created, queued, statements: statements.length });
  });

  app.get('/api/v1/integrations/deliveries', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const query = request.query as { endpointId?: string };
    const logs = await listDeliveryLogs(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      endpointId: query.endpointId,
    });
    return reply.send({ logs });
  });

  app.post('/api/v1/integrations/endpoints/:id/archive', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const params = request.params as { id: string };
    const endpoint = await findEndpoint(deps.db, auth.orgId, auth.sub, params.id);
    if (
      endpoint.kind !== 'byos_s3' &&
      endpoint.kind !== 'byos_webdav' &&
      endpoint.kind !== 'byos_google_drive' &&
      endpoint.kind !== 'byos_onedrive'
    ) {
      throw new AppError('VALIDATION_ERROR', '此端點不是 BYOS 歸檔端點', 400);
    }
    if (!endpoint.enabled) throw new AppError('CONFLICT', '此整合端點已停用', 409);
    await validateEndpointConfigUrl(endpoint.kind, (endpoint.configJson ?? {}) as Record<string, unknown>, deps);
    const body = parseOrThrow(ByosArchiveRequestSchema, request.body ?? {});
    if (body.tempKey) {
      try {
        validateIntegrationTempKey(auth.orgId, body.tempKey);
      } catch (error) {
        throw new AppError('VALIDATION_ERROR', error instanceof Error ? error.message : '暫存鍵不合法', 400);
      }
    }
    let payload: Buffer;
    if (body.contentBase64) {
      payload = Buffer.from(body.contentBase64, 'base64');
    } else if (body.courseId) {
      const gradebook = await loadPublishedGradebook(deps.db, {
        orgId: auth.orgId,
        userId: auth.sub,
        courseId: body.courseId,
      });
      if (!gradebook) throw new AppError('NOT_FOUND', '找不到班級', 404);
      payload = buildClassArchive(gradebook).zip;
    } else {
      throw new AppError('VALIDATION_ERROR', '請提供 courseId 或 contentBase64', 400);
    }
    if (payload.length === 0) throw new AppError('VALIDATION_ERROR', '歸檔內容不可為空', 400);
    const remoteKey =
      body.remoteKey ??
      `archive/${body.courseId ?? 'manual'}/${new Date().toISOString().replace(/[:.]/g, '-')}.zip`;
    const adapter =
      deps.byosAdapterFactory?.(endpoint) ??
      createByosAdapterFromEndpoint(endpoint, { fetchImpl: deps.fetchImpl });
    const result = await archiveToByos({
      db: deps.db,
      orgId: auth.orgId,
      userId: auth.sub,
      endpoint,
      body: payload,
      remoteKey,
      contentType: body.contentType,
      idempotencyKey: body.idempotencyKey,
      tempKey: body.tempKey,
      adapter,
      purgeTemp: deps.purgeIntegrationTemp,
    });
    return reply.status(result.status === 'failed' ? 502 : 200).send(result);
  });

  // 為避免舊版呼叫習慣造成 404，提供別名路徑。
  app.get('/api/v1/integrations/grade-export', async (request, reply) => {
    const auth = await requireOrgAdmin(request, deps.jwtSecret);
    const query = request.query as { courseId?: string; format?: string; mode?: string };
    if (!query.courseId) throw new AppError('VALIDATION_ERROR', '缺少 courseId', 400);
    const format = query.format === 'xlsx' ? 'xlsx' : 'csv';
    const mode =
      query.mode === 'xinhe' ? 'xinhe' : query.mode === 'standard' ? 'standard' : 'quanyi';
    const gradebook = await loadPublishedGradebook(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      courseId: query.courseId,
    });
    if (!gradebook) throw new AppError('NOT_FOUND', '找不到班級', 404);
    if (format === 'xlsx') {
      return reply
        .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .send(gradebookToXlsx(gradebook));
    }
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .send(`\uFEFF${gradebookToCsv(gradebook, mode)}`);
  });
}
