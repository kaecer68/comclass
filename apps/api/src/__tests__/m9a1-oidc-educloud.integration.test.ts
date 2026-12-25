import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { eq } from 'drizzle-orm';
import { createDb, organizations, users, withTenantContext } from '@comclass/db';
import { buildApiApp } from '../app.js';
import {
  createOidcRuntime,
  createOidcService,
  readCookie,
} from '../modules/auth/oidc.js';
import { verifyToken } from '../modules/auth/jwt.js';
import type { Env } from '@comclass/contracts';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const ISSUER = 'https://oidc.tanet.edu.tw';
const CLIENT_ID = 'educloud-test-client';

describe('M9A-1 教育部教育雲 OIDC Claim Mapping 整合', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const runId = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const slug = `educloud-${runId}`;
  let orgId = '';
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let publicJwk: Record<string, unknown> = {};
  let currentIdToken = '';
  let oidc: ReturnType<typeof createOidcService>;
  let app: ReturnType<typeof buildApiApp>;
  let adminToken = '';

  beforeAll(async () => {
    const keyPair = await generateKeyPair('RS256');
    privateKey = keyPair.privateKey;
    publicJwk = { ...(await exportJWK(keyPair.publicKey)), kid: 'edu-key', alg: 'RS256' };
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
    const env = {
      JWT_SECRET: SECRET,
      OIDC_EDUCLOUD_CLIENT_ID: CLIENT_ID,
      OIDC_EDUCLOUD_CLIENT_SECRET: 'edu-secret',
      OIDC_EDUCLOUD_ISSUER: ISSUER,
      OIDC_EDUCLOUD_SCOPES: 'openid profile email eduinfo classinfo rolecheck',
      OIDC_ALLOWED_EMAIL_DOMAINS: 'edu.tw',
      OIDC_DEFAULT_ORG_SLUG: slug,
      OIDC_DEFAULT_ROLE: 'student',
    } as Env;
    const runtime = createOidcRuntime(env, fetchImpl);
    oidc = createOidcService(runtime);
    const orgRows = await db
      .insert(organizations)
      .values({ slug, name: '教育雲測試學校', plan: 'free_edu', settingsJson: {} })
      .returning({ id: organizations.id });
    orgId = orgRows[0]!.id;
    app = buildApiApp({ db, jwtSecret: SECRET, allowRegistration: true, oidc });
    await app.ready();
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `教育雲管理測試 ${runId}`,
        orgSlug: `edu-admin-${runId}`.slice(0, 40),
        email: `edu-admin-${runId}@edu.tw`,
        password: 'Password123!',
        displayName: '教育雲管理員',
      },
    });
    expect(register.statusCode).toBe(201);
    adminToken = register.json().token as string;
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function start() {
    const response = await app.inject({ url: '/api/v1/auth/oidc/educloud/start' });
    expect(response.statusCode).toBe(302);
    const location = response.headers.location as string;
    expect(new URL(location).searchParams.get('scope')).toBe(
      'openid profile email eduinfo classinfo rolecheck',
    );
    const cookie = response.headers['set-cookie'] as string;
    const stateCookie = readCookie(cookie, 'comclass_oidc_state');
    expect(stateCookie).toBeTruthy();
    const state = await oidc.readStateToken(stateCookie!);
    return { state, cookie: stateCookie! };
  }

  async function signIdToken(input: {
    sub: string;
    email: string;
    nonce: string;
    titles: string[];
    schoolid?: string;
  }) {
    currentIdToken = await new SignJWT({
      email: input.email,
      email_verified: true,
      nonce: input.nonce,
      name: '教育雲使用者',
      eduinfo: {
        schoolid: input.schoolid ?? '123456',
        titles: input.titles,
      },
      classinfo: { grade: '7', class: '2', seat: '3' },
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'edu-key' })
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setSubject(input.sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  }

  async function callback(providerState: { state: string; nonce: string }, cookie: string) {
    return app.inject({
      url: `/api/v1/auth/oidc/educloud/callback?code=test-code&state=${encodeURIComponent(providerState.state)}`,
      headers: { cookie: `comclass_oidc_state=${encodeURIComponent(cookie)}` },
    });
  }

  it('建立教育雲模板、解析 eduinfo.schoolid／titles 與 classinfo，教師角色映射', async () => {
    const started = await start();
    await signIdToken({
      sub: `edu-teacher-${runId}`,
      email: `edu-teacher-${runId}@edu.tw`,
      nonce: started.state.nonce,
      titles: ['教師', '導師'],
    });
    const response = await callback(started.state, started.cookie);
    expect(response.statusCode).toBe(302);
    const location = response.headers.location as string;
    const token = new URLSearchParams(location.split('#')[1] ?? '').get('oidc_token');
    expect(token).toBeTruthy();
    const claims = await verifyToken(token!, SECRET);
    expect(claims.role).toBe('teacher');
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(users).where(eq(users.email, `edu-teacher-${runId}@edu.tw`)),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.role).toBe('teacher');
    expect(rows[0]!.oidcProvider).toBe('educloud');
    expect(rows[0]!.oidcSub).toBe(`edu-teacher-${runId}`);

    const status = await app.inject({
      url: '/api/v1/integrations/oidc/status',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(status.statusCode).toBe(200);
    const body = status.json();
    expect(body.templates.find((item: { id: string }) => item.id === 'educloud').enabled).toBe(true);
    expect(body.configuredProviders.map((item: { id: string }) => item.id)).toContain('educloud');
    expect(JSON.stringify(body)).not.toContain('edu-secret');
  });

  it('學生 titles 映射 student；無效 6 碼校代碼被拒絕', async () => {
    const started = await start();
    await signIdToken({
      sub: `edu-student-${runId}`,
      email: `edu-student-${runId}@edu.tw`,
      nonce: started.state.nonce,
      titles: ['學生'],
    });
    const response = await callback(started.state, started.cookie);
    expect(response.statusCode).toBe(302);
    const location = response.headers.location as string;
    const token = new URLSearchParams(location.split('#')[1] ?? '').get('oidc_token');
    const claims = await verifyToken(token!, SECRET);
    expect(claims.role).toBe('student');

    const bad = await start();
    await signIdToken({
      sub: `edu-bad-${runId}`,
      email: `edu-bad-${runId}@edu.tw`,
      nonce: bad.state.nonce,
      titles: ['學生'],
      schoolid: '123',
    });
    const badResponse = await callback(bad.state, bad.cookie);
    expect(badResponse.statusCode).toBe(401);
  });
});
