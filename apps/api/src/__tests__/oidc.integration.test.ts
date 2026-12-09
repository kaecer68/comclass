import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { eq, sql } from 'drizzle-orm';
import { createDb, organizations, users, withTenantContext } from '@comclass/db';
import { buildApiApp } from '../app.js';
import { createOidcService, readCookie, type OidcProvider, type OidcRuntime } from '../modules/auth/oidc.js';
import { verifyToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const ISSUER = 'https://issuer.example';
const CLIENT_ID = 'comclass-test';
const REDIRECT_BASE = 'http://127.0.0.1:3000';

describe('OIDC authorization code flow', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const runId = Date.now();
  const slug = `oidc-${runId}`;
  const email = `student-${runId}@edu.tw`;
  let orgId = '';
  let publicJwk: Record<string, unknown> = {};
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let currentIdToken = '';
  let oidc: ReturnType<typeof createOidcService>;
  let app: ReturnType<typeof buildApiApp>;

  beforeAll(async () => {
    const keyPair = await generateKeyPair('RS256');
    privateKey = keyPair.privateKey;
    publicJwk = { ...(await exportJWK(keyPair.publicKey)), kid: 'test-key', alg: 'RS256' };
    const discovery = {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      jwks_uri: `${ISSUER}/jwks`,
    };
    const fetchImpl = (async (input: string | URL) => {
      const url = input.toString();
      if (url.endsWith('/.well-known/openid-configuration')) {
        return new Response(JSON.stringify(discovery), { status: 200 });
      }
      if (url === `${ISSUER}/token`) {
        return new Response(JSON.stringify({ id_token: currentIdToken }), { status: 200 });
      }
      if (url === `${ISSUER}/jwks`) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;
    const provider = (id: 'generic' | 'dex'): OidcProvider => ({
      id,
      label: id,
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: 'client-secret',
      scopes: 'openid email profile',
      redirectUri: `${REDIRECT_BASE}/api/v1/auth/oidc/${id}/callback`,
    });
    const runtime: OidcRuntime = {
      providers: new Map([
        ['generic', provider('generic')],
        ['dex', provider('dex')],
      ]),
      redirectBaseUrl: REDIRECT_BASE,
      defaultOrgSlug: slug,
      allowedEmailDomains: ['edu.tw'],
      defaultRole: 'student',
      jwtSecret: SECRET,
      fetchImpl,
    };
    oidc = createOidcService(runtime);
    const orgRows = await db
      .insert(organizations)
      .values({ slug, name: 'OIDC 測試學校', plan: 'free_edu', settingsJson: {} })
      .returning({ id: organizations.id });
    orgId = orgRows[0]!.id;
    app = buildApiApp({ db, jwtSecret: SECRET, allowRegistration: false, oidc });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function idToken(input: {
    sub: string;
    email: string;
    nonce: string;
    emailVerified?: boolean;
  }): Promise<string> {
    return new SignJWT({
      email: input.email,
      email_verified: input.emailVerified ?? true,
      nonce: input.nonce,
      name: 'OIDC 測試使用者',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setSubject(input.sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  }

  async function start(provider = 'generic', returnTo = '/lessons/new') {
    const response = await app.inject({
      url: `/api/v1/auth/oidc/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`,
    });
    expect(response.statusCode).toBe(302);
    const location = response.headers.location as string;
    const cookie = response.headers['set-cookie'] as string;
    const stateCookie = readCookie(cookie, 'comclass_oidc_state');
    expect(stateCookie).toBeTruthy();
    const state = await oidc.readStateToken(stateCookie!);
    expect(location).toContain('code_challenge=');
    expect(location).toContain('code_challenge_method=S256');
    expect(location).toContain('nonce=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    return { state, cookie: stateCookie! };
  }

  async function callback(
    provider: string,
    state: { state: string; nonce: string },
    cookie: string,
    email: string,
    sub: string,
  ) {
    currentIdToken = await idToken({ sub, email, nonce: state.nonce });
    return app.inject({
      url: `/api/v1/auth/oidc/${provider}/callback?code=test-code&state=${encodeURIComponent(state.state)}`,
      headers: { cookie: `comclass_oidc_state=${encodeURIComponent(cookie)}` },
    });
  }

  it('lists only configured providers and rejects an unknown provider', async () => {
    const providers = await app.inject({ url: '/api/v1/auth/oidc/providers' });
    expect(providers.statusCode).toBe(200);
    expect(providers.json().providers.map((item: { id: string }) => item.id)).toEqual([
      'generic',
      'dex',
    ]);
    const missing = await app.inject({ url: '/api/v1/auth/oidc/unknown/start' });
    expect(missing.statusCode).toBe(404);

    const openRedirect = await app.inject({
      url: '/api/v1/auth/oidc/generic/start?returnTo=%2F%2Fevil.example',
    });
    expect(openRedirect.statusCode).toBe(400);
  });

  it('starts with PKCE/state/nonce and creates a user on callback', async () => {
    const started = await start();
    const response = await callback('generic', started.state, started.cookie, email.toUpperCase(), `sub-${runId}`);
    expect(response.statusCode).toBe(302);
    const location = response.headers.location as string;
    expect(location).toMatch(/^http:\/\/127\.0\.0\.1:3000\/login#oidc_token=/);
    const token = new URLSearchParams(location.split('#')[1] ?? '').get('oidc_token');
    expect(token).toBeTruthy();
    const claims = await verifyToken(token!, SECRET);
    expect(claims.role).toBe('student');

    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(users).where(eq(users.email, email)),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.oidcProvider).toBe('generic');
    expect(rows[0]!.oidcSub).toBe(`sub-${runId}`);
  });

  it('rejects a tampered state and a nonce mismatch', async () => {
    const started = await start();
    const tampered = await app.inject({
      url: `/api/v1/auth/oidc/generic/callback?code=test-code&state=wrong`,
      headers: { cookie: `comclass_oidc_state=${encodeURIComponent(started.cookie)}` },
    });
    expect(tampered.statusCode).toBe(400);

    currentIdToken = await idToken({ sub: 'sub-2', email: 'badnonce@edu.tw', nonce: 'wrong' });
    const mismatch = await app.inject({
      url: `/api/v1/auth/oidc/generic/callback?code=test-code&state=${encodeURIComponent(started.state.state)}`,
      headers: { cookie: `comclass_oidc_state=${encodeURIComponent(started.cookie)}` },
    });
    expect(mismatch.statusCode).toBe(401);
  });

  it('rejects a domain outside the allowlist', async () => {
    const started = await start();
    const response = await callback('generic', started.state, started.cookie, 'student@evil.example', 'sub-3');
    expect(response.statusCode).toBe(403);
  });

  it('binds an existing local user that has no provider yet', async () => {
    const localEmail = `local-${runId}@EDU.TW`;
    await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.insert(users).values({
        orgId,
        email: localEmail,
        displayName: '既有教師',
        role: 'teacher',
      }),
    );
    const started = await start();
    const response = await callback(
      'generic',
      started.state,
      started.cookie,
      localEmail.toLowerCase(),
      `sub-local-${runId}`,
    );
    expect(response.statusCode).toBe(302);
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(users).where(sql`lower(${users.email}) = ${localEmail.toLowerCase()}`),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.oidcProvider).toBe('generic');
    expect(rows[0]!.oidcSub).toBe(`sub-local-${runId}`);
    expect(rows[0]!.role).toBe('teacher');
  });

  it('binds an existing email only when it has no conflicting provider', async () => {
    const started = await start();
    const response = await callback('generic', started.state, started.cookie, email, `sub-${runId}`);
    expect(response.statusCode).toBe(302);

    const conflictStart = await start('dex');
    currentIdToken = await idToken({ sub: `sub-other-${runId}`, email, nonce: conflictStart.state.nonce });
    const conflict = await app.inject({
      url: `/api/v1/auth/oidc/dex/callback?code=test-code&state=${encodeURIComponent(conflictStart.state.state)}`,
      headers: { cookie: `comclass_oidc_state=${encodeURIComponent(conflictStart.cookie)}` },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('keeps tenant isolation for the created user', async () => {
    const other = await db
      .insert(organizations)
      .values({ slug: `${slug}-other`, name: '其他學校', plan: 'free_edu', settingsJson: {} })
      .returning({ id: organizations.id });
    const rows = await withTenantContext(db, { orgId: other[0]!.id, userId: null }, (tx) =>
      tx.select().from(users),
    );
    expect(rows).toHaveLength(0);
  });
});
