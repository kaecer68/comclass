import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { organizations, users, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  AuthMeResponseSchema,
  AuthResponseSchema,
  LoginSchema,
  RegisterSchema,
  createApiError,
} from '@comclass/contracts';
import type { AuthMeResponse, AuthResponse, LoginInput, RegisterInput } from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { signToken, type AuthClaims } from './jwt.js';
import { requireAuth } from './guard.js';
import {
  OIDC_STATE_COOKIE,
  generatePkce,
  readCookie,
  resolveOidcUser,
  safeReturnTo,
  serializeStateCookie,
  type OidcService,
} from './oidc.js';

const scryptAsync = promisify(scrypt);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = (await scryptAsync(password, salt, 64)) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    allowRegistration?: boolean;
    oidc?: OidcService;
  },
) {
  app.post(
    '/api/v1/auth/register',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { body: RegisterSchema },
    },
    async (request, reply) => {
      if (deps.allowRegistration === false) {
        throw new AppError('FORBIDDEN', '目前未開放公開註冊', 403);
      }

      const body = request.body as RegisterInput;
      const email = body.email.trim().toLowerCase();
      const orgId = randomUUID();
      const userId = randomUUID();
      const passwordHash = await hashPassword(body.password);

      try {
        await deps.db.insert(organizations).values({
          id: orgId,
          slug: body.orgSlug,
          name: body.orgName,
          plan: 'free_edu',
          settingsJson: {},
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError('CONFLICT', '機構代號已存在', 409);
        }
        throw error;
      }

      try {
        await withTenantContext(deps.db, { orgId, userId }, async (tx) => {
          await tx.insert(users).values({
            id: userId,
            orgId,
            email,
            passwordHash,
            displayName: body.displayName,
            // 新機構創始人即為機構管理員，否則無人可核准親子綁定或管理角色；
            // org_admin 同時可進 /school 與 /teacher（TEACHER_ROLES 已含）
            role: 'org_admin',
          });
        });
      } catch (error) {
        await deps.db.delete(organizations).where(sql`${organizations.id} = ${orgId}`);
        if (isUniqueViolation(error)) {
          throw new AppError('CONFLICT', '電子郵件已存在', 409);
        }
        throw error;
      }

      const token = await signToken(
        { sub: userId, orgId, role: 'org_admin' },
        deps.jwtSecret,
      );
      const response: AuthResponse = {
        token,
        user: {
          id: userId,
          orgId,
          email,
          displayName: body.displayName,
          role: 'org_admin',
        },
      };
      return reply.status(201).send(AuthResponseSchema.parse(response));
    },
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { body: LoginSchema },
    },
    async (request, reply) => {
    const body = request.body as LoginInput;
    const email = body.email.trim().toLowerCase();
    const lookup = await deps.db.execute<{
      id: string;
      org_id: string;
      password_hash: string | null;
      display_name: string;
      role: 'teacher' | 'student' | 'parent' | 'org_admin' | 'super_admin';
    }>(sql`SELECT id, org_id, password_hash, display_name, role FROM auth_lookup_user(${email})`);
    const row = lookup.rows[0];
    if (!row?.password_hash || !(await verifyPassword(body.password, row.password_hash))) {
      throw new AppError('UNAUTHORIZED', '電子郵件或密碼錯誤', 401);
    }

    const token = await signToken(
      { sub: row.id, orgId: row.org_id, role: row.role },
      deps.jwtSecret,
    );
    const response: AuthResponse = {
      token,
      user: {
        id: row.id,
        orgId: row.org_id,
        email,
        displayName: row.display_name,
        role: row.role,
      },
    };
    return reply.send(AuthResponseSchema.parse(response));
  });

  app.get('/api/v1/auth/me', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const userRows = await tx
          .select({
            id: users.id,
            orgId: users.orgId,
            email: users.email,
            displayName: users.displayName,
            role: users.role,
          })
          .from(users)
          .where(eq(users.id, auth.sub));
        const orgRows = await tx
          .select({
            id: organizations.id,
            slug: organizations.slug,
            name: organizations.name,
            plan: organizations.plan,
            createdAt: organizations.createdAt,
          })
          .from(organizations)
          .where(eq(organizations.id, auth.orgId));
        const user = userRows[0];
        const org = orgRows[0];
        if (!user || !org) return null;
        return {
          user,
          org: { ...org, createdAt: org.createdAt.toISOString() },
        };
      },
    );
    if (!result) throw new AppError('NOT_FOUND', '找不到使用者或機構', 404);
    const response: AuthMeResponse = AuthMeResponseSchema.parse(result);
    return reply.send(response);
  });

  app.get('/api/v1/auth/oidc/providers', async () => ({
    providers: deps.oidc?.listProviders() ?? [],
  }));

  app.get(
    '/api/v1/auth/oidc/:provider/start',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
    const params = request.params as { provider: string };
    const query = request.query as { returnTo?: string };
    const service = deps.oidc;
    const provider = service?.provider(params.provider);
    if (!service || !provider) {
      throw new AppError('NOT_FOUND', 'OIDC provider 未啟用', 404);
    }

    const returnTo = safeReturnTo(query.returnTo);
    const pkce = generatePkce();
    const stateToken = await service.createStateToken({
      provider: provider.id,
      state: pkce.state,
      nonce: pkce.nonce,
      codeVerifier: pkce.verifier,
      redirectUri: provider.redirectUri,
      returnTo,
    });
    const authorizationUrl = await service.authorizationUrl(
      provider,
      pkce.state,
      pkce.nonce,
      pkce.challenge,
    );
    const secure = isSecureRequest(request);
    return reply
      .header('cache-control', 'no-store')
      .header('set-cookie', serializeStateCookie(stateToken, { secure }))
      .redirect(authorizationUrl);
    },
  );

  app.get(
    '/api/v1/auth/oidc/:provider/callback',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
    const params = request.params as { provider: string };
    const query = request.query as { code?: string; state?: string; error?: string };
    const service = deps.oidc;
    const provider = service?.provider(params.provider);
    if (!service || !provider) {
      throw new AppError('NOT_FOUND', 'OIDC provider 未啟用', 404);
    }
    if (query.error) {
      throw new AppError('UNAUTHORIZED', 'OIDC 登入被取消或拒絕', 401);
    }
    if (typeof query.code !== 'string' || typeof query.state !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'OIDC callback 缺少 code 或 state', 400);
    }

    const cookie = readCookie(request.headers.cookie, OIDC_STATE_COOKIE);
    if (!cookie) {
      throw new AppError('VALIDATION_ERROR', '缺少 OIDC state cookie', 400);
    }
    const state = await service.readStateToken(cookie);
    if (state.provider !== provider.id || state.state !== query.state) {
      throw new AppError('VALIDATION_ERROR', 'OIDC state 不符', 400);
    }

    const tokenResponse = await service.exchangeCode(provider, query.code, state.codeVerifier);
    if (typeof tokenResponse.id_token !== 'string') {
      throw new AppError('UNAUTHORIZED', 'OIDC provider 未回傳 id_token', 401);
    }
    const identity = await service.verifyIdToken(provider, tokenResponse.id_token, state.nonce);
    const user = await resolveOidcUser(deps.db, service.config, provider, identity);
    const token = await signToken(
      { sub: user.id, orgId: user.orgId, role: user.role as AuthClaims['role'] },
      deps.jwtSecret,
    );
    const webUrl = new URL('/login', service.config.redirectBaseUrl);
    webUrl.hash = `oidc_token=${encodeURIComponent(token)}&returnTo=${encodeURIComponent(
      safeReturnTo(state.returnTo),
    )}`;
    return reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .header(
        'set-cookie',
        serializeStateCookie('', { secure: isSecureRequest(request), clear: true }),
      )
      .redirect(webUrl.toString());
    },
  );
}

function isSecureRequest(request: { protocol?: string; headers: Record<string, unknown> }): boolean {
  const forwarded = request.headers['x-forwarded-proto'];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return request.protocol === 'https' || value === 'https';
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

export function unauthorizedError(requestId: string) {
  return createApiError('UNAUTHORIZED', '請先登入', requestId);
}
