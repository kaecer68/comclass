import { createHash, randomBytes } from 'node:crypto';
import { createLocalJWKSet, jwtVerify, SignJWT } from 'jose';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '@comclass/db';
import { organizations, users, withTenantContext } from '@comclass/db';
import type { Env } from '@comclass/contracts';
import { AppError } from '../../errors.js';

const DISCOVERY_TTL_MS = 5 * 60 * 1000;
const JWKS_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5_000;
const STATE_TTL = '10m';
export const OIDC_STATE_COOKIE = 'comclass_oidc_state';

export type OidcProviderId = 'google' | 'microsoft' | 'generic' | 'dex' | 'educloud';

export interface OidcClaimMapping {
  subject: string;
  email: string;
  name: string;
  emailVerified: string;
  schoolId?: string;
  titles?: string;
  classInfo?: string;
}

export interface OidcProvider {
  id: OidcProviderId;
  label: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  redirectUri: string;
  claimMapping?: OidcClaimMapping;
}

export const OIDC_CLAIM_MAPPING_TEMPLATES: Record<string, OidcClaimMapping> = {
  educloud: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified', schoolId: 'eduinfo.schoolid', titles: 'eduinfo.titles', classInfo: 'classinfo' },
  county_openid: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified', schoolId: 'schoolid', titles: 'roles', classInfo: 'classinfo' },
  google: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified' },
  microsoft: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified' },
  generic: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified' },
  dex: { subject: 'sub', email: 'email', name: 'name', emailVerified: 'email_verified' },
};

export interface OidcRuntime {
  providers: Map<OidcProviderId, OidcProvider>;
  redirectBaseUrl: string;
  defaultOrgSlug: string;
  allowedEmailDomains: string[];
  defaultRole: 'teacher' | 'student';
  jwtSecret: string;
  fetchImpl: typeof fetch;
  claimMappingOverride?: Partial<OidcClaimMapping> | null;
}

interface DiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface StatePayload {
  provider: OidcProviderId;
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  returnTo: string;
}

export interface OidcIdentity {
  subject: string;
  email: string;
  emailVerified: true;
  name: string | null;
  schoolId: string | null;
  titles: string[];
  classInfo: unknown;
  mappedRole: 'teacher' | 'student' | null;
  providerId: OidcProviderId;
  claimMapping: OidcClaimMapping;
}

export interface TokenResponse {
  id_token?: string;
}

function splitList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, '');
}

function parseProviderList(env: Env): OidcProvider[] {
  const redirectBaseUrl = normalizeBaseUrl(
    env.OIDC_REDIRECT_BASE_URL ?? env.PUBLIC_BASE_URL ?? 'http://127.0.0.1:3000',
  );
  const providers: OidcProvider[] = [];
  const add = (
    id: OidcProviderId,
    label: string,
    issuer: string | undefined,
    clientId: string | undefined,
    clientSecret: string | undefined,
    scopes: string,
  ) => {
    if (!issuer || !clientId || !clientSecret) return;
    const template = OIDC_CLAIM_MAPPING_TEMPLATES[id] ?? OIDC_CLAIM_MAPPING_TEMPLATES.generic!;
    providers.push({
      id,
      label,
      issuer: normalizeBaseUrl(issuer),
      clientId,
      clientSecret,
      scopes,
      redirectUri: `${redirectBaseUrl}/api/v1/auth/oidc/${id}/callback`,
      claimMapping: { ...template },
    });
  };

  add(
    'google',
    'Google',
    'https://accounts.google.com',
    env.OIDC_GOOGLE_CLIENT_ID,
    env.OIDC_GOOGLE_CLIENT_SECRET,
    'openid email profile',
  );
  add(
    'microsoft',
    'Microsoft',
    env.OIDC_MICROSOFT_ISSUER ?? 'https://login.microsoftonline.com/common/v2.0',
    env.OIDC_MICROSOFT_CLIENT_ID,
    env.OIDC_MICROSOFT_CLIENT_SECRET,
    'openid email profile',
  );
  add(
    'generic',
    '通用 OIDC',
    env.OIDC_GENERIC_ISSUER,
    env.OIDC_GENERIC_CLIENT_ID,
    env.OIDC_GENERIC_CLIENT_SECRET,
    env.OIDC_GENERIC_SCOPES ?? 'openid email profile',
  );
  add(
    'dex',
    'Dex（本機測試）',
    env.OIDC_DEX_ISSUER ?? 'http://127.0.0.1:5556/dex',
    env.OIDC_DEX_CLIENT_ID ?? 'comclass',
    env.OIDC_DEX_CLIENT_SECRET,
    'openid email profile',
  );
  add(
    'educloud',
    '教育部教育雲',
    env.OIDC_EDUCLOUD_ISSUER ?? 'https://oidc.tanet.edu.tw',
    env.OIDC_EDUCLOUD_CLIENT_ID,
    env.OIDC_EDUCLOUD_CLIENT_SECRET,
    env.OIDC_EDUCLOUD_SCOPES ?? 'openid profile email eduinfo classinfo rolecheck',
  );

  return providers;
}

function parseClaimMappingOverride(raw: string | undefined): Partial<OidcClaimMapping> | null {
  if (!raw || !raw.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('OIDC_CLAIMS_MAPPING_JSON 必須是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OIDC_CLAIMS_MAPPING_JSON 必須是物件');
  }
  const result: Partial<OidcClaimMapping> = {};
  for (const key of ['subject', 'email', 'name', 'emailVerified', 'schoolId', 'titles', 'classInfo'] as const) {
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value === 'string' && value.trim()) result[key] = value.trim();
  }
  return Object.keys(result).length > 0 ? result : null;
}

export function createOidcRuntime(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): OidcRuntime {
  const providers = parseProviderList(env);
  const allowedEmailDomains = splitList(env.OIDC_ALLOWED_EMAIL_DOMAINS);
  const defaultOrgSlug = env.OIDC_DEFAULT_ORG_SLUG?.trim() ?? '';

  if (providers.length > 0 && allowedEmailDomains.length === 0) {
    throw new Error('OIDC_ALLOWED_EMAIL_DOMAINS 在啟用 OIDC provider 時不可為空');
  }
  if (providers.length > 0 && defaultOrgSlug.length === 0) {
    throw new Error('OIDC_DEFAULT_ORG_SLUG 在啟用 OIDC provider 時不可為空');
  }

  const claimMappingOverride = parseClaimMappingOverride(env.OIDC_CLAIMS_MAPPING_JSON);
  if (claimMappingOverride) {
    for (const provider of providers) {
      const base =
        provider.claimMapping ??
        OIDC_CLAIM_MAPPING_TEMPLATES[provider.id] ??
        OIDC_CLAIM_MAPPING_TEMPLATES.generic!;
      provider.claimMapping = { ...base, ...claimMappingOverride };
    }
  }
  return {
    providers: new Map(providers.map((provider) => [provider.id, provider])),
    redirectBaseUrl: normalizeBaseUrl(
      env.OIDC_REDIRECT_BASE_URL ?? env.PUBLIC_BASE_URL ?? 'http://127.0.0.1:3000',
    ),
    defaultOrgSlug,
    allowedEmailDomains,
    defaultRole: env.OIDC_DEFAULT_ROLE ?? 'student',
    jwtSecret: env.JWT_SECRET,
    fetchImpl,
    claimMappingOverride,
  };
}

function assertSafeIssuer(value: string): URL {
  const url = new URL(value);
  if (url.protocol === 'https:') return url;
  if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) {
    return url;
  }
  throw new AppError('INTERNAL_ERROR', 'OIDC issuer 必須使用 HTTPS（本機測試除外）', 500);
}

function assertSafeEndpoint(value: string): string {
  const url = assertSafeIssuer(value);
  if (url.hash) throw new AppError('INTERNAL_ERROR', 'OIDC endpoint 不可包含 fragment', 500);
  return url.toString();
}


function readClaimPath(source: unknown, path: string | undefined): unknown {
  if (!path) return undefined;
  let current: unknown = source;
  for (const segment of path.split('.')) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function normalizeTitles(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
    return [];
  }
  return raw
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        const value = record.title ?? record.name ?? record.role ?? record.label;
        return typeof value === 'string' ? value.trim() : '';
      }
      return '';
    })
    .filter(Boolean);
}

export function mapEduCloudTitlesToRole(titles: string[]): 'teacher' | 'student' | null {
  const joined = titles.join(' ');
  if (/教師|老師|主任|組長|校長|行政|職員|teacher|administrator|principal|staff/i.test(joined)) {
    return 'teacher';
  }
  if (/學生|student|learner/i.test(joined)) return 'student';
  return null;
}

function extractMappedIdentity(
  payload: Record<string, unknown>,
  provider: OidcProvider,
): {
  subject: string;
  rawEmail: string;
  name: string | null;
  emailVerifiedClaim: unknown;
  schoolId: string | null;
  titles: string[];
  classInfo: unknown;
  mappedRole: 'teacher' | 'student' | null;
} {
  const mapping =
    provider.claimMapping ??
    OIDC_CLAIM_MAPPING_TEMPLATES[provider.id] ??
    OIDC_CLAIM_MAPPING_TEMPLATES.generic!;
  const subjectValue = readClaimPath(payload, mapping.subject) ?? payload.sub;
  if (typeof subjectValue !== 'string' || subjectValue.length === 0) {
    throw new AppError('UNAUTHORIZED', 'OIDC token 缺少 subject', 401);
  }
  const emailValue =
    readClaimPath(payload, mapping.email) ??
    payload.email ??
    payload.preferred_username;
  const rawEmail = typeof emailValue === 'string' ? emailValue.trim() : '';
  if (rawEmail.length === 0) {
    throw new AppError('UNAUTHORIZED', 'OIDC token 缺少 email', 401);
  }
  const nameValue = readClaimPath(payload, mapping.name) ?? payload.name;
  const name =
    typeof nameValue === 'string' && nameValue.trim() ? nameValue.trim() : null;
  const eduinfo =
    payload.eduinfo && typeof payload.eduinfo === 'object' && !Array.isArray(payload.eduinfo)
      ? (payload.eduinfo as Record<string, unknown>)
      : null;
  const schoolIdValue = readClaimPath(payload, mapping.schoolId) ?? eduinfo?.schoolid;
  const schoolId =
    typeof schoolIdValue === 'string' || typeof schoolIdValue === 'number'
      ? String(schoolIdValue).trim()
      : null;
  if (schoolId && !/^\d{6}$/.test(schoolId)) {
    throw new AppError('UNAUTHORIZED', '教育雲校代碼必須是 6 碼數字', 401);
  }
  const titles = normalizeTitles(readClaimPath(payload, mapping.titles) ?? eduinfo?.titles);
  const classInfo =
    readClaimPath(payload, mapping.classInfo) ??
    payload.classinfo ??
    eduinfo?.classinfo ??
    null;
  const mappedRole =
    mapEduCloudTitlesToRole(titles) ??
    (provider.id === 'educloud' || mapping.titles ? null : null);
  return {
    subject: subjectValue,
    rawEmail,
    name,
    emailVerifiedClaim: readClaimPath(payload, mapping.emailVerified) ?? payload.email_verified,
    schoolId,
    titles,
    classInfo,
    mappedRole,
  };
}

export class OidcService {
  private readonly discoveryCache = new Map<
    string,
    { expiresAt: number; value: DiscoveryDocument }
  >();

  private readonly jwksCache = new Map<
    string,
    { expiresAt: number; value: ReturnType<typeof createLocalJWKSet> }
  >();

  constructor(private readonly runtime: OidcRuntime) {}

  get config(): OidcRuntime {
    return this.runtime;
  }

  provider(id: string): OidcProvider | undefined {
    return this.runtime.providers.get(id as OidcProviderId);
  }

  listProviders(): Array<{ id: OidcProviderId; label: string }> {
    return [...this.runtime.providers.values()].map(({ id, label }) => ({ id, label }));
  }

  templateStatuses() {
    const byId = this.runtime.providers;
    return Object.entries(OIDC_CLAIM_MAPPING_TEMPLATES).map(([id, mapping]) => {
      const provider = byId.get(id as OidcProviderId);
      return {
        id,
        label:
          provider?.label ??
          ({ educloud: '教育部教育雲', county_openid: '縣市 OpenID', google: 'Google', microsoft: 'Microsoft', generic: '通用 OIDC', dex: 'Dex' } as Record<string, string>)[id] ??
          id,
        issuer:
          provider?.issuer ??
          (id === 'educloud' ? 'https://oidc.tanet.edu.tw' : id === 'google' ? 'https://accounts.google.com' : ''),
        scopes: provider?.scopes ?? (id === 'educloud' ? 'openid profile email eduinfo classinfo rolecheck' : 'openid email profile'),
        enabled: Boolean(provider),
        claimMapping: mapping as unknown as Record<string, string>,
      };
    });
  }

  async discovery(provider: OidcProvider): Promise<DiscoveryDocument> {
    const cached = this.discoveryCache.get(provider.issuer);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const issuerUrl = assertSafeIssuer(provider.issuer);
    const discoveryUrl = new URL(
      `${issuerUrl.toString().replace(/\/$/, '')}/.well-known/openid-configuration`,
    );
    const response = await this.fetchJson(discoveryUrl);
    const document = response as Partial<DiscoveryDocument>;
    if (
      typeof document.issuer !== 'string' ||
      typeof document.authorization_endpoint !== 'string' ||
      typeof document.token_endpoint !== 'string' ||
      typeof document.jwks_uri !== 'string'
    ) {
      throw new AppError('INTERNAL_ERROR', 'OIDC discovery 文件格式錯誤', 502);
    }
    const commonMicrosoft =
      provider.id === 'microsoft' && provider.issuer.includes('/common');
    if (
      commonMicrosoft
        ? !/^https:\/\/login\.microsoftonline\.com\/[^/]+\/v2\.0$/.test(document.issuer)
        : normalizeBaseUrl(document.issuer) !== normalizeBaseUrl(provider.issuer)
    ) {
      throw new AppError('INTERNAL_ERROR', 'OIDC discovery issuer 不符', 502);
    }
    const value: DiscoveryDocument = {
      issuer: normalizeBaseUrl(document.issuer),
      authorization_endpoint: assertSafeEndpoint(document.authorization_endpoint),
      token_endpoint: assertSafeEndpoint(document.token_endpoint),
      jwks_uri: assertSafeEndpoint(document.jwks_uri),
    };
    this.discoveryCache.set(provider.issuer, {
      expiresAt: Date.now() + DISCOVERY_TTL_MS,
      value,
    });
    return value;
  }

  async authorizationUrl(
    provider: OidcProvider,
    state: string,
    nonce: string,
    codeChallenge: string,
  ): Promise<string> {
    const discovery = await this.discovery(provider);
    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set('client_id', provider.clientId);
    url.searchParams.set('redirect_uri', provider.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', provider.scopes);
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async exchangeCode(
    provider: OidcProvider,
    code: string,
    codeVerifier: string,
  ): Promise<TokenResponse> {
    const discovery = await this.discovery(provider);
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: provider.redirectUri,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      code_verifier: codeVerifier,
    });
    const response = await this.runtime.fetchImpl(discovery.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new AppError('UNAUTHORIZED', 'OIDC token exchange 失敗', 401);
    }
    return (await response.json()) as TokenResponse;
  }

  async verifyIdToken(
    provider: OidcProvider,
    idToken: string,
    nonce: string,
  ): Promise<OidcIdentity> {
    const discovery = await this.discovery(provider);
    const jwks = await this.jwks(discovery.jwks_uri);
    const verifyOptions: Parameters<typeof jwtVerify>[2] = {
      audience: provider.clientId,
      clockTolerance: 5,
    };
    if (provider.id !== 'microsoft' || !provider.issuer.includes('/common')) {
      verifyOptions.issuer = provider.issuer;
    }
    const { payload } = await jwtVerify(idToken, jwks, verifyOptions);

    if (provider.id === 'microsoft' && provider.issuer.includes('/common')) {
      const issuer = typeof payload.iss === 'string' ? payload.iss : '';
      if (
        !/^(https:\/\/login\.microsoftonline\.com\/[^/]+\/v2\.0|https:\/\/sts\.windows\.net\/[^/]+\/)$/.test(
          issuer,
        )
      ) {
        throw new AppError('UNAUTHORIZED', 'OIDC issuer 不符', 401);
      }
    }

    if (payload.nonce !== nonce) {
      throw new AppError('UNAUTHORIZED', 'OIDC nonce 不符', 401);
    }
    const mapped = extractMappedIdentity(payload as Record<string, unknown>, provider);
    const issuer = typeof payload.iss === 'string' ? payload.iss : '';
    const tenantId = typeof payload.tid === 'string' ? payload.tid : '';
    const microsoftIssuerValid =
      provider.id === 'microsoft' &&
      /^(https:\/\/login\.microsoftonline\.com\/[^/]+\/v2\.0|https:\/\/sts\.windows\.net\/[^/]+\/)$/.test(
        issuer,
      );
    const emailVerified =
      mapped.emailVerifiedClaim === true ||
      mapped.emailVerifiedClaim === 'true' ||
      (microsoftIssuerValid && tenantId.length > 0) ||
      (provider.id === 'educloud' && mapped.emailVerifiedClaim !== false && Boolean(mapped.schoolId));
    if (!emailVerified) {
      throw new AppError('FORBIDDEN', 'OIDC email 尚未驗證', 403);
    }
    const email = mapped.rawEmail.toLowerCase();
    const domain = email.split('@')[1] ?? '';
    if (!this.runtime.allowedEmailDomains.includes(domain)) {
      throw new AppError('FORBIDDEN', '此 email 網域不在允許清單', 403);
    }
    return {
      subject: mapped.subject,
      email,
      emailVerified: true,
      name: mapped.name,
      schoolId: mapped.schoolId,
      titles: mapped.titles,
      classInfo: mapped.classInfo,
      mappedRole: mapped.mappedRole,
      providerId: provider.id,
      claimMapping:
        provider.claimMapping ??
        OIDC_CLAIM_MAPPING_TEMPLATES[provider.id] ??
        OIDC_CLAIM_MAPPING_TEMPLATES.generic!,
    };
  }

  async createStateToken(payload: StatePayload): Promise<string> {
    return new SignJWT({ ...payload })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime(STATE_TTL)
      .sign(new TextEncoder().encode(this.runtime.jwtSecret));
  }

  async readStateToken(token: string): Promise<StatePayload> {
    try {
      const { payload } = await jwtVerify(
        token,
        new TextEncoder().encode(this.runtime.jwtSecret),
        { algorithms: ['HS256'] },
      );
      if (
        typeof payload.provider !== 'string' ||
        typeof payload.state !== 'string' ||
        typeof payload.nonce !== 'string' ||
        typeof payload.codeVerifier !== 'string' ||
        typeof payload.redirectUri !== 'string' ||
        typeof payload.returnTo !== 'string'
      ) {
        throw new Error('invalid state payload');
      }
      return payload as unknown as StatePayload;
    } catch {
      throw new AppError('VALIDATION_ERROR', 'OIDC state 已失效或遭竄改', 400);
    }
  }

  private async jwks(uri: string): Promise<ReturnType<typeof createLocalJWKSet>> {
    const cached = this.jwksCache.get(uri);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const document = (await this.fetchJson(new URL(uri))) as { keys?: unknown };
    if (!Array.isArray(document.keys)) {
      throw new AppError('INTERNAL_ERROR', 'OIDC JWKS 文件格式錯誤', 502);
    }
    const value = createLocalJWKSet(document as never);
    this.jwksCache.set(uri, { expiresAt: Date.now() + JWKS_TTL_MS, value });
    return value;
  }

  private async fetchJson(url: URL): Promise<unknown> {
    const response = await this.runtime.fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new AppError('INTERNAL_ERROR', 'OIDC provider 連線失敗', 502);
    }
    return response.json();
  }
}

export function createOidcService(runtime: OidcRuntime): OidcService {
  return new OidcService(runtime);
}

export function generatePkce(): { state: string; nonce: string; verifier: string; challenge: string } {
  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { state, nonce, verifier, challenge };
}

export function safeReturnTo(value: string | undefined): string {
  if (!value) return '/lessons/new';
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    [...value].some((char) => char.charCodeAt(0) < 32) ||
    /^[a-z][a-z0-9+.-]*:/i.test(value)
  ) {
    throw new AppError('VALIDATION_ERROR', 'returnTo 必須是站內相對路徑', 400);
  }
  return value;
}

export function serializeStateCookie(
  token: string,
  options: { secure: boolean; clear?: boolean },
): string {
  const parts = [
    `${OIDC_STATE_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${options.clear ? 0 : 600}`,
  ];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [rawKey, ...rawValue] = part.trim().split('=');
    if (rawKey === name) return decodeURIComponent(rawValue.join('='));
  }
  return null;
}

export async function resolveOidcUser(
  db: Database,
  runtime: OidcRuntime,
  provider: OidcProvider,
  identity: OidcIdentity,
): Promise<{ id: string; orgId: string; role: string; email: string; displayName: string }> {
  const lookup = await db.execute<{
    id: string;
    org_id: string;
    email: string;
    display_name: string;
    role: string;
  }>(
    sql`SELECT id, org_id, email, display_name, role FROM auth_lookup_oidc_user(${provider.id}, ${identity.subject})`,
  );
  const found = lookup.rows[0];
  if (found) {
    return {
      id: found.id,
      orgId: found.org_id,
      role: found.role,
      email: found.email,
      displayName: found.display_name,
    };
  }

  const orgRows = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, runtime.defaultOrgSlug))
    .limit(1);
  const org = orgRows[0];
  if (!org) {
    throw new AppError('FORBIDDEN', 'OIDC 預設機構不存在', 403);
  }

  return withTenantContext(db, { orgId: org.id, userId: null }, async (tx) => {
    const existingRows = await tx
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${identity.email}`)
      .limit(1);
    const existing = existingRows[0];
    if (existing) {
      if (existing.oidcProvider || existing.oidcSub) {
        if (
          existing.oidcProvider !== provider.id ||
          existing.oidcSub !== identity.subject
        ) {
          throw new AppError('CONFLICT', '此 email 已綁定其他 OIDC 身分', 409);
        }
      } else {
        const updated = await tx
          .update(users)
          .set({ oidcProvider: provider.id, oidcSub: identity.subject })
          .where(
            sql`${users.id} = ${existing.id} AND ${users.oidcProvider} IS NULL AND ${users.oidcSub} IS NULL`,
          )
          .returning({
            id: users.id,
            orgId: users.orgId,
            email: users.email,
            displayName: users.displayName,
            role: users.role,
          });
        if (updated.length === 0) {
          throw new AppError('CONFLICT', 'OIDC 綁定衝突', 409);
        }
        return updated[0]!;
      }
      return {
        id: existing.id,
        orgId: existing.orgId,
        email: existing.email,
        displayName: existing.displayName,
        role: existing.role,
      };
    }

    try {
      const inserted = await tx
        .insert(users)
        .values({
          orgId: org.id,
          email: identity.email,
          displayName: identity.name ?? identity.email.split('@')[0]!,
          role: identity.mappedRole ?? runtime.defaultRole,
          oidcProvider: provider.id,
          oidcSub: identity.subject,
        })
        .returning({
          id: users.id,
          orgId: users.orgId,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
        });
      return inserted[0]!;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
        throw new AppError('CONFLICT', '此 email 已存在其他帳號', 409);
      }
      throw error;
    }
  });
}
