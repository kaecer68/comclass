import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { decodeJwt } from 'jose';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  createDb,
  fieldGuestInvites,
  fieldGuestStreams,
  organizations,
  sessions,
  withTenantContext,
} from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const LIVEKIT = {
  url: 'wss://livekit.test',
  apiKey: 'lk-test-key',
  apiSecret: 'lk-test-secret-must-be-long-enough-32',
};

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

async function createLiveSession(
  app: ReturnType<typeof buildApiApp>,
  stamp: number,
  createdOrgIds: string[],
) {
  const reg = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: {
      orgName: '外景博物館國中',
      orgSlug: `p01-guest-${stamp}`,
      email: `p01-lead-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '林老師',
    },
  });
  expect(reg.statusCode).toBe(201);
  const { token, user } = reg.json() as {
    token: string;
    user: { id: string; orgId: string };
  };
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

describe('P0-1 外景訪客即時直播 API', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const signals: Array<Record<string, unknown>> = [];
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    livekit: LIVEKIT,
    publishExternalSignal: async (signal) => {
      signals.push(signal as unknown as Record<string, unknown>);
    },
  });

  const createdOrgIds: string[] = [];

  afterAll(async () => {
    await app.close();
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

  it('主講產生邀請、公開入房等待核准、核准上大屏、移除單一連線不影響他人與邀請', async () => {
    const stamp = Date.now();
    const lead = await createLiveSession(app, stamp, createdOrgIds);

    // 非主講不可產生邀請（學生／協同教師／他校教師）
    const studentJoin = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode: lead.joinCode, displayName: '王小明' },
    });
    expect(studentJoin.statusCode).toBe(200);
    const studentToken = studentJoin.json().wsToken as string;
    const studentInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${studentToken}` },
      payload: {},
    });
    expect(studentInvite.statusCode).toBe(403);

    const coTeacherToken = await signToken(
      { sub: randomUUID(), orgId: lead.user.orgId, role: 'teacher' },
      SECRET,
    );
    const coInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${coTeacherToken}` },
      payload: {},
    });
    expect(coInvite.statusCode).toBe(403);

    const otherTeacherToken = await signToken(
      { sub: randomUUID(), orgId: randomUUID(), role: 'teacher' },
      SECRET,
    );
    const otherInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${otherTeacherToken}` },
      payload: {},
    });
    expect([403, 404]).toContain(otherInvite.statusCode);

    const inviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: {},
    });
    expect(inviteRes.statusCode).toBe(201);
    const invite = inviteRes.json();
    expect(invite.code).toMatch(/^[0-9]{6}$/);
    expect(invite.token).toBeTruthy();
    expect(invite.invitePath).toContain('/field-guest?token=');
    const ttlMs = new Date(invite.expiresAt).getTime() - Date.now();
    expect(ttlMs).toBeLessThanOrEqual(30 * 60 * 1000 + 1000);
    expect(ttlMs).toBeGreaterThan(29 * 60 * 1000);

    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: invite.code, guestLabel: '科博館解說員' },
    });
    expect(joinRes.statusCode).toBe(200);
    const joined = joinRes.json();
    expect(joined.status).toBe('waiting_preview');
    expect(joined.guestId).toBeTruthy();
    expect(joined.livekit.canPublish).toBe(true);
    expect(joined.livekit.roomName).toBe(`comclass-${lead.sessionId}`);
    const wsClaims = decodeJwt(joined.wsToken);
    expect(wsClaims.nodeRole).toBe('field');
    expect(wsClaims.sessionId).toBe(lead.sessionId);
    expect(Number(wsClaims.exp) - Number(wsClaims.iat)).toBeLessThanOrEqual(1800);
    const lkClaims = decodeJwt(joined.livekit.token) as {
      exp?: number;
      iat?: number;
      video?: { room?: string; canPublish?: boolean; canPublishData?: boolean };
    };
    expect(Number(lkClaims.exp) - Number(lkClaims.iat)).toBeLessThanOrEqual(1800);
    expect(lkClaims.video?.room).toBe(`comclass-${lead.sessionId}`);
    expect(lkClaims.video?.canPublish).toBe(true);
    expect(lkClaims.video?.canPublishData).toBe(false);

    const stateRes = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(stateRes.statusCode).toBe(200);
    expect(stateRes.json().invites).toHaveLength(1);
    expect(stateRes.json().guests[0].status).toBe('waiting_preview');
    expect(signals.some((signal) => {
      const fieldGuest = signal.fieldGuest as { status?: string; guestId?: string } | undefined;
      return fieldGuest?.guestId === joined.guestId && fieldGuest?.status === 'waiting_preview';
    })).toBe(true);

    // 非主講不可核准
    const studentApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/approve`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentApprove.statusCode).toBe(403);
    const coApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/approve`,
      headers: { authorization: `Bearer ${coTeacherToken}` },
    });
    expect(coApprove.statusCode).toBe(403);

    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().status).toBe('approved_on_stage');
    expect(signals.some((signal) => {
      const fieldGuest = signal.fieldGuest as { status?: string; guestId?: string } | undefined;
      return fieldGuest?.guestId === joined.guestId && fieldGuest?.status === 'approved_on_stage';
    })).toBe(true);

    // 同時只允許一位 approved_on_stage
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

    // 非主講不可移除外景連線
    const studentDisconnect = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/disconnect`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentDisconnect.statusCode).toBe(403);

    // 移除等候中的 guest B：不得影響已核准的 guest A 與有效邀請碼
    const disconnectSecond = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${secondGuestId}/disconnect`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(disconnectSecond.statusCode).toBe(200);
    expect(disconnectSecond.json().status).toBe('disconnected');
    const stateAfterSecond = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(stateAfterSecond.json().invites).toHaveLength(1);
    expect(stateAfterSecond.json().invites[0].revokedAt).toBeNull();
    expect(
      stateAfterSecond
        .json()
        .guests.some(
          (guest: { guestId: string; status: string }) =>
            guest.guestId === joined.guestId && guest.status === 'approved_on_stage',
        ),
    ).toBe(true);
    expect(
      stateAfterSecond
        .json()
        .guests.some((guest: { guestId: string }) => guest.guestId === secondGuestId),
    ).toBe(false);

    // 移除大屏直播中的 guest A：僅中斷單一 guest A，不撤銷邀請碼
    const disconnectRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/disconnect`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(disconnectRes.statusCode).toBe(200);
    expect(disconnectRes.json().status).toBe('disconnected');
    expect(signals.some((signal) => {
      const fieldGuest = signal.fieldGuest as { status?: string; guestId?: string } | undefined;
      return fieldGuest?.guestId === joined.guestId && fieldGuest?.status === 'disconnected';
    })).toBe(true);

    const approveAfterCut = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${joined.guestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveAfterCut.statusCode).toBe(409);

    // 既有有效邀請碼仍可使用（可再邀請新訪客）
    const stateAfterRemove = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(stateAfterRemove.json().invites).toHaveLength(1);
    expect(stateAfterRemove.json().invites[0].revokedAt).toBeNull();
    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: invite.code, guestLabel: '新加入解說員' },
    });
    expect(reuse.statusCode).toBe(200);
    expect(reuse.json().status).toBe('waiting_preview');

    const streamRows = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(fieldGuestStreams)
          .where(eq(fieldGuestStreams.sessionId, lead.sessionId)),
    );
    const byId = new Map(streamRows.map((row) => [row.id, row]));
    expect(byId.get(joined.guestId)?.status).toBe('disconnected');
    expect(byId.get(secondGuestId)?.status).toBe('disconnected');
    expect(byId.get(reuse.json().guestId)?.status).toBe('waiting_preview');
  });

  it('無效／過期／撤銷／已下課邀請碼一律拒絕且訊息統一', async () => {
    const stamp = Date.now() + 1000;
    const lead = await createLiveSession(app, stamp, createdOrgIds);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: '000001', guestLabel: '測試' },
    });
    expect(invalid.statusCode).toBe(404);
    expect(invalid.json().error.message).toBe('邀請碼無效或已失效');

    // 過期
    const expiredInviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: { ttlMinutes: 1 },
    });
    const expiredInvite = expiredInviteRes.json();
    await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .update(fieldGuestInvites)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(fieldGuestInvites.id, expiredInvite.id)),
    );
    const expired = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: expiredInvite.code, guestLabel: '測試' },
    });
    expect(expired.statusCode).toBe(404);
    expect(expired.json().error.message).toBe('邀請碼無效或已失效');

    // 撤銷
    const revokeInviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: {},
    });
    const revokeInvite = revokeInviteRes.json();
    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites/${revokeInvite.id}`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(revoked.statusCode).toBe(200);
    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { token: revokeInvite.token, guestLabel: '測試' },
    });
    expect(afterRevoke.statusCode).toBe(404);
    expect(afterRevoke.json().error.message).toBe('邀請碼無效或已失效');

    // 已下課：只撤銷未使用的邀請；已連線者不強制中斷，但新加入一律拒絕
    const endInviteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/invites`,
      headers: { authorization: `Bearer ${lead.token}` },
      payload: {},
    });
    const endInvite = endInviteRes.json();
    const activeJoin = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: endInvite.code, guestLabel: '下課測試' },
    });
    expect(activeJoin.statusCode).toBe(200);
    const activeGuestId = activeJoin.json().guestId as string;
    const approveActive = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/field-guest/${activeGuestId}/approve`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(approveActive.statusCode).toBe(200);
    const unusedInviteId = randomUUID();
    // 手動插入的未使用邀請碼走 030000–059999，避開路由產生碼（100000–999999）與累積測試資料。
    const unusedCode = String(30000 + Math.floor(Math.random() * 30000)).padStart(6, '0');
    await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx.insert(fieldGuestInvites).values({
          id: unusedInviteId,
          orgId: lead.user.orgId,
          sessionId: lead.sessionId,
          code: unusedCode,
          tokenHash: `unused-${randomUUID()}`,
          createdBy: lead.user.id,
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        }),
    );
    const endRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${lead.sessionId}/end`,
      headers: { authorization: `Bearer ${lead.token}` },
    });
    expect(endRes.statusCode).toBe(200);
    const afterEnd = await app.inject({
      method: 'POST',
      url: '/api/v1/public/field-guest/join',
      payload: { code: endInvite.code, guestLabel: '下課後' },
    });
    expect(afterEnd.statusCode).toBe(404);
    expect(afterEnd.json().error.message).toBe('邀請碼無效或已失效');
    const endedStream = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(fieldGuestStreams)
          .where(eq(fieldGuestStreams.id, activeGuestId)),
    );
    expect(endedStream[0]?.status).toBe('approved_on_stage');
    const inviteRows = await withTenantContext(
      db,
      { orgId: lead.user.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(fieldGuestInvites)
          .where(eq(fieldGuestInvites.sessionId, lead.sessionId)),
    );
    const byInvite = new Map(inviteRows.map((row) => [row.id, row]));
    expect(byInvite.get(unusedInviteId)?.revokedAt).not.toBeNull();
    expect(byInvite.get(endInvite.id)?.revokedAt).toBeNull();
  });

  it('公開入房端點單 IP 每分鐘 15 次，第 16 次回 429', async () => {
    const rateApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      livekit: null,
      publishExternalSignal: async () => undefined,
    });
    try {
      for (let index = 0; index < 15; index += 1) {
        const res = await rateApp.inject({
          method: 'POST',
          url: '/api/v1/public/field-guest/join',
          payload: { code: '000002', guestLabel: '限流測試' },
        });
        expect(res.statusCode).not.toBe(429);
      }
      const limited = await rateApp.inject({
        method: 'POST',
        url: '/api/v1/public/field-guest/join',
        payload: { code: '000003', guestLabel: '限流測試' },
      });
      expect(limited.statusCode).toBe(429);
    } finally {
      await rateApp.close();
    }
  });
});
