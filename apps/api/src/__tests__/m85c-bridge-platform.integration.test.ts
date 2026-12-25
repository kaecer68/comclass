import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { jwtVerify } from 'jose';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb, sessionBridgeInvites, sessionClassGroups, withTenantContext } from '@comclass/db';
import {
  BRIDGE_CLASS_ADMIT_PATH,
  BRIDGE_CLASS_INVITES_PATH,
  BRIDGE_CLASS_INVITES_REVOKE_PATH,
  BRIDGE_PLATFORM_SIGNATURE_HEADER,
  BRIDGE_PLATFORM_TIMESTAMP_HEADER,
  platformSigningString,
} from '@comclass/contracts';
import {
  createBridgePlatformClient,
  hashBridgeClassKey,
} from '../modules/field/bridge-platform-client.js';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const PLATFORM_SECRET = 'platform-hmac-secret-at-least-32-chars!!';
const JWT_PEPPER = 'ce-local-jwt-secret-ip-pepper-32!!';
const DEPLOYMENT_ID = 'deploy-m85c-platform-test';

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

interface FakeBridgeCall {
  path: string;
  payload: Record<string, unknown>;
  signatureValid: boolean;
  timestampFresh: boolean;
}

interface FakeClassInvite {
  inviteId: string;
  sessionId: string;
  orgId: string;
  inviteCode: string;
  allowedScope: string;
  maxClasses: number;
  expiresAtMs: number;
  revoked: boolean;
}

interface FakeAdmission {
  classGroupId: string;
  sessionId: string;
  memberOrgId: string;
  memberClassKey: string;
}

/** node:http 假 bridge：in-memory 跨校聯網狀態機（測試不得 import platform 套件）。 */
async function startFakeBridge(options: {
  fail?: { path: string; status: number };
  /** admit 一律回此錯誤（LICENSE_REQUIRED／MAX_CLASSES 對映測試用）。 */
  admitError?: { code: string; status: number; message: string };
  hangMs?: number;
}): Promise<{
  url: string;
  calls: FakeBridgeCall[];
  invites: Map<string, FakeClassInvite>;
  admissions: FakeAdmission[];
  close: () => Promise<void>;
}> {
  const calls: FakeBridgeCall[] = [];
  const invites = new Map<string, FakeClassInvite>();
  const admissions: FakeAdmission[] = [];
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  const server = createServer(async (request, response) => {
    const raw = await readBody(request);
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const timestamp = String(request.headers[BRIDGE_PLATFORM_TIMESTAMP_HEADER] ?? '');
    const signature = String(request.headers[BRIDGE_PLATFORM_SIGNATURE_HEADER] ?? '');
    const expected = createHmac('sha256', PLATFORM_SECRET)
      .update(platformSigningString(request.url ?? '/', timestamp, payload))
      .digest('hex');
    calls.push({
      path: request.url ?? '',
      payload,
      signatureValid: signature === expected,
      timestampFresh: Math.abs(Date.now() - Number(timestamp)) < 60_000,
    });
    const respond = (status: number, body: unknown) => {
      response.statusCode = status;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(body));
    };
    if (options.fail && options.fail.path === request.url) {
      respond(options.fail.status, {
        error: {
          code: options.fail.status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR',
          message: 'fake failure',
        },
      });
      return;
    }
    switch (request.url) {
      case BRIDGE_CLASS_INVITES_PATH: {
        const code = Array.from({ length: 8 })
          .map(() => ALPHABET[Math.floor(Math.random() * ALPHABET.length)])
          .join('');
        const invite: FakeClassInvite = {
          inviteId: randomUUID(),
          sessionId: String(payload.sessionId),
          orgId: String(payload.orgId),
          inviteCode: code,
          allowedScope: String(payload.allowedScope),
          maxClasses: Number(payload.maxClasses),
          expiresAtMs: Date.now() + Number(payload.expiresInMinutes) * 60_000,
          revoked: false,
        };
        invites.set(invite.inviteId, invite);
        respond(201, {
          inviteId: invite.inviteId,
          inviteCode: code,
          expiresAt: new Date(invite.expiresAtMs).toISOString(),
        });
        return;
      }
      case BRIDGE_CLASS_INVITES_REVOKE_PATH: {
        const invite = invites.get(String(payload.inviteId));
        if (!invite) {
          respond(404, { error: { code: 'NOT_FOUND', message: '找不到聯網邀請' } });
          return;
        }
        invite.revoked = true;
        respond(200, {
          inviteId: invite.inviteId,
          revokedAt: new Date().toISOString(),
        });
        return;
      }
      case BRIDGE_CLASS_ADMIT_PATH: {
        if (options.hangMs) await new Promise((resolve) => setTimeout(resolve, options.hangMs));
        if (options.admitError) {
          respond(options.admitError.status, { error: options.admitError });
          return;
        }
        const invite = [...invites.values()].find(
          (candidate) =>
            candidate.inviteCode === String(payload.inviteCode).toUpperCase() &&
            !candidate.revoked &&
            candidate.expiresAtMs > Date.now(),
        );
        if (!invite) {
          respond(404, { error: { code: 'NOT_FOUND', message: '聯網邀請碼無效' } });
          return;
        }
        const memberOrgId = String(payload.memberOrgId);
        const scope = memberOrgId === invite.orgId ? 'same_school' : 'cross_school';
        if (invite.allowedScope === 'same_school' && scope === 'cross_school') {
          respond(403, { error: { code: 'SCOPE_NOT_ALLOWED', message: '此邀請碼僅限同校班級加入' } });
          return;
        }
        if (invite.allowedScope === 'cross_school' && scope === 'same_school') {
          respond(403, { error: { code: 'SCOPE_NOT_ALLOWED', message: '此邀請碼僅限跨校班級加入' } });
          return;
        }
        const active = admissions.filter((admission) => admission.sessionId === invite.sessionId);
        if (active.length + 1 >= invite.maxClasses) {
          respond(409, { error: { code: 'MAX_CLASSES', message: '聯網班級已達上限' } });
          return;
        }
        const memberClassKey = String(payload.memberClassKey ?? `${memberOrgId}:default`);
        const duplicate = active.find(
          (admission) =>
            admission.memberOrgId === memberOrgId && admission.memberClassKey === memberClassKey,
        );
        if (duplicate) {
          respond(409, { error: { code: 'DUPLICATE_CLASS', message: '此班級已加入聯網' } });
          return;
        }
        const admission: FakeAdmission = {
          classGroupId: randomUUID(),
          sessionId: invite.sessionId,
          memberOrgId,
          memberClassKey,
        };
        admissions.push(admission);
        respond(200, {
          sessionId: invite.sessionId,
          hostOrgId: invite.orgId,
          classGroupId: admission.classGroupId,
          scope,
          roleInBridge: 'co_class',
        });
        return;
      }
      default:
        respond(404, { error: { code: 'NOT_FOUND', message: 'unknown' } });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    invites,
    admissions,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('M8.5-C 班班相聯 platform 模式（ADR-026 P3 S3）', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const cleanup: Array<() => Promise<void>> = [];

  afterAll(async () => {
    for (const run of cleanup.reverse()) await run().catch(() => undefined);
    await pool.end();
  });

  function makeClient(url: string, timeoutMs?: number) {
    return createBridgePlatformClient({
      url,
      hmacSecret: PLATFORM_SECRET,
      ipPepperSecret: JWT_PEPPER,
      deploymentId: DEPLOYMENT_ID,
      timeoutMs,
    });
  }

  async function registerOrg(app: ReturnType<typeof buildApiApp>, label: string) {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `${label}學校`,
        orgSlug: `${label}-${stamp}`,
        email: `${label}-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `${label}老師`,
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { token: string; user: { id: string; orgId: string } };
  }

  async function hostSession(app: ReturnType<typeof buildApiApp>, hostToken: string) {
    const lesson = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${hostToken}` },
      payload: {
        title: '班班相聯示範課',
        subject: '自然',
        gradeBand: '國中',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000071',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '開場',
              curriculumCodes: [],
              payload: { slides: [{ title: '開場', markdown: '跨校共學' }] },
            },
          ],
        },
      },
    });
    expect(lesson.statusCode).toBe(201);
    const session = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${hostToken}` },
      payload: { lessonId: lesson.json().id, startMode: 'live' },
    });
    expect(session.statusCode).toBe(201);
    return session.json() as { sessionId: string };
  }

  it('platform 全流程：invite→跨校 join（平台 classGroupId 落地 mirror）→GET→leave（CE 本地）→revoke→統一 404', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const app = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(bridge.url) });
    cleanup.push(() => app.close());
    const host = await registerOrg(app, 'host');
    const guest = await registerOrg(app, 'guest');
    const { sessionId } = await hostSession(app, host.token);

    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
    });
    expect(inviteRes.statusCode).toBe(201);
    const inviteBody = inviteRes.json();
    expect(inviteBody.invite.inviteCode.length).toBeGreaterThanOrEqual(6);

    // 平台收到 opaque 契約（無個資）且簽章／時窗有效。
    const inviteCall = bridge.calls.find((call) => call.path === BRIDGE_CLASS_INVITES_PATH);
    expect(inviteCall).toBeTruthy();
    expect(inviteCall!.signatureValid).toBe(true);
    expect(inviteCall!.timestampFresh).toBe(true);
    expect(inviteCall!.payload).toMatchObject({
      deploymentId: DEPLOYMENT_ID,
      orgId: host.user.orgId,
      sessionId,
      actorUserId: host.user.id,
      allowedScope: 'both',
      maxClasses: 6,
    });
    expect(JSON.stringify(inviteCall!.payload)).not.toContain('classLabel');

    // CE mirror 落地平台 inviteId。
    const mirrorInvites = await withTenantContext(
      db,
      { orgId: host.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(sessionBridgeInvites)
          .where(eq(sessionBridgeInvites.sessionId, sessionId)),
    );
    expect(mirrorInvites).toHaveLength(1);
    expect(mirrorInvites[0]!.id).toBe(inviteBody.invite.inviteId);

    const joined = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: inviteBody.invite.inviteCode, classLabel: '跨校協同班' },
    });
    expect(joined.statusCode).toBe(201);
    const joinedBody = joined.json();
    expect(joinedBody.scope).toBe('cross_school');
    expect(joinedBody.nodeRole).toBe('co_teacher');
    const claims = await jwtVerify(joinedBody.wsToken, new TextEncoder().encode(SECRET));
    expect(claims.payload.classGroupId).toBe(joinedBody.classGroupId);
    expect(claims.payload.memberOrgId).toBe(guest.user.orgId);
    const admitCall = bridge.calls.find((call) => call.path === BRIDGE_CLASS_ADMIT_PATH);
    expect(admitCall).toBeTruthy();
    expect(admitCall!.signatureValid).toBe(true);
    expect(admitCall!.payload.memberOrgId).toBe(guest.user.orgId);
    expect(String(admitCall!.payload.memberClassKey)).toMatch(/^[0-9a-f]{64}$/);

    // mirror classGroup 使用平台核發 classGroupId。
    const mirrorGroups = await withTenantContext(
      db,
      { orgId: host.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(sessionClassGroups)
          .where(eq(sessionClassGroups.sessionId, sessionId)),
    );
    expect(mirrorGroups.some((row) => row.id === joinedBody.classGroupId)).toBe(true);

    // GET 狀態讀 mirror（零 HTTP）。
    const state = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().bridgeActive).toBe(true);
    expect(state.json().classGroups.length).toBe(2);

    // leave 為 CE 本地路徑（wsToken），不走平台。
    const leave = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/leave`,
      headers: { authorization: `Bearer ${joinedBody.wsToken}` },
      payload: {},
    });
    expect(leave.statusCode).toBe(200);
    const decisionCalls = bridge.calls.filter((call) => call.path === BRIDGE_CLASS_ADMIT_PATH);
    expect(decisionCalls).toHaveLength(1);

    // 撤銷後 join → 統一 404。
    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${sessionId}/bridge/invites/${inviteBody.invite.inviteId}`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json().revokedAt).toBeTruthy();
    const joinRevoked = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: inviteBody.invite.inviteCode, classLabel: '重新加入' },
    });
    expect(joinRevoked.statusCode).toBe(404);
    expect(joinRevoked.json().error.message).toBe('聯網邀請碼無效');

    // 全部平台呼叫簽章／時窗有效。
    expect(bridge.calls.every((call) => call.signatureValid && call.timestampFresh)).toBe(true);
  });

  it('fail-closed：平台 500 → CE 503 且 mirror 不變（invite create 與 admit）', async () => {
    const inviteFailing = await startFakeBridge({ fail: { path: BRIDGE_CLASS_INVITES_PATH, status: 500 } });
    const admitFailing = await startFakeBridge({ fail: { path: BRIDGE_CLASS_ADMIT_PATH, status: 500 } });
    cleanup.push(inviteFailing.close, admitFailing.close);
    const setupApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(admitFailing.url),
    });
    const inviteApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(inviteFailing.url),
    });
    const admitApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(admitFailing.url),
    });
    cleanup.push(() => setupApp.close(), () => inviteApp.close(), () => admitApp.close());
    const host = await registerOrg(inviteApp, 'fchost');
    const { sessionId } = await hostSession(inviteApp, host.token);
    const inviteRes = await inviteApp.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: {},
    });
    expect(inviteRes.statusCode).toBe(503);
    expect(inviteRes.json().error.code).toBe('SERVICE_UNAVAILABLE');
    const mirrorInvites = await withTenantContext(
      db,
      { orgId: host.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(sessionBridgeInvites)
          .where(eq(sessionBridgeInvites.sessionId, sessionId)),
    );
    expect(mirrorInvites).toHaveLength(0);

    // 用正常 fake 建邀請，再以 admit-fail app 加入 → 503 且無 classGroup mirror。
    const working = await startFakeBridge({});
    cleanup.push(working.close);
    const okApp = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(working.url) });
    cleanup.push(() => okApp.close());
    const host2 = await registerOrg(okApp, 'fchost2');
    const session2 = await hostSession(okApp, host2.token);
    const invite2 = (
      await okApp.inject({
        method: 'POST',
        url: `/api/v1/sessions/${session2.sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host2.token}` },
        payload: {},
      })
    ).json();
    const admitGuest = await registerOrg(admitApp, 'fcguest3');
    const joinRes = await admitApp.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${admitGuest.token}` },
      payload: { inviteCode: invite2.invite.inviteCode, classLabel: '失敗班' },
    });
    expect(joinRes.statusCode).toBe(503);
    const mirrorGroups = await withTenantContext(
      db,
      { orgId: host2.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(sessionClassGroups)
          .where(eq(sessionClassGroups.sessionId, session2.sessionId)),
    );
    expect(mirrorGroups.every((row) => row.roleInBridge === 'origin_host')).toBe(true);
  });

  it('非主講先被 CE 授權攔下（同 org 協同 403／跨 org 404）且平台零呼叫', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const app = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(bridge.url) });
    cleanup.push(() => app.close());
    const host = await registerOrg(app, 'authhost');
    const guest = await registerOrg(app, 'authguest');
    const { sessionId } = await hostSession(app, host.token);
    // 同 org 非主講教師（jwt 直簽）→ 403。
    const coTeacherToken = await signToken(
      { sub: randomUUID(), orgId: host.user.orgId, role: 'teacher' },
      SECRET,
    );
    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${coTeacherToken}` },
      payload: {},
    });
    expect(forbidden.statusCode).toBe(403);
    const revokeForbidden = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${sessionId}/bridge/invites/${randomUUID()}`,
      headers: { authorization: `Bearer ${coTeacherToken}` },
    });
    expect(revokeForbidden.statusCode).toBe(403);
    // 跨 org 教師 → tenant 隔離 404（同 ce 語義）。
    const crossOrg = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${guest.token}` },
      payload: {},
    });
    expect(crossOrg.statusCode).toBe(404);
    expect(bridge.calls).toHaveLength(0);
  });

  it('錯誤對映：LICENSE_REQUIRED→403、SCOPE/上限/重複→對應 409/403 訊息；revoke 平台 404 NOT_FOUND 冪等同步', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const app = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(bridge.url) });
    cleanup.push(() => app.close());
    const host = await registerOrg(app, 'maphost');
    const guest = await registerOrg(app, 'mapguest');
    const { sessionId } = await hostSession(app, host.token);
    const invite = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host.token}` },
        payload: { allowedScope: 'same_school', maxClasses: 2, expiresInMinutes: 30 },
      })
    ).json();

    // scope 擋跨校 → 平台 403 訊息對映。
    const scopeBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: invite.invite.inviteCode, classLabel: '跨校班' },
    });
    expect(scopeBlocked.statusCode).toBe(403);
    expect(scopeBlocked.json().error.message).toBe('此邀請碼僅限同校班級加入');

    // 同校加入（第二組帳號同校不可得，改用 host org 的另一教師不易建；改用 maxClasses 驗證對映）。
    // maxClasses=2：host+1 已滿 → 第三位（他校）再試會先撞 scope；此處改以新邀請驗 duplicate 訊息。
    const inviteB = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host.token}` },
        payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
      })
    ).json();
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: inviteB.invite.inviteCode, classLabel: '重複測試班' },
    });
    expect(first.statusCode).toBe(201);
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: inviteB.invite.inviteCode, classLabel: '重複測試班' },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.message).toBe('此班級已加入聯網');

    // revoke 平台 404（NOT_FOUND）→ CE 冪等同步 mirror 回 200。
    const missing = randomUUID();
    await withTenantContext(db, { orgId: host.user.orgId, userId: null }, async (tx) => {
      await tx.insert(sessionBridgeInvites).values({
        id: missing,
        orgId: host.user.orgId,
        sessionId,
        inviteCode: `LEG${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`,
        allowedScope: 'both',
        maxClasses: 6,
        createdBy: host.user.id,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      });
    });
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${sessionId}/bridge/invites/${missing}`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json().revokedAt).toBeTruthy();
  });

  it('MAJOR-5 對映：LICENSE_REQUIRED→403、MAX_CLASSES→409；timeout→503；revoke 平台 500→503 且 mirror 不變', async () => {
    const licenseFake = await startFakeBridge({
      admitError: { code: 'LICENSE_REQUIRED', status: 403, message: '跨校聯網需要授權，請聯繫管理員' },
    });
    const maxFake = await startFakeBridge({
      admitError: { code: 'MAX_CLASSES', status: 409, message: '聯網班級已達上限' },
    });
    const hanging = await startFakeBridge({ hangMs: 2_000 });
    const revokeFailing = await startFakeBridge({
      fail: { path: BRIDGE_CLASS_INVITES_REVOKE_PATH, status: 500 },
    });
    cleanup.push(licenseFake.close, maxFake.close, hanging.close, revokeFailing.close);
    const licenseApp = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(licenseFake.url) });
    const maxApp = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(maxFake.url) });
    const hangApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(hanging.url, 300),
    });
    const revokeApp = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(revokeFailing.url) });
    cleanup.push(
      () => licenseApp.close(),
      () => maxApp.close(),
      () => hangApp.close(),
      () => revokeApp.close(),
    );
    const host = await registerOrg(licenseApp, 'mrhost');
    const guest = await registerOrg(licenseApp, 'mrguest');
    const { sessionId } = await hostSession(licenseApp, host.token);
    const invite = (
      await licenseApp.inject({
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host.token}` },
        payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
      })
    ).json();

    const denied = await licenseApp.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: invite.invite.inviteCode, classLabel: '無授權班' },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.message).toBe('跨校聯網需要授權，請聯繫管理員');

    const host2 = await registerOrg(maxApp, 'mrhost2');
    const guest2 = await registerOrg(maxApp, 'mrguest2');
    const session2 = await hostSession(maxApp, host2.token);
    const invite2 = (
      await maxApp.inject({
        method: 'POST',
        url: `/api/v1/sessions/${session2.sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host2.token}` },
        payload: {},
      })
    ).json();
    const capped = await maxApp.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest2.token}` },
      payload: { inviteCode: invite2.invite.inviteCode, classLabel: '滿額班' },
    });
    expect(capped.statusCode).toBe(409);
    expect(capped.json().error.message).toBe('聯網班級已達上限');

    // 平台逾時 → client catch → CE 503（fail-closed）。
    const host3 = await registerOrg(hangApp, 'mrhost3');
    const guest3 = await registerOrg(hangApp, 'mrguest3');
    const session3 = await hostSession(hangApp, host3.token);
    const invite3 = (
      await hangApp.inject({
        method: 'POST',
        url: `/api/v1/sessions/${session3.sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host3.token}` },
        payload: {},
      })
    ).json();
    const hung = await hangApp.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest3.token}` },
      payload: { inviteCode: invite3.invite.inviteCode, classLabel: '逾時班' },
    });
    expect(hung.statusCode).toBe(503);
    expect(hung.json().error.code).toBe('SERVICE_UNAVAILABLE');

    // revoke 平台 500 → CE 503，mirror revokedAt 不寫入。
    const host4 = await registerOrg(revokeApp, 'mrhost4');
    const { sessionId: session4 } = await hostSession(revokeApp, host4.token);
    const invite4 = (
      await revokeApp.inject({
        method: 'POST',
        url: `/api/v1/sessions/${session4}/bridge/invites`,
        headers: { authorization: `Bearer ${host4.token}` },
        payload: {},
      })
    ).json();
    const revokeRes = await revokeApp.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${session4}/bridge/invites/${invite4.invite.inviteId}`,
      headers: { authorization: `Bearer ${host4.token}` },
    });
    expect(revokeRes.statusCode).toBe(503);
    const mirror = await withTenantContext(
      db,
      { orgId: host4.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(sessionBridgeInvites)
          .where(eq(sessionBridgeInvites.id, invite4.invite.inviteId)),
    );
    expect(mirror[0]!.revokedAt).toBeNull();
  });

  it('複核：跨 org 邀請指向已 ended session → CE 先擋 409 且平台 admit 零呼叫', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const app = buildApiApp({ db, jwtSecret: SECRET, bridgePlatform: makeClient(bridge.url) });
    cleanup.push(() => app.close());
    const host = await registerOrg(app, 'endhost');
    const guest = await registerOrg(app, 'endguest');
    const { sessionId } = await hostSession(app, host.token);
    const invite = (
      await app.inject({
        method: 'POST',
        url: `/api/v1/sessions/${sessionId}/bridge/invites`,
        headers: { authorization: `Bearer ${host.token}` },
        payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
      })
    ).json();
    const endRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/end`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(endRes.statusCode).toBe(200);
    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: invite.invite.inviteCode, classLabel: '下課後加入' },
    });
    expect(joinRes.statusCode).toBe(409);
    expect(joinRes.json().error.message).toBe('課堂已結束，無法加入聯網');
    const admitCalls = bridge.calls.filter((call) => call.path === BRIDGE_CLASS_ADMIT_PATH);
    expect(admitCalls).toHaveLength(0);
  });

  it('MAJOR-1：classKey 僅 CE 可重現——共享 bridge 金鑰算出的 key 不同；CE 送出的為 64-hex HMAC', () => {
    const fromCeSecret = hashBridgeClassKey('三年二班', JWT_PEPPER);
    expect(fromCeSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(hashBridgeClassKey('三年二班', JWT_PEPPER)).toBe(fromCeSecret);
    expect(hashBridgeClassKey('三年二班', PLATFORM_SECRET)).not.toBe(fromCeSecret);
    expect(hashBridgeClassKey('三年三班', JWT_PEPPER)).not.toBe(fromCeSecret);
  });
});
