import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, jwtVerify, createLocalJWKSet, SignJWT } from 'jose';
import { and, eq } from 'drizzle-orm';
import {
  assignmentDistributions,
  assignments,
  courseEnrollments,
  courses,
  createDb,
  gradeEntries,
  lessons,
  users,
  withTenantContext,
} from '@comclass/db';
import { buildApiApp } from '../app.js';
import { renderLtiStorageBridgeHtml } from '../modules/lti/service.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const MASTER = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const RUN_STAMP = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
const PLATFORM_HOST = `moodle-${RUN_STAMP}.example.edu`;
const AGS_HOST = `ags-${RUN_STAMP}.example.edu`;
const NRPS_HOST = `nrps-${RUN_STAMP}.example.edu`;
const PLATFORM_ISSUER = `https://${PLATFORM_HOST}`;
const PLATFORM_CLIENT_ID = `comclass-lti-${RUN_STAMP}`;
const PLATFORM_DEPLOYMENT_ID = `deployment-${RUN_STAMP}`;
const PLATFORM_LOGIN_URL = `${PLATFORM_ISSUER}/mod/lti/auth.php`;
const PLATFORM_KEYSET_URL = `${PLATFORM_ISSUER}/jwks`;
const AGS_URL = `https://${AGS_HOST}/lineitems/1`;
const NRPS_URL = `https://${NRPS_HOST}/members`;

describe('M9A-2 LTI 1.3 與 OneRoster 整合', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const stamp = RUN_STAMP;
  let app: ReturnType<typeof buildApiApp>;
  let adminToken = '';
  let orgId = '';
  let adminId = '';
  let courseId = '';
  let lessonId = '';
  let assignmentId = '';
  let publishedDistributionId = '';
  let draftAssignmentId = '';
  let platformId = '';
  let platformPrivateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  let platformPublicJwk: Record<string, unknown>;
  let ltiFetchCalls: Array<{ url: string; body?: string }> = [];

  const ltiFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input.toString();
    ltiFetchCalls.push({ url, body: init?.body ? String(init.body) : undefined });
    if (url === PLATFORM_KEYSET_URL) {
      return new Response(JSON.stringify({ keys: [platformPublicJwk] }), { status: 200 });
    }
    if (url.startsWith(AGS_URL)) {
      return new Response(JSON.stringify({}), { status: 200 });
    }
    if (url === NRPS_URL) {
      return new Response(
        JSON.stringify({
          members: [
            { user_id: 'nrps-u1', status: 'Active', name: 'NRPS 學生一', email: `nrps1-${stamp}@edu.tw`, roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'] },
          ],
        }),
        {
          status: 200,
          headers: { link: `<${NRPS_URL}?page=2>; rel="next"` },
        },
      );
    }
    if (url === `${NRPS_URL}?page=2`) {
      return new Response(
        JSON.stringify({
          members: [
            { user_id: 'nrps-u2', status: 'Active', name: 'NRPS 教師', email: `nrps2-${stamp}@edu.tw`, roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor'] },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;

  beforeAll(async () => {
    process.env.BYOK_MASTER_KEY = MASTER;
    const pair = await generateKeyPair('RS256', { extractable: true });
    platformPrivateKey = pair.privateKey;
    platformPublicJwk = {
      ...(await exportJWK(pair.publicKey)),
      kid: 'platform-key-1',
      alg: 'RS256',
      use: 'sig',
    };
    app = buildApiApp({
      db,
      jwtSecret: SECRET,
      allowRegistration: true,
      integrationFetch: ltiFetch,
      integrationAllowedHosts: [PLATFORM_HOST, AGS_HOST, NRPS_HOST],
    });
    await app.ready();
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `M9A2 測試學校 ${stamp}`,
        orgSlug: `m9a2-${stamp}`.slice(0, 40),
        email: `m9a2-admin-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: 'M9A2 管理員',
      },
    });
    expect(register.statusCode).toBe(201);
    const admin = register.json() as { token: string; user: { id: string; orgId: string } };
    adminToken = admin.token;
    orgId = admin.user.orgId;
    adminId = admin.user.id;
    const courseRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(courses)
        .values({
          orgId,
          name: `M9A2 班級 ${stamp}`,
          subject: '自然科學',
          gradeBand: '國中',
          academicTerm: '2026-1',
          enrollCode: `L${stamp.slice(-5)}`,
          createdBy: adminId,
        })
        .returning({ id: courses.id }),
    );
    courseId = courseRows[0]!.id;
    const lessonRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(lessons)
        .values({
          orgId,
          authorId: adminId,
          title: `M9A2 教案 ${stamp}`,
          subject: '自然科學',
          gradeBand: '國中',
          astJson: { schemaVersion: 1, blocks: [] } as never,
          visibility: 'private',
          contentLicense: 'cc_by',
        })
        .returning({ id: lessons.id }),
    );
    lessonId = lessonRows[0]!.id;
    const assignmentRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(assignments)
        .values({
          orgId,
          teacherId: adminId,
          lessonId,
          title: `=M9A2 已發布作業 ${stamp}`,
          description: '測試',
          maxScore: 30,
        })
        .returning({ id: assignments.id }),
    );
    assignmentId = assignmentRows[0]!.id;
    const distRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(assignmentDistributions)
        .values({
          orgId,
          assignmentId,
          courseId,
          dueAt: new Date(Date.now() + 86400_000),
          gradesPublishedAt: new Date(),
        })
        .returning({ id: assignmentDistributions.id }),
    );
    publishedDistributionId = distRows[0]!.id;
    const draftAssignmentRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(assignments)
        .values({
          orgId,
          teacherId: adminId,
          lessonId,
          title: `M9A2 草稿作業 ${stamp}`,
          description: '草稿',
          maxScore: 20,
        })
        .returning({ id: assignments.id }),
    );
    draftAssignmentId = draftAssignmentRows[0]!.id;
    await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx.insert(assignmentDistributions).values({
        orgId,
        assignmentId: draftAssignmentId,
        courseId,
        dueAt: new Date(Date.now() + 86400_000),
        gradesPublishedAt: null,
      }),
    );
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function createPlatform() {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/platforms',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Moodle 4.x',
        issuer: PLATFORM_ISSUER,
        clientId: PLATFORM_CLIENT_ID,
        deploymentId: PLATFORM_DEPLOYMENT_ID,
        authLoginUrl: PLATFORM_LOGIN_URL,
        authTokenUrl: `${PLATFORM_ISSUER}/mod/lti/token.php`,
        keysetUrl: PLATFORM_KEYSET_URL,
        defaultLaunchMode: 'new_tab',
      },
    });
    expect(response.statusCode, response.body).toBe(201);
    platformId = response.json().id as string;
  }

  async function initiate() {
    const response = await app.inject({
      url: `/api/v1/lti/login?iss=${encodeURIComponent(PLATFORM_ISSUER)}&login_hint=${encodeURIComponent(`lti-user-${stamp}`)}&target_link_uri=${encodeURIComponent('https://comclass.org/api/v1/lti/launch')}&client_id=${PLATFORM_CLIENT_ID}&deployment_id=${PLATFORM_DEPLOYMENT_ID}`,
    });
    expect(response.statusCode).toBe(302);
    const location = new URL(response.headers.location as string);
    return {
      state: location.searchParams.get('state')!,
      nonce: location.searchParams.get('nonce')!,
    };
  }

  async function signIdToken(input: {
    nonce: string;
    sub: string;
    email: string;
    messageType?: string;
    includeAgs?: boolean;
  }) {
    const claims: Record<string, unknown> = {
      nonce: input.nonce,
      email: input.email,
      email_verified: true,
      name: 'LTI 測試使用者',
      'https://purl.imsglobal.org/spec/lti/claim/message_type':
        input.messageType ?? 'LtiResourceLinkRequest',
      'https://purl.imsglobal.org/spec/lti/claim/version': '1.3.0',
      'https://purl.imsglobal.org/spec/lti/claim/deployment_id': PLATFORM_DEPLOYMENT_ID,
      'https://purl.imsglobal.org/spec/lti/claim/roles': [
        'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor',
      ],
      'https://purl.imsglobal.org/spec/lti/claim/resource_link': { id: `rl-${stamp}` },
      'https://purl.imsglobal.org/spec/lti/claim/context': { id: `ctx-${stamp}` },
      ...(input.includeAgs
        ? {
            'https://purl.imsglobal.org/spec/lti-ags/claim/endpoint': {
              lineitems: AGS_URL,
            },
            'https://purl.imsglobal.org/spec/lti-nrps/claim/namesroleservice': {
              context_memberships_url: NRPS_URL,
            },
          }
        : {}),
    };
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'platform-key-1' })
      .setIssuer(PLATFORM_ISSUER)
      .setAudience(PLATFORM_CLIENT_ID)
      .setSubject(input.sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(platformPrivateKey);
  }

  it('平台註冊、Login 302、Launch 驗簽、單次 state 防重放與 ticket 兌換', async () => {
    const ssrf = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/platforms',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'SSRF',
        issuer: 'https://ssrf.example.edu',
        clientId: 'x',
        deploymentId: 'x',
        authLoginUrl: 'http://169.254.169.254/latest',
        authTokenUrl: 'http://169.254.169.254/latest',
        keysetUrl: 'http://169.254.169.254/latest',
      },
    });
    expect(ssrf.statusCode).toBe(400);
    await createPlatform();
    const state = await initiate();
    const idToken = await signIdToken({
      nonce: state.nonce,
      sub: `lti-sub-${stamp}`,
      email: `lti-teacher-${stamp}@edu.tw`,
      includeAgs: true,
    });
    const launch = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/launch',
      payload: { id_token: idToken, state: state.state },
    });
    expect(launch.statusCode, launch.body).toBe(200);
    expect(launch.json().storageMode).toBe('top_level');
    expect(launch.json().deepLinking).toBe(false);
    expect(launch.json().resourceLinkId).toBeTruthy();
    const ticketAsBearer = await app.inject({
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${launch.json().ticket}` },
    });
    expect(ticketAsBearer.statusCode).toBe(403);
    const ticketOnLessons = await app.inject({
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${launch.json().ticket}` },
    });
    expect(ticketOnLessons.statusCode).toBe(403);
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/launch',
      payload: { id_token: idToken, state: state.state },
    });
    expect(replay.statusCode).toBe(401);
    const exchange = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/ticket/exchange',
      payload: { ticket: launch.json().ticket },
    });
    expect(exchange.statusCode).toBe(200);
    expect(exchange.json().user.role).toBe('teacher');
    const secondApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      allowRegistration: true,
      integrationFetch: ltiFetch,
      integrationAllowedHosts: [PLATFORM_HOST, AGS_HOST, NRPS_HOST],
    });
    await secondApp.ready();
    const exchangeAgain = await secondApp.inject({
      method: 'POST',
      url: '/api/v1/lti/ticket/exchange',
      payload: { ticket: launch.json().ticket },
    });
    expect(exchangeAgain.statusCode).toBe(409);
    await secondApp.close();
    const forgedTicket = await new SignJWT({
      scope: 'lti_ticket',
      orgId,
      role: 'teacher',
      jti: `forged-${randomUUID()}`,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(adminId)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(SECRET));
    const forgedExchange = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/ticket/exchange',
      payload: { ticket: forgedTicket },
    });
    expect(forgedExchange.statusCode).toBe(409);
  });

  it('post_message 儲存模式回傳 lti.put_data HTML 橋接頁並安全跳脫', async () => {
    if (!platformId) await createPlatform();
    const response = await app.inject({
      url: `/api/v1/lti/login?iss=${encodeURIComponent(PLATFORM_ISSUER)}&login_hint=${encodeURIComponent(`lti-post-${stamp}`)}&target_link_uri=${encodeURIComponent('https://comclass.org/api/v1/lti/launch')}&client_id=${PLATFORM_CLIENT_ID}&deployment_id=${PLATFORM_DEPLOYMENT_ID}&storage_mode=post_message`,
    });
    expect(response.statusCode).toBe(200);
    expect(String(response.headers['content-type'])).toContain('text/html');
    expect(response.body).toContain('lti.put_data');
    expect(response.body).toContain('window.opener || window.parent');
    expect(response.body).toContain(`https://${PLATFORM_HOST}`);
    expect(response.body).toContain('state_');
    expect(response.body).toContain('500');
    const escaped = renderLtiStorageBridgeHtml({
      state: '</script><script>alert(1)</script>',
      redirectUrl: 'https://example.edu/?a="</script>',
      platformOrigin: 'https://moodle.example.edu',
    });
    expect(escaped).not.toContain('</script><script>alert(1)</script>');
    expect(escaped).toContain('\\u003c/script\\u003e');
  });

  it('Deep Linking 回應以 active 私鑰簽發，JWKS 僅含非 retired 公鑰；金鑰輪替與停用', async () => {
    if (!platformId) await createPlatform();
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/deep-linking/response',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        platformId,
        returnUrl: `${PLATFORM_ISSUER}/mod/lti/return.php`,
        data: 'dl-data',
        selectedItems: [{ lessonId, title: 'M9A2 教案' }],
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    const jwks = await app.inject({ url: '/api/v1/lti/jwks.json' });
    expect(jwks.statusCode).toBe(200);
    expect(JSON.stringify(jwks.json())).not.toContain('private');
    const toolKeys = jwks.json().keys as Array<Record<string, unknown>>;
    expect(toolKeys.length).toBeGreaterThanOrEqual(1);
    const verified = await jwtVerify(
      response.json().jwt,
      createLocalJWKSet({ keys: toolKeys } as never),
    );
    expect(verified.payload['https://purl.imsglobal.org/spec/lti/claim/message_type']).toBe(
      'LtiDeepLinkingResponse',
    );
    expect(verified.payload['https://purl.imsglobal.org/spec/lti-dl/claim/content_items']).toHaveLength(1);

    const rotated = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/keys/rotate',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(rotated.statusCode).toBe(201);
    expect(rotated.json().status).toBe('next');
    const nextId = rotated.json().id as string;
    const promoted = await app.inject({
      method: 'POST',
      url: `/api/v1/lti/keys/${nextId}/promote`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(promoted.statusCode).toBe(200);
    const keysAfterPromote = promoted.json().keys as Array<{ id: string; status: string }>;
    expect(keysAfterPromote.find((key) => key.id === nextId)?.status).toBe('active');
    const oldKey = keysAfterPromote.find((key) => key.id !== nextId && key.status === 'next');
    expect(oldKey).toBeTruthy();
    const jwksDuringGrace = await app.inject({ url: '/api/v1/lti/jwks.json' });
    expect(jwksDuringGrace.json().keys.length).toBeGreaterThanOrEqual(2);
    const nextKid = promoted.json().keys.find((key: { id: string }) => key.id === nextId)?.kid as string;
    const oldKid = promoted.json().keys.find((key: { id: string }) => key.id === oldKey!.id)?.kid as string;
    const retired = await app.inject({
      method: 'POST',
      url: `/api/v1/lti/keys/${oldKey!.id}/retire`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(retired.statusCode).toBe(200);
    const jwksAfterRetire = await app.inject({ url: '/api/v1/lti/jwks.json' });
    const afterKids = (jwksAfterRetire.json().keys as Array<{ kid: string }>).map((key) => key.kid);
    expect(afterKids).toContain(nextKid);
    expect(afterKids).not.toContain(oldKid);
    const toolConfig = await app.inject({
      url: '/api/v1/lti/tool-config',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(toolConfig.statusCode).toBe(200);
    expect(toolConfig.json().public_jwks_url).toContain('/api/v1/lti/jwks.json');
  });

  it('AGS 僅回拋已發布成績、冪等去重；NRPS 支援分頁預覽與冪等匯入', async () => {
    if (!platformId) await createPlatform();
    const state = await initiate();
    const idToken = await signIdToken({
      nonce: state.nonce,
      sub: `lti-ags-${stamp}`,
      email: `lti-ags-${stamp}@edu.tw`,
      includeAgs: true,
    });
    const launch = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/launch',
      payload: { id_token: idToken, state: state.state },
    });
    expect(launch.statusCode, launch.body).toBe(200);
    const resourceLinkId = launch.json().resourceLinkId as string;
    expect(resourceLinkId, launch.body).toBeTruthy();
    const studentRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(users)
        .values({
          orgId,
          email: `m9a2-student-${stamp}@edu.tw`,
          displayName: '=M9A2 學生',
          role: 'student',
          passwordHash: null,
        })
        .returning({ id: users.id }),
    );
    const studentId = studentRows[0]!.id;
    await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx.insert(courseEnrollments).values({ orgId, courseId, userId: studentId, courseRole: 'student' }),
    );
    await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx.insert(gradeEntries).values({
        orgId,
        distributionId: publishedDistributionId,
        studentId,
        finalScore: 28,
        gradingStatus: 'published',
      }),
    );
    ltiFetchCalls = [];
    const sync = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/ags/sync',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { resourceLinkId, assignmentId },
    });
    expect(sync.statusCode, sync.body).toBe(200);
    expect(sync.json().synced).toBe(1);
    expect(ltiFetchCalls.some((call) => call.url.endsWith('/scores'))).toBe(true);
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/ags/sync',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { resourceLinkId, assignmentId },
    });
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json().synced).toBe(0);
    expect(duplicate.json().duplicates).toBe(1);
    const draft = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/ags/sync',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { resourceLinkId, assignmentId: draftAssignmentId },
    });
    expect(draft.statusCode).toBe(403);

    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/nrps/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { resourceLinkId },
    });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().pages).toBe(2);
    expect(preview.json().total).toBe(2);
    const imported = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/nrps/import',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { resourceLinkId, courseId },
    });
    expect(imported.statusCode, imported.body).toBe(200);
    expect(imported.json().createdUsers).toBe(2);
    expect(imported.json().createdEnrollments).toBe(2);
    const reimport = await app.inject({
      method: 'POST',
      url: '/api/v1/lti/nrps/import',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { resourceLinkId, courseId },
    });
    expect(reimport.statusCode).toBe(200);
    expect(reimport.json().createdUsers).toBe(0);
    expect(reimport.json().createdEnrollments).toBe(0);
  });

  it('OneRoster 1.1 CSV 預覽／冪等匯入／已發布成績匯出（BOM、公式中和）', async () => {
    const files = {
      users: [
        'sourcedId,status,dateLastModified,enabledUser,orgSourcedIds,role,username,userIds,givenName,familyName,middleName,identifier,email,sms,phone,agents',
        `u-${stamp},active,2026-12-18,true,org1,student,u-${stamp},,小明,王,,,or-student-${stamp}@edu.tw,,,`,
        `t-${stamp},active,2026-12-18,true,org1,teacher,t-${stamp},,大同,林,,,or-teacher-${stamp}@edu.tw,,,`,
      ].join('\n'),
      classes: [
        'sourcedId,status,dateLastModified,title,grades,courseSourcedId,classCode,classType,location,schoolSourcedId,termSourcedIds,subjects,subjectCodes,periods',
        `c-${stamp},active,2026-12-18,OneRoster 班級 ${stamp},7,cs-${stamp},OR701,scheduled,,school1,2026-1,自然科學,自然科學,1`,
      ].join('\n'),
      enrollments: [
        'sourcedId,status,dateLastModified,classSourcedId,schoolSourcedId,userSourcedId,role,primary,beginDate,endDate',
        `e1-${stamp},active,2026-12-18,c-${stamp},school1,u-${stamp},student,true,2026-08-01,2027-01-31`,
        `e2-${stamp},active,2026-12-18,c-${stamp},school1,t-${stamp},teacher,true,2026-08-01,2027-01-31`,
      ].join('\n'),
    };
    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/oneroster/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { files },
    });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().users).toBe(2);
    expect(preview.json().classes).toBe(1);
    expect(preview.json().enrollments).toBe(2);
    const applied = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/oneroster/apply',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { files },
    });
    expect(applied.statusCode, applied.body).toBe(200);
    expect(applied.json().createdUsers).toBe(2);
    expect(applied.json().createdCourses).toBe(1);
    expect(applied.json().createdEnrollments).toBe(2);
    const reapply = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/oneroster/apply',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { files },
    });
    expect(reapply.statusCode).toBe(200);
    expect(reapply.json().createdUsers).toBe(0);
    expect(reapply.json().createdCourses).toBe(0);
    expect(reapply.json().createdEnrollments).toBe(0);

    const orCourseRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.orgId, orgId), eq(courses.sourcedId, `c-${stamp}`)))
        .limit(1),
    );
    const orCourseId = orCourseRows[0]!.id;
    const orStudentRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.orgId, orgId), eq(users.sourcedId, `u-${stamp}`)))
        .limit(1),
    );
    const orStudentId = orStudentRows[0]!.id;
    const orAssignmentRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(assignments)
        .values({
          orgId,
          teacherId: adminId,
          lessonId,
          title: '=OneRoster 成績作業',
          description: '測試',
          maxScore: 30,
        })
        .returning({ id: assignments.id }),
    );
    const orDistRows = await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx
        .insert(assignmentDistributions)
        .values({
          orgId,
          assignmentId: orAssignmentRows[0]!.id,
          courseId: orCourseId,
          dueAt: new Date(Date.now() + 86400_000),
          gradesPublishedAt: new Date(),
        })
        .returning({ id: assignmentDistributions.id }),
    );
    await withTenantContext(db, { orgId, userId: adminId }, (tx) =>
      tx.insert(gradeEntries).values({
        orgId,
        distributionId: orDistRows[0]!.id,
        studentId: orStudentId,
        finalScore: 27,
        gradingStatus: 'published',
      }),
    );
    const exported = await app.inject({
      url: `/api/v1/integrations/oneroster/export?courseId=${orCourseId}&bom=1`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(exported.statusCode, exported.body).toBe(200);
    expect(exported.headers['content-type']).toBe('application/zip');
    const { unzipSync, strFromU8 } = await import('fflate');
    const unzipped = unzipSync(new Uint8Array(exported.rawPayload));
    const results = strFromU8(unzipped['results.csv']!);
    const lineItems = strFromU8(unzipped['lineItems.csv']!);
    expect(Array.from(unzipped['results.csv']!.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(results).toContain('27');
    expect(lineItems).toContain("'=OneRoster 成績作業");
  });
});
