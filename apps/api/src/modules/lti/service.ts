import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, createLocalJWKSet, jwtVerify } from 'jose';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  assignmentDistributions,
  assignments,
  courseEnrollments,
  courses,
  gradeEntries,
  ltiGradeSyncLogs,
  ltiLoginStates,
  ltiPlatforms,
  ltiResourceLinks,
  users,
  withTenantContext,
  type Database,
} from '@comclass/db';
import type {
  CreateLtiPlatformInput,
  LtiAgsSyncInput,
  LtiDeepLinkingResponseRequest,
  LtiLaunchBody,
  LtiLaunchResponse,
  LtiLoginInitiationInput,
  LtiNrpsRequest,
  LtiPlatform,
  LtiTicketExchangeResponse,
  UpdateLtiPlatformInput,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { assertSafeOutboundUrl } from '../integrations/ssrf.js';
import { signToken } from '../auth/jwt.js';

export type LtiPlatformRow = typeof ltiPlatforms.$inferSelect;
export type LtiResourceLinkRow = typeof ltiResourceLinks.$inferSelect;

export interface LtiDeps {
  db: Database;
  jwtSecret: string;
  publicBaseUrl?: string;
  fetchImpl?: typeof fetch;
  allowedHosts?: string[];
  allowPrivateHosts?: boolean;
}

function policy(deps: LtiDeps) {
  const envHosts = (process.env.INTEGRATION_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);
  return {
    allowedHosts: deps.allowedHosts ?? envHosts,
    allowPrivateHosts: deps.allowPrivateHosts,
  };
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderLtiStorageBridgeHtml(input: {
  state: string;
  redirectUrl: string;
  platformOrigin: string;
}): string {
  const stateJson = safeJsonForScript(input.state);
  const redirectJson = safeJsonForScript(input.redirectUrl);
  const originJson = safeJsonForScript(input.platformOrigin);
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<title>LTI 啟動中</title>
</head>
<body>
<p>正在完成 LTI 啟動…</p>
<script>
(function () {
  var state = ${stateJson};
  var redirectUrl = ${redirectJson};
  var platformOrigin = ${originJson};
  var message = {
    subject: 'lti.put_data',
    message_id: 'lti-state-' + state,
    key: 'state_' + state,
    value: state
  };
  var target = window.opener || window.parent;
  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    window.location.replace(redirectUrl);
  }
  function onMessage(event) {
    if (event.origin !== platformOrigin) return;
    var data = event.data;
    if (data && typeof data === 'object' && data.subject === 'lti.put_data' && data.message_id === message.message_id) {
      window.removeEventListener('message', onMessage);
      finish();
    }
  }
  window.addEventListener('message', onMessage);
  try {
    if (target) target.postMessage(message, platformOrigin);
  } catch (error) {
    finish();
    return;
  }
  window.setTimeout(finish, 500);
})();
</script>
</body>
</html>`;
}

function toPlatformDto(row: LtiPlatformRow): LtiPlatform {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    issuer: row.issuer,
    clientId: row.clientId,
    deploymentId: row.deploymentId,
    authLoginUrl: row.authLoginUrl,
    authTokenUrl: row.authTokenUrl,
    keysetUrl: row.keysetUrl,
    defaultLaunchMode: row.defaultLaunchMode,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function validateLtiUrl(deps: LtiDeps, url: string, label: string): Promise<void> {
  try {
    await assertSafeOutboundUrl(url, policy(deps));
  } catch (error) {
    throw new AppError(
      'VALIDATION_ERROR',
      `${label}：${error instanceof Error ? error.message : 'URL 不合法'}`,
      400,
    );
  }
}

export async function listPlatforms(
  deps: LtiDeps,
  orgId: string,
  userId: string,
): Promise<LtiPlatform[]> {
  const rows = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiPlatforms)
      .where(eq(ltiPlatforms.orgId, orgId))
      .orderBy(desc(ltiPlatforms.createdAt)),
  );
  return rows.map(toPlatformDto);
}

export async function createPlatform(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  input: CreateLtiPlatformInput,
): Promise<LtiPlatform> {
  await validateLtiUrl(deps, input.authLoginUrl, 'auth_login_url');
  await validateLtiUrl(deps, input.authTokenUrl, 'auth_token_url');
  await validateLtiUrl(deps, input.keysetUrl, 'keyset_url');
  const rows = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .insert(ltiPlatforms)
      .values({
        orgId,
        name: input.name,
        issuer: input.issuer,
        clientId: input.clientId,
        deploymentId: input.deploymentId,
        authLoginUrl: input.authLoginUrl,
        authTokenUrl: input.authTokenUrl,
        keysetUrl: input.keysetUrl,
        defaultLaunchMode: input.defaultLaunchMode,
        enabled: input.enabled,
      })
      .returning(),
  );
  return toPlatformDto(rows[0]!);
}

export async function updatePlatform(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  platformId: string,
  input: UpdateLtiPlatformInput,
): Promise<LtiPlatform> {
  const existingRows = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiPlatforms)
      .where(and(eq(ltiPlatforms.id, platformId), eq(ltiPlatforms.orgId, orgId)))
      .limit(1),
  );
  const existing = existingRows[0];
  if (!existing) throw new AppError('NOT_FOUND', '找不到 LTI 平台', 404);
  if (input.authLoginUrl) await validateLtiUrl(deps, input.authLoginUrl, 'auth_login_url');
  if (input.authTokenUrl) await validateLtiUrl(deps, input.authTokenUrl, 'auth_token_url');
  if (input.keysetUrl) await validateLtiUrl(deps, input.keysetUrl, 'keyset_url');
  const rows = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .update(ltiPlatforms)
      .set({
        name: input.name ?? existing.name,
        issuer: input.issuer ?? existing.issuer,
        clientId: input.clientId ?? existing.clientId,
        deploymentId: input.deploymentId ?? existing.deploymentId,
        authLoginUrl: input.authLoginUrl ?? existing.authLoginUrl,
        authTokenUrl: input.authTokenUrl ?? existing.authTokenUrl,
        keysetUrl: input.keysetUrl ?? existing.keysetUrl,
        defaultLaunchMode: input.defaultLaunchMode ?? existing.defaultLaunchMode,
        enabled: input.enabled ?? existing.enabled,
        updatedAt: new Date(),
      })
      .where(eq(ltiPlatforms.id, platformId))
      .returning(),
  );
  return toPlatformDto(rows[0]!);
}

export async function initiateLogin(
  deps: LtiDeps,
  input: LtiLoginInitiationInput,
): Promise<{ redirectUrl: string; state: string; nonce: string; storageMode: 'post_message' | 'top_level'; platformOrigin: string }> {
  const result = await deps.db.execute<{
    id: string;
    org_id: string;
    issuer: string;
    client_id: string;
    deployment_id: string;
    auth_login_url: string;
    keyset_url: string;
    default_launch_mode: string;
    enabled: boolean;
  }>(sql`SELECT * FROM lti_platform_lookup(${input.iss}, ${input.client_id}, ${input.deployment_id ?? null})`);
  const platform = result.rows[0];
  if (!platform) throw new AppError('NOT_FOUND', '找不到已啟用的 LTI 平台', 404);
  await validateLtiUrl(deps, platform.auth_login_url, 'auth_login_url');
  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  const storageMode =
    input.storage_mode ??
    (platform.default_launch_mode === 'iframe' ? 'post_message' : 'top_level');
  await withTenantContext(deps.db, { orgId: platform.org_id, userId: null }, (tx) =>
    tx.insert(ltiLoginStates).values({
      orgId: platform.org_id,
      platformId: platform.id,
      state,
      nonce,
      targetLinkUri: input.target_link_uri,
      storageMode,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    }),
  );
  const url = new URL(platform.auth_login_url);
  url.searchParams.set('iss', platform.issuer);
  url.searchParams.set('login_hint', input.login_hint);
  url.searchParams.set('target_link_uri', input.target_link_uri);
  url.searchParams.set('client_id', platform.client_id);
  url.searchParams.set('deployment_id', platform.deployment_id);
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('response_type', 'id_token');
  url.searchParams.set('response_mode', 'form_post');
  url.searchParams.set('scope', 'openid');
  url.searchParams.set('prompt', 'none');
  if (input.lti_message_hint) url.searchParams.set('lti_message_hint', input.lti_message_hint);
  return { redirectUrl: url.toString(), state, nonce, storageMode, platformOrigin: url.origin };
}

function roleFromLtiRoles(roles: unknown): 'teacher' | 'student' {
  if (!Array.isArray(roles)) return 'student';
  const joined = roles.map(String).join(' ');
  return /Instructor|Teacher|Administrator|Mentor|Staff/i.test(joined) ? 'teacher' : 'student';
}

async function resolveLtiUser(
  deps: LtiDeps,
  input: {
    orgId: string;
    platformId: string;
    sub: string;
    email: string | null;
    name: string | null;
    role: 'teacher' | 'student';
  },
): Promise<{ id: string; orgId: string; email: string; displayName: string; role: string }> {
  const oidcSub = `${input.platformId}:${input.sub}`;
  return withTenantContext(deps.db, { orgId: input.orgId, userId: null }, async (tx) => {
    const byOidc = await tx
      .select()
      .from(users)
      .where(
        and(
          eq(users.orgId, input.orgId),
          eq(users.oidcProvider, 'lti'),
          eq(users.oidcSub, oidcSub),
        ),
      )
      .limit(1);
    if (byOidc[0]) return byOidc[0];
    if (input.email) {
      const byEmail = await tx
        .select()
        .from(users)
        .where(and(eq(users.orgId, input.orgId), eq(users.email, input.email.toLowerCase())))
        .limit(1);
      if (byEmail[0]) {
        const updated = await tx
          .update(users)
          .set({ oidcProvider: 'lti', oidcSub, sourcedId: input.sub })
          .where(eq(users.id, byEmail[0].id))
          .returning();
        return updated[0] ?? byEmail[0];
      }
    }
    const syntheticEmail =
      input.email?.toLowerCase() ??
      `lti-${createHash('sha256').update(`${input.orgId}:${input.sub}`).digest('hex').slice(0, 24)}@lti.local`;
    const inserted = await tx
      .insert(users)
      .values({
        orgId: input.orgId,
        email: syntheticEmail,
        passwordHash: null,
        displayName: input.name ?? input.email ?? `LTI 使用者 ${input.sub.slice(0, 8)}`,
        role: input.role,
        oidcProvider: 'lti',
        oidcSub,
        sourcedId: input.sub,
      })
      .returning();
    return inserted[0]!;
  });
}

export async function launchLti(
  deps: LtiDeps,
  body: LtiLaunchBody,
): Promise<LtiLaunchResponse> {
  const stateResult = await deps.db.execute<{
    state_id: string;
    org_id: string;
    platform_id: string;
    nonce: string;
    target_link_uri: string;
    storage_mode: string;
    expires_at: string;
  }>(sql`SELECT * FROM lti_login_state_consume(${body.state})`);
  const state = stateResult.rows[0];
  if (!state) {
    throw new AppError('UNAUTHORIZED', 'LTI state 無效、已使用或已過期', 401);
  }
  const platformRows = await withTenantContext(
    deps.db,
    { orgId: state.org_id, userId: null },
    (tx) =>
      tx
        .select()
        .from(ltiPlatforms)
        .where(and(eq(ltiPlatforms.id, state.platform_id), eq(ltiPlatforms.orgId, state.org_id)))
        .limit(1),
  );
  const platform = platformRows[0];
  if (!platform || !platform.enabled) throw new AppError('FORBIDDEN', 'LTI 平台已停用', 403);
  await validateLtiUrl(deps, platform.keysetUrl, 'keyset_url');
  const fetchImpl = deps.fetchImpl ?? fetch;
  let keysetResponse: Response;
  try {
    keysetResponse = await fetchImpl(platform.keysetUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AppError('INTERNAL_ERROR', '無法取得 LTI 平台 JWKS', 502);
  }
  if (!keysetResponse.ok) throw new AppError('INTERNAL_ERROR', 'LTI 平台 JWKS 回應失敗', 502);
  const keyset = (await keysetResponse.json()) as { keys?: unknown };
  if (!Array.isArray(keyset.keys)) throw new AppError('INTERNAL_ERROR', 'LTI 平台 JWKS 格式錯誤', 502);
  const jwks = createLocalJWKSet(keyset as never);
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(body.id_token, jwks, {
      issuer: platform.issuer,
      audience: platform.clientId,
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new AppError('UNAUTHORIZED', 'LTI id_token 驗簽失敗', 401);
  }
  if (payload.nonce !== state.nonce) {
    throw new AppError('UNAUTHORIZED', 'LTI nonce 不符', 401);
  }
  const deploymentClaim = payload['https://purl.imsglobal.org/spec/lti/claim/deployment_id'];
  if (typeof deploymentClaim === 'string' && deploymentClaim !== platform.deploymentId) {
    throw new AppError('UNAUTHORIZED', 'LTI deployment_id 不符', 401);
  }
  const messageType = payload['https://purl.imsglobal.org/spec/lti/claim/message_type'];
  const isDeepLinking = messageType === 'LtiDeepLinkingRequest';
  const isResourceLink = messageType === 'LtiResourceLinkRequest';
  if (!isDeepLinking && !isResourceLink) {
    throw new AppError('VALIDATION_ERROR', '不支援的 LTI 訊息類型', 400);
  }
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!sub) throw new AppError('UNAUTHORIZED', 'LTI id_token 缺少 subject', 401);
  const email =
    typeof payload.email === 'string'
      ? payload.email
      : typeof payload.preferred_username === 'string'
        ? payload.preferred_username
        : null;
  const name = typeof payload.name === 'string' ? payload.name : null;
  const role = roleFromLtiRoles(payload['https://purl.imsglobal.org/spec/lti/claim/roles']);
  const user = await resolveLtiUser(deps, {
    orgId: state.org_id,
    platformId: platform.id,
    sub,
    email,
    name,
    role,
  });

  let resourceLinkRow: LtiResourceLinkRow | null = null;
  if (isResourceLink) {
    const resourceLinkClaim = (payload['https://purl.imsglobal.org/spec/lti/claim/resource_link'] ?? {}) as Record<string, unknown>;
    const contextClaim = (payload['https://purl.imsglobal.org/spec/lti/claim/context'] ?? {}) as Record<string, unknown>;
    const agsClaim = (payload['https://purl.imsglobal.org/spec/lti-ags/claim/endpoint'] ?? {}) as Record<string, unknown>;
    const nrpsClaim = (payload['https://purl.imsglobal.org/spec/lti-nrps/claim/namesroleservice'] ?? {}) as Record<string, unknown>;
    const resourceLinkId = typeof resourceLinkClaim.id === 'string' ? resourceLinkClaim.id : `rl-${randomUUID()}`;
    const contextId = typeof contextClaim.id === 'string' ? contextClaim.id : null;
    const agsUrl = typeof agsClaim.lineitems === 'string' ? agsClaim.lineitems : null;
    const nrpsUrl = typeof nrpsClaim.context_memberships_url === 'string' ? nrpsClaim.context_memberships_url : null;
    if (agsUrl) await validateLtiUrl(deps, agsUrl, 'ags_lineitems_url');
    if (nrpsUrl) await validateLtiUrl(deps, nrpsUrl, 'nrps_context_url');
    resourceLinkRow = await withTenantContext(
      deps.db,
      { orgId: state.org_id, userId: user.id },
      async (tx) => {
        const courseRows = contextId
          ? await tx
              .select({ id: courses.id })
              .from(courses)
              .where(and(eq(courses.orgId, state.org_id), eq(courses.sourcedId, contextId)))
              .limit(1)
          : [];
        const existing = await tx
          .select()
          .from(ltiResourceLinks)
          .where(
            and(
              eq(ltiResourceLinks.platformId, platform.id),
              eq(ltiResourceLinks.resourceLinkId, resourceLinkId),
              contextId === null
                ? sql`context_id IS NULL`
                : eq(ltiResourceLinks.contextId, contextId),
            ),
          )
          .limit(1);
        if (existing[0]) {
          const updated = await tx
            .update(ltiResourceLinks)
            .set({
              courseId: courseRows[0]?.id ?? existing[0].courseId,
              agsLineitemsUrl: agsUrl ?? existing[0].agsLineitemsUrl,
              nrpsContextUrl: nrpsUrl ?? existing[0].nrpsContextUrl,
            })
            .where(eq(ltiResourceLinks.id, existing[0].id))
            .returning();
          return updated[0]!;
        }
        const inserted = await tx
          .insert(ltiResourceLinks)
          .values({
            orgId: state.org_id,
            platformId: platform.id,
            resourceLinkId,
            contextId,
            courseId: courseRows[0]?.id ?? null,
            agsLineitemsUrl: agsUrl,
            nrpsContextUrl: nrpsUrl,
          })
          .returning();
        return inserted[0]!;
      },
    );
  }
  const deepLinkSettings = (payload['https://purl.imsglobal.org/spec/lti-dl/claim/deep_linking_settings'] ?? {}) as Record<string, unknown>;
  const jti = randomUUID();
  await withTenantContext(deps.db, { orgId: state.org_id, userId: user.id }, (tx) =>
    tx
      .update(ltiLoginStates)
      .set({ ticketJti: jti })
      .where(eq(ltiLoginStates.id, state.state_id)),
  );
  const ticket = await new SignJWT({
    scope: 'lti_ticket',
    orgId: state.org_id,
    role: user.role,
    platformId: platform.id,
    resourceLinkId: resourceLinkRow?.id ?? null,
    targetLinkUri: state.target_link_uri,
    deepLinking: isDeepLinking,
    storageMode: state.storage_mode,
    jti,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(deps.jwtSecret));
  return {
    ticket,
    targetLinkUri: state.target_link_uri,
    deepLinking: isDeepLinking,
    storageMode: state.storage_mode === 'post_message' ? 'post_message' : 'top_level',
    platformId: platform.id,
    resourceLinkId: resourceLinkRow?.id ?? null,
    userId: user.id,
    ...(typeof deepLinkSettings.deep_link_return_url === 'string'
      ? { deepLinkReturnUrl: deepLinkSettings.deep_link_return_url }
      : {}),
    ...(typeof deepLinkSettings.data === 'string' ? { deepLinkData: deepLinkSettings.data } : {}),
  };
}

export async function exchangeLtiTicket(
  deps: LtiDeps,
  ticket: string,
): Promise<LtiTicketExchangeResponse> {
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(ticket, new TextEncoder().encode(deps.jwtSecret), {
      algorithms: ['HS256'],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw new AppError('UNAUTHORIZED', 'LTI ticket 無效或已過期', 401);
  }
  if (payload.scope !== 'lti_ticket' || typeof payload.jti !== 'string' || typeof payload.sub !== 'string' || typeof payload.orgId !== 'string') {
    throw new AppError('UNAUTHORIZED', 'LTI ticket 格式錯誤', 401);
  }
  const consumedResult = await deps.db.execute<{
    state_id: string;
    org_id: string;
    platform_id: string;
  }>(sql`SELECT * FROM lti_ticket_consume(${payload.jti})`);
  const consumed = consumedResult.rows[0];
  if (!consumed || consumed.org_id !== payload.orgId) {
    throw new AppError('CONFLICT', 'LTI ticket 已使用或無效', 409);
  }
  const rows = await withTenantContext(
    deps.db,
    { orgId: payload.orgId, userId: payload.sub },
    (tx) =>
      tx
        .select({
          id: users.id,
          orgId: users.orgId,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
        })
        .from(users)
        .where(and(eq(users.id, payload.sub as string), eq(users.orgId, payload.orgId as string)))
        .limit(1),
  );
  const user = rows[0];
  if (!user) throw new AppError('UNAUTHORIZED', 'LTI 使用者不存在', 401);
  const token = await signToken(
    { sub: user.id, orgId: user.orgId, role: user.role as never },
    deps.jwtSecret,
  );
  return { token, user };
}

export async function buildDeepLinkingResponse(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  input: LtiDeepLinkingResponseRequest,
): Promise<{ jwt: string; returnUrl: string; kid: string }> {
  const platformRows = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiPlatforms)
      .where(and(eq(ltiPlatforms.id, input.platformId), eq(ltiPlatforms.orgId, orgId)))
      .limit(1),
  );
  const platform = platformRows[0];
  if (!platform) throw new AppError('NOT_FOUND', '找不到 LTI 平台', 404);
  const { signWithActiveToolKey } = await import('./keys.js');
  const base = (deps.publicBaseUrl ?? 'https://comclass.org').replace(/\/$/, '');
  const contentItems = input.selectedItems.map((item) => ({
    type: 'ltiResourceLink',
    title: item.title,
    url: item.url ?? `${base}/teacher/lessons${item.lessonId ? `/${item.lessonId}/edit` : ''}`,
    ...(item.lessonId ? { custom: { lessonId: item.lessonId } } : {}),
    ...(item.assignmentId ? { custom: { assignmentId: item.assignmentId } } : {}),
  }));
  const { jwt, kid } = await signWithActiveToolKey(deps.db, {
    orgId,
    userId,
    expiresIn: '10m',
    payload: {
      iss: `comclass-lti-${orgId}`,
      aud: platform.issuer,
      nonce: randomBytes(16).toString('base64url'),
      'https://purl.imsglobal.org/spec/lti/claim/message_type': 'LtiDeepLinkingResponse',
      'https://purl.imsglobal.org/spec/lti/claim/version': '1.3.0',
      'https://purl.imsglobal.org/spec/lti/claim/deployment_id': platform.deploymentId,
      'https://purl.imsglobal.org/spec/lti-dl/claim/data': input.data ?? '',
      'https://purl.imsglobal.org/spec/lti-dl/claim/content_items': contentItems,
    },
  });
  return { jwt, returnUrl: input.returnUrl, kid };
}

export async function syncLtiAgs(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  input: LtiAgsSyncInput,
): Promise<{ synced: number; duplicates: number; failed: number; logs: unknown[] }> {
  const resourceLink = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiResourceLinks)
      .where(and(eq(ltiResourceLinks.id, input.resourceLinkId), eq(ltiResourceLinks.orgId, orgId)))
      .limit(1),
  );
  const link = resourceLink[0];
  if (!link) throw new AppError('NOT_FOUND', '找不到 LTI 資源連結', 404);
  if (!link.agsLineitemsUrl) throw new AppError('VALIDATION_ERROR', '此資源連結未提供 AGS lineitems URL', 400);
  await validateLtiUrl(deps, link.agsLineitemsUrl, 'ags_lineitems_url');
  const assignmentId = input.assignmentId ?? link.assignmentId;
  if (!assignmentId) throw new AppError('VALIDATION_ERROR', '缺少 assignmentId', 400);
  const data = await withTenantContext(deps.db, { orgId, userId }, async (tx) => {
    const assignmentRows = await tx
      .select()
      .from(assignments)
      .where(and(eq(assignments.id, assignmentId), eq(assignments.orgId, orgId)))
      .limit(1);
    const assignment = assignmentRows[0];
    if (!assignment) throw new AppError('NOT_FOUND', '找不到作業', 404);
    const distributionRows = await tx
      .select()
      .from(assignmentDistributions)
      .where(
        and(
          eq(assignmentDistributions.orgId, orgId),
          eq(assignmentDistributions.assignmentId, assignmentId),
        ),
      )
      .orderBy(desc(assignmentDistributions.createdAt));
    const distribution = distributionRows.find((row) => row.gradesPublishedAt !== null);
    if (!distribution) {
      throw new AppError('FORBIDDEN', '僅允許回拋教師已統一發布（published）的成績', 403);
    }
    const conditions = [
      eq(gradeEntries.orgId, orgId),
      eq(gradeEntries.distributionId, distribution.id),
      eq(gradeEntries.gradingStatus, 'published'),
    ];
    if (input.userId) conditions.push(eq(gradeEntries.studentId, input.userId));
    const entries = await tx
      .select()
      .from(gradeEntries)
      .where(and(...conditions));
    if (entries.length === 0) {
      throw new AppError('FORBIDDEN', '尚無已統一發布的成績可回拋', 403);
    }
    return { assignment, entries };
  });
  const fetchImpl = deps.fetchImpl ?? fetch;
  let synced = 0;
  let duplicates = 0;
  let failed = 0;
  const logs: unknown[] = [];
  for (const entry of data.entries) {
    if (entry.finalScore === null) continue;
    const scoreGiven = Number(entry.finalScore);
    const scoreMaximum = Number(data.assignment.maxScore);
    const idempotencyKey = `ags:${link.id}:${assignmentId}:${entry.studentId}:${scoreGiven}:${scoreMaximum}`;
    const existing = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
      tx
        .select()
        .from(ltiGradeSyncLogs)
        .where(eq(ltiGradeSyncLogs.idempotencyKey, idempotencyKey))
        .limit(1),
    );
    if (existing[0]) {
      duplicates += 1;
      logs.push(existing[0]);
      continue;
    }
    const inserted = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
      tx
        .insert(ltiGradeSyncLogs)
        .values({
          orgId,
          resourceLinkId: link.id,
          assignmentId,
          userId: entry.studentId,
          idempotencyKey,
          scoreGiven,
          scoreMaximum,
          status: 'pending',
        })
        .returning(),
    );
    try {
      const response = await fetchImpl(`${link.agsLineitemsUrl.replace(/\/$/, '')}/scores`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          userId: entry.studentId,
          scoreGiven,
          scoreMaximum,
          activityProgress: 'Completed',
          gradingProgress: 'FullyGraded',
          timestamp: new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`AGS 回應 ${response.status}`);
      const updated = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
        tx
          .update(ltiGradeSyncLogs)
          .set({ status: 'synced', syncedAt: new Date(), errorMessage: null })
          .where(eq(ltiGradeSyncLogs.id, inserted[0]!.id))
          .returning(),
      );
      synced += 1;
      logs.push(updated[0] ?? inserted[0]);
    } catch (error) {
      const updated = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
        tx
          .update(ltiGradeSyncLogs)
          .set({
            status: 'failed',
            errorMessage: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          })
          .where(eq(ltiGradeSyncLogs.id, inserted[0]!.id))
          .returning(),
      );
      failed += 1;
      logs.push(updated[0] ?? inserted[0]);
    }
  }
  return { synced, duplicates, failed, logs };
}

export interface NrpsMember {
  user_id: string;
  status: string;
  name: string;
  email: string | null;
  roles: string[];
}

export async function fetchNrpsMembers(
  deps: LtiDeps,
  contextUrl: string,
): Promise<{ members: NrpsMember[]; pages: number }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const members: NrpsMember[] = [];
  const seen = new Set<string>();
  let nextUrl: string | null = contextUrl;
  let pages = 0;
  while (nextUrl && pages < 10 && !seen.has(nextUrl)) {
    seen.add(nextUrl);
    await validateLtiUrl(deps, nextUrl, 'nrps_context_url');
    const response = await fetchImpl(nextUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new AppError('INTERNAL_ERROR', `NRPS 回應 ${response.status}`, 502);
    const body = (await response.json()) as { members?: Array<Record<string, unknown>> };
    pages += 1;
    for (const raw of body.members ?? []) {
      const userId = typeof raw.user_id === 'string' ? raw.user_id : '';
      if (!userId) continue;
      const name = typeof raw.name === 'string' ? raw.name : typeof raw.email === 'string' ? raw.email : userId;
      members.push({
        user_id: userId,
        status: typeof raw.status === 'string' ? raw.status : 'Active',
        name,
        email: typeof raw.email === 'string' ? raw.email : null,
        roles: Array.isArray(raw.roles) ? raw.roles.map(String) : [],
      });
    }
    const link = response.headers.get('link') ?? '';
    const nextMatch = link.match(/<([^>]+)>;\s*rel="next"/);
    nextUrl = nextMatch ? nextMatch[1]! : null;
  }
  return { members, pages };
}

export async function loadNrpsResourceLink(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  resourceLinkId: string,
): Promise<LtiResourceLinkRow> {
  const rows = await withTenantContext(deps.db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiResourceLinks)
      .where(and(eq(ltiResourceLinks.id, resourceLinkId), eq(ltiResourceLinks.orgId, orgId)))
      .limit(1),
  );
  if (!rows[0]) throw new AppError('NOT_FOUND', '找不到 LTI 資源連結', 404);
  if (!rows[0].nrpsContextUrl) throw new AppError('VALIDATION_ERROR', '此資源連結未提供 NRPS URL', 400);
  return rows[0];
}

export async function previewLtiNrps(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  input: LtiNrpsRequest,
): Promise<{ members: NrpsMember[]; pages: number; total: number }> {
  const link = await loadNrpsResourceLink(deps, orgId, userId, input.resourceLinkId);
  const result = await fetchNrpsMembers(deps, link.nrpsContextUrl!);
  return { ...result, total: result.members.length };
}

export async function importLtiNrps(
  deps: LtiDeps,
  orgId: string,
  userId: string,
  input: LtiNrpsRequest,
): Promise<{ createdUsers: number; updatedUsers: number; createdEnrollments: number; total: number }> {
  const link = await loadNrpsResourceLink(deps, orgId, userId, input.resourceLinkId);
  const courseId = input.courseId ?? link.courseId;
  if (!courseId) throw new AppError('VALIDATION_ERROR', '缺少 courseId', 400);
  const fetched = await fetchNrpsMembers(deps, link.nrpsContextUrl!);
  return withTenantContext(deps.db, { orgId, userId }, async (tx) => {
    const courseRows = await tx
      .select({ id: courses.id })
      .from(courses)
      .where(and(eq(courses.id, courseId), eq(courses.orgId, orgId)))
      .limit(1);
    if (!courseRows[0]) throw new AppError('NOT_FOUND', '找不到班級', 404);
    let createdUsers = 0;
    let updatedUsers = 0;
    let createdEnrollments = 0;
    for (const member of fetched.members) {
      const role: 'teacher' | 'student' = /teacher|instructor|staff/i.test(member.roles.join(' '))
        ? 'teacher'
        : 'student';
      const existing = await tx
        .select()
        .from(users)
        .where(and(eq(users.orgId, orgId), eq(users.sourcedId, member.user_id)))
        .limit(1);
      let user = existing[0];
      if (!user) {
        const email = (member.email ?? `nrps-${createHash('sha256').update(`${orgId}:${member.user_id}`).digest('hex').slice(0, 20)}@lti.local`).toLowerCase();
        const byEmail = await tx
          .select()
          .from(users)
          .where(and(eq(users.orgId, orgId), eq(users.email, email)))
          .limit(1);
        if (byEmail[0]) {
          const updated = await tx
            .update(users)
            .set({ sourcedId: member.user_id, displayName: member.name, role })
            .where(eq(users.id, byEmail[0].id))
            .returning();
          user = updated[0]!;
          updatedUsers += 1;
        } else {
          const inserted = await tx
            .insert(users)
            .values({
              orgId,
              email,
              passwordHash: null,
              displayName: member.name,
              role,
              sourcedId: member.user_id,
            })
            .returning();
          user = inserted[0]!;
          createdUsers += 1;
        }
      } else if (user.displayName !== member.name || user.role !== role) {
        const updated = await tx
          .update(users)
          .set({ displayName: member.name, role })
          .where(eq(users.id, user.id))
          .returning();
        user = updated[0]!;
        updatedUsers += 1;
      }
      const enrollment = await tx
        .select({ id: courseEnrollments.id })
        .from(courseEnrollments)
        .where(
          and(
            eq(courseEnrollments.orgId, orgId),
            eq(courseEnrollments.courseId, courseId),
            eq(courseEnrollments.userId, user.id),
          ),
        )
        .limit(1);
      if (!enrollment[0]) {
        await tx.insert(courseEnrollments).values({
          orgId,
          courseId,
          userId: user.id,
          courseRole: role,
        });
        createdEnrollments += 1;
      }
    }
    return { createdUsers, updatedUsers, createdEnrollments, total: fetched.members.length };
  });
}
