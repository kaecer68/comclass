import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { decodeJwt } from 'jose';
import { and, eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  createDb,
  fieldGuestInvites,
  fieldGuestStreams,
  organizations,
  sessionParticipants,
  sessions,
  withTenantContext,
} from '@comclass/db';
import {
  BRIDGE_FIELD_GUEST_ADMIT_PATH,
  BRIDGE_FIELD_GUEST_DECISION_PATH,
  BRIDGE_FIELD_GUEST_INVITES_PATH,
  BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH,
  BRIDGE_PLATFORM_SIGNATURE_HEADER,
  BRIDGE_PLATFORM_TIMESTAMP_HEADER,
  platformSigningString,
} from '@comclass/contracts';
import {
  createBridgePlatformClient,
  hashFieldGuestIp,
} from '../modules/field/bridge-platform-client.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const PLATFORM_SECRET = 'platform-hmac-secret-at-least-32-chars!!';
const DEPLOYMENT_ID = 'deploy-p01-platform-test';
const LIVEKIT = {
  url: 'wss://livekit.test',
  apiKey: 'lk-test-key',
  apiSecret: 'lk-test-secret-must-be-long-enough-32',
};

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

interface FakeInvite {
  inviteId: string;
  sessionId: string;
  orgId: string;
  code: string;
  tokenHash: string;
  expiresAtMs: number;
  revoked: boolean;
}

interface FakeGuest {
  guestId: string;
  inviteId: string;
  sessionId: string;
  orgId: string;
  status: 'waiting_preview' | 'approved_on_stage' | 'disconnected';
  expiresAtMs: number;
}

interface FakeBridgeOptions {
  /** 指定 path 一律回此狀態（模擬平台故障）。 */
  fail?: { path: string; status: number };
  /** admit 回應逾時（模擬平台 hang）。 */
  hangMs?: number;
  /** 固定 admit guestId（冪等測試用）。 */
  fixedGuestId?: string;
}

/** node:http 假 bridge：in-memory 狀態機模擬 platform 五端點（測試不得 import platform 套件）。 */
async function startFakeBridge(options: FakeBridgeOptions): Promise<{
  url: string;
  calls: FakeBridgeCall[];
  close: () => Promise<void>;
}> {
  const calls: FakeBridgeCall[] = [];
  const invites = new Map<string, FakeInvite>(); // key: inviteId
  const guests = new Map<string, FakeGuest>();

  function signCheck(request: IncomingMessage, payload: Record<string, unknown>) {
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
  }

  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const raw = await readBody(request);
    const payload = JSON.parse(raw) as Record<string, unknown>;
    signCheck(request, payload);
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
      case BRIDGE_FIELD_GUEST_INVITES_PATH: {
        const sessionId = String(payload.sessionId);
        const orgId = String(payload.orgId);
        // 同 session 原子撤銷既有有效邀請（鏡像 CE 語義）。
        for (const invite of invites.values()) {
          if (invite.sessionId === sessionId) invite.revoked = true;
        }
        const token = `fake-${randomUUID()}`;
        const invite: FakeInvite = {
          inviteId: randomUUID(),
          sessionId,
          orgId,
          // 000000–029999：避開 CE 本地邀請碼（100000–999999）與累積測試資料。
          code: String(Math.floor(Math.random() * 30000)).padStart(6, '0'),
          tokenHash: createHash('sha256').update(token).digest('hex'),
          expiresAtMs: Date.now() + Number(payload.ttlMinutes ?? 30) * 60_000,
          revoked: false,
        };
        invites.set(invite.inviteId, invite);
        respond(201, {
          inviteId: invite.inviteId,
          code: invite.code,
          token,
          tokenHash: invite.tokenHash,
          expiresAt: new Date(invite.expiresAtMs).toISOString(),
        });
        return;
      }
      case BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH: {
        const invite = invites.get(String(payload.inviteId));
        if (!invite || invite.sessionId !== payload.sessionId) {
          respond(404, { error: { code: 'NOT_FOUND', message: '找不到外景邀請' } });
          return;
        }
        invite.revoked = true;
        const affectedGuestIds: string[] = [];
        for (const guest of guests.values()) {
          if (guest.inviteId === invite.inviteId && guest.status !== 'disconnected') {
            guest.status = 'disconnected';
            affectedGuestIds.push(guest.guestId);
          }
        }
        respond(200, {
          inviteId: invite.inviteId,
          revokedAt: new Date().toISOString(),
          affectedGuestIds,
        });
        return;
      }
      case BRIDGE_FIELD_GUEST_ADMIT_PATH: {
        if (options.hangMs) await new Promise((resolve) => setTimeout(resolve, options.hangMs));
        const code = payload.code ? String(payload.code) : null;
        const tokenHash = payload.tokenHash ? String(payload.tokenHash) : null;
        const invite = [...invites.values()].find(
          (candidate) =>
            !candidate.revoked &&
            candidate.expiresAtMs > Date.now() &&
            ((code !== null && candidate.code === code) ||
              (tokenHash !== null && candidate.tokenHash === tokenHash)),
        );
        if (!invite) {
          respond(404, { error: { code: 'NOT_FOUND', message: '邀請碼無效或已失效' } });
          return;
        }
        const guest: FakeGuest = {
          guestId: options.fixedGuestId ?? randomUUID(),
          inviteId: invite.inviteId,
          sessionId: invite.sessionId,
          orgId: invite.orgId,
          status: 'waiting_preview',
          expiresAtMs: Math.min(invite.expiresAtMs, Date.now() + 1800_000),
        };
        guests.set(guest.guestId, guest);
        respond(200, {
          guestId: guest.guestId,
          sessionId: guest.sessionId,
          orgId: guest.orgId,
          inviteId: guest.inviteId,
          expiresAtMs: guest.expiresAtMs,
          mediaPolicy: {
            canPublish: true,
            ttlSeconds: Math.max(1, Math.floor((guest.expiresAtMs - Date.now()) / 1000)),
          },
        });
        return;
      }
      case BRIDGE_FIELD_GUEST_DECISION_PATH: {
        const guest = guests.get(String(payload.guestId));
        if (!guest || guest.sessionId !== payload.sessionId) {
          respond(404, { error: { code: 'NOT_FOUND', message: '找不到外景訪客' } });
          return;
        }
        if (payload.action === 'disconnect') {
          guest.status = 'disconnected';
          respond(200, {
            guestId: guest.guestId,
            status: 'disconnected',
            decidedAt: new Date().toISOString(),
          });
          return;
        }
        if (guest.status !== 'waiting_preview' || guest.expiresAtMs <= Date.now()) {
          respond(409, { error: { code: 'GUEST_NOT_ACTIVE', message: '外景訪客連線已失效' } });
          return;
        }
        const occupied = [...guests.values()].some(
          (other) =>
            other.sessionId === guest.sessionId &&
            other.guestId !== guest.guestId &&
            other.status === 'approved_on_stage',
        );
        if (occupied) {
          respond(409, {
            error: {
              code: 'ON_STAGE_OCCUPIED',
              message: '目前已有其他外景正在大屏直播，請先切斷後再核准',
            },
          });
          return;
        }
        guest.status = 'approved_on_stage';
        respond(200, {
          guestId: guest.guestId,
          status: 'approved_on_stage',
          decidedAt: new Date().toISOString(),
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
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function lessonPayload() {
  return {
    title: '博物館實景探究',
    subject: '自然',
    gradeBand: '國中',
    ast: {
      schemaVersion: 1,
      blocks: [
        {
          id: '0193f000-0000-7000-8000-000000000061',
          type: 'presentation',
          phase: 'in_class',
          order: 0,
          title: '暴龍化石觀察',
          curriculumCodes: [],
          payload: { slides: [{ title: '博物館', markdown: '觀察化石' }] },
        },
      ],
    },
  };
}

describe('P0-1 外景訪客 platform 模式（ADR-026 P3 S2）', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const signals: Array<Record<string, unknown>> = [];
  const cleanup: Array<() => Promise<void>> = [];
  const createdOrgIds: string[] = [];

  afterAll(async () => {
    for (const run of cleanup.reverse()) await run().catch(() => undefined);
    for (const orgId of createdOrgIds) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(fieldGuestStreams).where(eq(fieldGuestStreams.orgId, orgId));
        await tx.delete(fieldGuestInvites).where(eq(fieldGuestInvites.orgId, orgId));
        await tx.delete(sessions).where(eq(sessions.orgId, orgId));
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  const JWT_PEPPER_SECRET = 'ce-local-jwt-secret-ip-pepper-32!!';

  function makeClient(url: string, timeoutMs?: number) {
    return createBridgePlatformClient({
      url,
      hmacSecret: PLATFORM_SECRET,
      // pepper 派生自僅存在於 CE 的密鑰（server.ts 傳 env.JWT_SECRET）——
      // 平台持有的 bridge HMAC 金鑰無法重現 ipHash（複審 MAJOR-1）。
      ipPepperSecret: JWT_PEPPER_SECRET,
      deploymentId: DEPLOYMENT_ID,
      timeoutMs,
    });
  }

  async function createLiveSession(app: ReturnType<typeof buildApiApp>, stamp: number) {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '外景博物館國中',
        orgSlug: `p01-plat-${stamp}`,
        email: `p01-plat-lead-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '林老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token, user } = reg.json() as { token: string; user: { id: string; orgId: string } };
    createdOrgIds.push(user.orgId);
    const lesson = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: lessonPayload(),
    });
    expect(lesson.statusCode).toBe(201);
    const session = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId: lesson.json().id, startMode: 'live' },
    });
    expect(session.statusCode).toBe(201);
    return {
      token,
      user,
      sessionId: session.json().sessionId as string,
      joinCode: session.json().joinCode as string,
    };
  }

  it('platform 全流程：建邀請→join→核准→排他 409→移除單一→撤銷；簽章全有效且契約無個資', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const app = buildApiApp({
      db,
      jwtSecret: SECRET,
      livekit: LIVEKIT,
      publishExternalSignal: async (signal) => {
        signals.push(signal as unknown as Record<string, unknown>);
      },
      bridgePlatform: makeClient(bridge.url),
    });
    cleanup.push(() => app.close());
    const lead = await createLiveSession(app, Date.now());

    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: { ttlMinutes: 30 },
    });
    expect(inviteRes.statusCode).toBe(201);
    const invite = inviteRes.json();
    expect(invite.code).toMatch(/^[0-9]{6}$/);
    expect(invite.token).toBeTruthy();

    // 平台收到正確 opaque 契約（無個資欄位）且簽章／時窗有效。
    const inviteCall = bridge.calls.find((call) => call.path === BRIDGE_FIELD_GUEST_INVITES_PATH);
    expect(inviteCall).toBeTruthy();
    expect(inviteCall!.signatureValid).toBe(true);
    expect(inviteCall!.timestampFresh).toBe(true);
    expect(inviteCall!.payload).toMatchObject({
      deploymentId: DEPLOYMENT_ID,
      orgId: lead.user.orgId,
      sessionId: lead.sessionId,
      actorUserId: lead.user.id,
      ttlMinutes: 30,
    });
    expect(JSON.stringify(inviteCall!.payload)).not.toContain('guestLabel');

    // CE mirror 落地平台 inviteId。
    const mirrorInvites = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(fieldGuestInvites)
          .where(eq(fieldGuestInvites.sessionId, lead.sessionId)),
    );
    expect(mirrorInvites).toHaveLength(1);
    expect(mirrorInvites[0]!.id).toBe(invite.id);

    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: invite.code, guestLabel: '科博館解說員' },
    });
    expect(joinRes.statusCode).toBe(200);
    const joined = joinRes.json();
    expect(joined.status).toBe('waiting_preview');
    expect(joined.livekit.canPublish).toBe(true);
    const wsClaims = decodeJwt(joined.wsToken);
    expect(wsClaims.nodeRole).toBe('field');
    expect(Number(wsClaims.exp) - Number(wsClaims.iat)).toBeLessThanOrEqual(1800);
    const admitCall = bridge.calls.find((call) => call.path === BRIDGE_FIELD_GUEST_ADMIT_PATH);
    expect(admitCall).toBeTruthy();
    expect(admitCall!.signatureValid).toBe(true);
    expect(admitCall!.payload.deploymentId).toBe(DEPLOYMENT_ID);
    expect(String(admitCall!.payload.ipHash)).toMatch(/^[0-9a-f]{64}$/);

    // mirror stream 列使用平台核發 guestId。
    const mirrorStreams = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(fieldGuestStreams)
          .where(eq(fieldGuestStreams.sessionId, lead.sessionId)),
    );
    expect(mirrorStreams).toHaveLength(1);
    expect(mirrorStreams[0]!.id).toBe(joined.guestId);
    expect(mirrorStreams[0]!.inviteId).toBe(invite.id);

    // 核准上大屏：signal 原樣發送。
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().status).toBe('approved_on_stage');
    expect(
      signals.some((signal) => {
        const fieldGuest = signal.fieldGuest as { status?: string; guestId?: string } | undefined;
        return fieldGuest?.guestId === joined.guestId && fieldGuest?.status === 'approved_on_stage';
      }),
    ).toBe(true);

    // 第二位訪客核准 → 平台排他 409，訊息對齊現行。
    const joinSecond = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { token: invite.token, guestLabel: '戶外講師' },
    });
    expect(joinSecond.statusCode).toBe(200);
    const secondGuestId = joinSecond.json().guestId as string;
    const approveSecond = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${secondGuestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveSecond.statusCode).toBe(409);
    expect(approveSecond.json().error.message).toBe(
      '目前已有其他外景正在大屏直播，請先切斷後再核准',
    );

    // 移除等候中的第二位：不影響已核准的第一位。
    const disconnectSecond = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${secondGuestId}/disconnect`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(disconnectSecond.statusCode).toBe(200);
    expect(disconnectSecond.json().status).toBe('disconnected');

    // 已中斷者再核准 → 平台 GUEST_NOT_ACTIVE 對映 409。
    const approveCut = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${secondGuestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveCut.statusCode).toBe(409);
    expect(approveCut.json().error.message).toBe('外景訪客連線已失效');

    // 撤銷邀請：mirror 同步，新 join 統一 404。
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites/${invite.id}`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(revokeRes.statusCode).toBe(200);
    expect(revokeRes.json().revokedAt).toBeTruthy();
    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: invite.code, guestLabel: '撤銷後' },
    });
    expect(afterRevoke.statusCode).toBe(404);
    expect(afterRevoke.json().error.message).toBe('邀請碼無效或已失效');

    // 所有平台呼叫簽章／時窗皆有效（未簽章、過期簽章 401 由 platform 端測試覆蓋）。
    expect(bridge.calls.every((call) => call.signatureValid && call.timestampFresh)).toBe(true);
  });

  it('平台 500／逾時 → fail-closed 503；平台 404 → 統一 404 訊息', async () => {
    const inviteFailing = await startFakeBridge({
      fail: { path: BRIDGE_FIELD_GUEST_INVITES_PATH, status: 500 },
    });
    const admitFailing = await startFakeBridge({
      fail: { path: BRIDGE_FIELD_GUEST_ADMIT_PATH, status: 500 },
    });
    const hanging = await startFakeBridge({ hangMs: 2_000 });
    const notFound = await startFakeBridge({ fail: { path: BRIDGE_FIELD_GUEST_ADMIT_PATH, status: 404 } });
    cleanup.push(inviteFailing.close, admitFailing.close, hanging.close, notFound.close);
    const failApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(inviteFailing.url, 5_000),
    });
    const admitFailApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(admitFailing.url, 5_000),
    });
    const hangApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(hanging.url, 300),
    });
    const notFoundApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(notFound.url),
    });
    cleanup.push(
      () => failApp.close(),
      () => admitFailApp.close(),
      () => hangApp.close(),
      () => notFoundApp.close(),
    );
    const lead = await createLiveSession(failApp, Date.now() + 11);

    const inviteRes = await failApp.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: {},
    });
    expect(inviteRes.statusCode).toBe(503);
    expect(inviteRes.json().error.code).toBe('SERVICE_UNAVAILABLE');

    const joinRes = await admitFailApp.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: '123456', guestLabel: '測試' },
    });
    expect(joinRes.statusCode).toBe(503);
    expect(joinRes.json().error.code).toBe('SERVICE_UNAVAILABLE');

    const hangJoin = await hangApp.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: '123456', guestLabel: '測試' },
    });
    expect(hangJoin.statusCode).toBe(503);

    // 平台 404（無效邀請）→ 統一訊息，不洩漏課堂存在性。
    const invalidJoin = await notFoundApp.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: '654321', guestLabel: '測試' },
    });
    expect(invalidJoin.statusCode).toBe(404);
    expect(invalidJoin.json().error.message).toBe('邀請碼無效或已失效');
  });

  it('CE IP 限流仍為第一道：第 16 次回 429 且不呼叫平台', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const rateApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(bridge.url),
    });
    cleanup.push(() => rateApp.close());
    for (let index = 0; index < 15; index += 1) {
      const res = await rateApp.inject({
        method: 'POST',
        url: '/api/v1/public/field-guest/join',
        payload: { code: '000002', guestLabel: '限流測試' },
      });
      expect(res.statusCode).toBe(404);
    }
    const limited = await rateApp.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: '000003', guestLabel: '限流測試' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.message).toBe('嘗試次數過多，請稍後再試');
    // CE 限流攔下第 16 次：平台 admit 只被呼叫 15 次。
    const admitCalls = bridge.calls.filter((call) => call.path === BRIDGE_FIELD_GUEST_ADMIT_PATH);
    expect(admitCalls).toHaveLength(15);
  });

  it('同 guestId 重送冪等：mirror 不重複插列 participant／stream', async () => {
    const bridge = await startFakeBridge({ fixedGuestId: randomUUID() });
    cleanup.push(bridge.close);
    const app = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(bridge.url),
    });
    cleanup.push(() => app.close());
    const lead = await createLiveSession(app, Date.now() + 22);
    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: {},
    });
    expect(inviteRes.statusCode).toBe(201);
    const invite = inviteRes.json();

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: invite.code, guestLabel: '重送測試' },
    });
    expect(first.statusCode).toBe(200);
    const guestId = first.json().guestId as string;

    // 平台重送同一 permit（同 guestId）：CE 兩次皆 200，mirror 僅一列。
    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: invite.code, guestLabel: '重送測試' },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().guestId).toBe(guestId);

    const participantRows = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.id, guestId),
              eq(sessionParticipants.sessionId, lead.sessionId),
            ),
          ),
    );
    expect(participantRows).toHaveLength(1);
    const streamRows = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(fieldGuestStreams)
          .where(
            and(eq(fieldGuestStreams.id, guestId), eq(fieldGuestStreams.sessionId, lead.sessionId)),
          ),
    );
    expect(streamRows).toHaveLength(1);
  });

  it('decision／revoke 平台 500 → CE 503 且 mirror 不變（fail-closed）', async () => {
    const working = await startFakeBridge({});
    const decisionFailing = await startFakeBridge({
      fail: { path: BRIDGE_FIELD_GUEST_DECISION_PATH, status: 500 },
    });
    const revokeFailing = await startFakeBridge({
      fail: { path: BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH, status: 500 },
    });
    cleanup.push(working.close, decisionFailing.close, revokeFailing.close);
    const setupApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(working.url),
    });
    const failDecisionApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(decisionFailing.url),
    });
    const failRevokeApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(revokeFailing.url),
    });
    cleanup.push(
      () => setupApp.close(),
      () => failDecisionApp.close(),
      () => failRevokeApp.close(),
    );
    const lead = await createLiveSession(setupApp, Date.now() + 33);
    const inviteRes = await setupApp.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: {},
    });
    const invite = inviteRes.json();
    const joined = (
      await setupApp.inject({
        method: 'POST',
        url: '/api/v1/public/field-guest/join',
        payload: { code: invite.code, guestLabel: '保全測試' },
      })
    ).json();
    const guestId = joined.guestId as string;

    // 平台 decision 500 → CE 503，mirror 維持 waiting_preview。
    const approveRes = await failDecisionApp.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${guestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveRes.statusCode).toBe(503);
    expect(approveRes.json().error.code).toBe('SERVICE_UNAVAILABLE');
    let mirror = await withTenantContext(db, { orgId: lead.user.orgId, userId: null }, (tx) =>
      tx.select().from(fieldGuestStreams).where(eq(fieldGuestStreams.id, guestId)),
    );
    expect(mirror[0]!.status).toBe('waiting_preview');

    const disconnectRes = await failDecisionApp.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${guestId}/disconnect`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(disconnectRes.statusCode).toBe(503);
    mirror = await withTenantContext(db, { orgId: lead.user.orgId, userId: null }, (tx) =>
      tx.select().from(fieldGuestStreams).where(eq(fieldGuestStreams.id, guestId)),
    );
    expect(mirror[0]!.status).toBe('waiting_preview');

    // 平台 revoke 500 → CE 503，mirror 邀請維持有效。
    const revokeRes = await failRevokeApp.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites/${invite.id}`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(revokeRes.statusCode).toBe(503);
    const mirrorInvites = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx.select().from(fieldGuestInvites).where(eq(fieldGuestInvites.id, invite.id)),
    );
    expect(mirrorInvites[0]!.revokedAt).toBeNull();
  });

  it('非主講（學生／協同）先被 CE 授權攔下：403 且不呼叫平台', async () => {
    const bridge = await startFakeBridge({});
    cleanup.push(bridge.close);
    const app = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(bridge.url),
    });
    cleanup.push(() => app.close());
    const lead = await createLiveSession(app, Date.now() + 44);
    const studentJoin = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode: lead.joinCode, displayName: '王小明' },
    });
    const studentToken = studentJoin.json().wsToken as string;
    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {},
    });
    expect(forbidden.statusCode).toBe(403);
    const approveForbidden = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${randomUUID()}/approve`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(approveForbidden.statusCode).toBe(403);
    const revokeForbidden = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites/${randomUUID()}`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(revokeForbidden.statusCode).toBe(403);
    // 授權先於任何平台呼叫：fake 完全不應收到請求。
    expect(bridge.calls).toHaveLength(0);
  });

  it('MAJOR-1：ipHash pepper 僅 CE 可重現——bridge HMAC 金鑰算出的 hash 不同', () => {
    const fromCeSecret = hashFieldGuestIp('203.0.113.7', JWT_PEPPER_SECRET);
    expect(fromCeSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(hashFieldGuestIp('203.0.113.7', JWT_PEPPER_SECRET)).toBe(fromCeSecret);
    // 平台持有的 BRIDGE_PLATFORM_HMAC_SECRET 無法重現 CE 送出的 ipHash。
    expect(hashFieldGuestIp('203.0.113.7', PLATFORM_SECRET)).not.toBe(fromCeSecret);
  });

  it('MINOR-7：平台 revoke 404（模式切換前的本地舊邀請）→ CE 視同撤銷並同步 mirror', async () => {
    const working = await startFakeBridge({});
    const revoke404 = await startFakeBridge({
      fail: { path: BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH, status: 404 },
    });
    cleanup.push(working.close, revoke404.close);
    const setupApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(working.url),
    });
    const revokeApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      bridgePlatform: makeClient(revoke404.url),
    });
    cleanup.push(() => setupApp.close(), () => revokeApp.close());
    const lead = await createLiveSession(setupApp, Date.now() + 55);
    const invite = (
      await setupApp.inject({
        method: 'POST',
        url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
        headers: { authorization: `Bearer ${lead.token}` },
        payload: {},
      })
    ).json();
    const res = await revokeApp.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites/${invite.id}`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().revokedAt).toBeTruthy();
    const mirror = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) => tx.select().from(fieldGuestInvites).where(eq(fieldGuestInvites.id, invite.id)),
    );
    expect(mirror[0]!.revokedAt).not.toBeNull();
  });
});
