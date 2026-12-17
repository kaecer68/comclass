import { afterAll, describe, expect, it } from 'vitest';
import { jwtVerify } from 'jose';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb, sessionClassGroups, withTenantContext } from '@comclass/db';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M8.5-C API：班班相聯邀請、跨校加入、上限與退出', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function registerOrg(label: string) {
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
    return res.json() as { token: string; user: { id: string; orgId: string; role: string } };
  }

  async function hostSession(hostToken: string) {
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

  it('creates invite, joins cross-school, enforces max classes, leaves and revokes', async () => {
    const host = await registerOrg('host');
    const guest = await registerOrg('guest');
    const third = await registerOrg('third');
    const { sessionId } = await hostSession(host.token);

    const invite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: { allowedScope: 'both', maxClasses: 2, expiresInMinutes: 30 },
    });
    expect(invite.statusCode).toBe(201);
    const inviteBody = invite.json();
    expect(inviteBody.invite.inviteCode.length).toBeGreaterThanOrEqual(6);

    const before = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json().bridgeActive).toBe(false);
    expect(before.json().classGroups.length).toBe(1);
    expect(before.json().classGroups[0].isOriginHost).toBe(true);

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
    const claims = await jwtVerify(
      joinedBody.wsToken,
      new TextEncoder().encode(SECRET),
    );
    expect(claims.payload.classGroupId).toBe(joinedBody.classGroupId);
    expect(claims.payload.memberOrgId).toBe(guest.user.orgId);
    expect(claims.payload.nodeRole).toBe('co_teacher');

    const afterJoin = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(afterJoin.statusCode).toBe(200);
    expect(afterJoin.json().bridgeActive).toBe(true);
    expect(afterJoin.json().classGroups.length).toBe(2);
    expect(afterJoin.json().classGroups.find((g: { classGroupId: string }) => g.classGroupId === joinedBody.classGroupId).scope).toBe('cross_school');

    const overLimit = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${third.token}` },
      payload: { inviteCode: inviteBody.invite.inviteCode, classLabel: '第三班' },
    });
    expect(overLimit.statusCode).toBe(409);

    const forbiddenHost = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${guest.token}` },
      payload: {},
    });
    expect(forbiddenHost.statusCode).toBe(404);

    const leave = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/leave`,
      headers: { authorization: `Bearer ${joinedBody.wsToken}` },
      payload: {},
    });
    expect(leave.statusCode).toBe(200);
    expect(leave.json().bridgeActive).toBe(false);
    expect(leave.json().classGroupId).toBe(joinedBody.classGroupId);

    const afterLeave = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(afterLeave.json().classGroups.length).toBe(1);
    expect(afterLeave.json().classGroups[0].isCurrentLead).toBe(true);

    const revoked = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${sessionId}/bridge/invites/${inviteBody.invite.inviteId}`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(revoked.statusCode).toBe(200);
    const joinRevoked = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode: inviteBody.invite.inviteCode, classLabel: '重新加入' },
    });
    expect(joinRevoked.statusCode).toBe(409);
  });

  it('P0-1：移交主講後 B 班離開與 origin 解散都不撞唯一索引，DB 僅 origin 為主講', async () => {
    const host = await registerOrg('p01host');
    const guest = await registerOrg('p01guest');
    const third = await registerOrg('p01third');
    const { sessionId } = await hostSession(host.token);
    const invite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
    });
    expect(invite.statusCode).toBe(201);
    const inviteCode = invite.json().invite.inviteCode as string;
    const joined = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode, classLabel: 'P0-1 B 班' },
    });
    expect(joined.statusCode).toBe(201);
    const joinedBody = joined.json() as { classGroupId: string; wsToken: string };

    await withTenantContext(db, { orgId: host.user.orgId, userId: null }, async (tx) => {
      const rows = await tx
        .select()
        .from(sessionClassGroups)
        .where(eq(sessionClassGroups.sessionId, sessionId));
      const origin = rows.find((row) => row.roleInBridge === 'origin_host');
      expect(origin).toBeTruthy();
      await tx
        .update(sessionClassGroups)
        .set({ isCurrentLead: false })
        .where(eq(sessionClassGroups.sessionId, sessionId));
      await tx
        .update(sessionClassGroups)
        .set({ isCurrentLead: true })
        .where(eq(sessionClassGroups.id, joinedBody.classGroupId));
    });

    const leaveB = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/leave`,
      headers: { authorization: `Bearer ${joinedBody.wsToken}` },
      payload: {},
    });
    expect(leaveB.statusCode).toBe(200);

    const rowsAfterB = await withTenantContext(
      db,
      { orgId: host.user.orgId, userId: null },
      async (tx) =>
        tx
          .select()
          .from(sessionClassGroups)
          .where(eq(sessionClassGroups.sessionId, sessionId)),
    );
    const originRow = rowsAfterB.find((row) => row.roleInBridge === 'origin_host')!;
    const bRow = rowsAfterB.find((row) => row.id === joinedBody.classGroupId)!;
    expect(originRow.leftAt).toBeNull();
    expect(originRow.isCurrentLead).toBe(true);
    expect(bRow.leftAt).not.toBeNull();
    expect(bRow.isCurrentLead).toBe(false);

    // 再次加入並移交給第三班，由 origin host 直接解散聯網，也不得 500。
    const joinedThird = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${third.token}` },
      payload: { inviteCode, classLabel: 'P0-1 C 班' },
    });
    expect(joinedThird.statusCode).toBe(201);
    const thirdGroupId = joinedThird.json().classGroupId as string;
    await withTenantContext(db, { orgId: host.user.orgId, userId: null }, async (tx) => {
      await tx
        .update(sessionClassGroups)
        .set({ isCurrentLead: false })
        .where(eq(sessionClassGroups.sessionId, sessionId));
      await tx
        .update(sessionClassGroups)
        .set({ isCurrentLead: true })
        .where(eq(sessionClassGroups.id, thirdGroupId));
    });
    const dissolve = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/leave`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: {},
    });
    expect(dissolve.statusCode).toBe(200);
    const rowsAfterDissolve = await withTenantContext(
      db,
      { orgId: host.user.orgId, userId: null },
      async (tx) =>
        tx
          .select()
          .from(sessionClassGroups)
          .where(eq(sessionClassGroups.sessionId, sessionId)),
    );
    const activeAfter = rowsAfterDissolve.filter((row) => row.leftAt === null);
    expect(activeAfter.map((row) => row.id)).toEqual([originRow.id]);
    expect(activeAfter[0]?.isCurrentLead).toBe(true);
    expect(rowsAfterDissolve.find((row) => row.id === thirdGroupId)?.isCurrentLead).toBe(false);
  });

  it('P0-2：邀請碼僅 host/lead/admin 可見；非場次教師不能看狀態或解散 origin', async () => {
    const host = await registerOrg('p02host');
    const guest = await registerOrg('p02guest');
    const { sessionId } = await hostSession(host.token);
    const invite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
    });
    expect(invite.statusCode).toBe(201);
    const inviteCode = invite.json().invite.inviteCode as string;
    const joined = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode, classLabel: 'P0-2 跨校班' },
    });
    expect(joined.statusCode).toBe(201);
    const joinedBody = joined.json() as { classGroupId: string; wsToken: string };

    const hostState = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${host.token}` },
    });
    expect(hostState.statusCode).toBe(200);
    expect(hostState.json().invites.length).toBeGreaterThan(0);
    const originGroupId = hostState
      .json()
      .classGroups.find((group: { isOriginHost: boolean }) => group.isOriginHost).classGroupId as string;

    const coState = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${joinedBody.wsToken}` },
    });
    expect(coState.statusCode).toBe(200);
    expect(coState.json().invites).toEqual([]);
    expect(JSON.stringify(coState.json())).not.toContain(inviteCode);

    const guestUserState = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${guest.token}` },
    });
    expect(guestUserState.statusCode).toBe(403);

    const guestLeaveOrigin = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/leave`,
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { classGroupId: originGroupId },
    });
    expect(guestLeaveOrigin.statusCode).toBe(403);

    // 同校非主講教師（非場次 host/lead/admin）不可查看或解散。
    const teacherEmail = `p02same-${Date.now()}@edu.tw`;
    const createTeacher = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      headers: { authorization: `Bearer ${host.token}` },
      payload: {
        email: teacherEmail,
        displayName: '同校其他老師',
        role: 'teacher',
        password: 'Teacher123!',
      },
    });
    expect(createTeacher.statusCode).toBe(201);
    const teacherLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: teacherEmail, password: 'Teacher123!' },
    });
    const teacherToken = teacherLogin.json().token as string;
    const sameSchoolGet = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/bridge`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(sameSchoolGet.statusCode).toBe(403);
    const sameSchoolDissolve = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/leave`,
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { classGroupId: originGroupId },
    });
    expect(sameSchoolDissolve.statusCode).toBe(403);
  });

  it('P0-3：跨校加入偽造他人 courseId 被拒，未帶課程時寫入 null', async () => {
    const host = await registerOrg('p03host');
    const guest = await registerOrg('p03guest');
    const { sessionId } = await hostSession(host.token);
    const hostCourse = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${host.token}` },
      payload: {
        name: '主校課程',
        subject: '自然',
        gradeBand: '國中',
        academicTerm: '115上',
      },
    });
    expect(hostCourse.statusCode).toBe(201);
    const hostCourseId = hostCourse.json().id as string;
    const invite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/bridge/invites`,
      headers: { authorization: `Bearer ${host.token}` },
      payload: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 30 },
    });
    const inviteCode = invite.json().invite.inviteCode as string;

    const forged = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode, classLabel: '偽造課程班', courseId: hostCourseId },
    });
    expect(forged.statusCode).toBe(403);

    const withoutCourse = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/bridge/join',
      headers: { authorization: `Bearer ${guest.token}` },
      payload: { inviteCode, classLabel: '未帶課程班' },
    });
    expect(withoutCourse.statusCode).toBe(201);
    const withoutCourseId = withoutCourse.json().classGroupId as string;
    const rows = await withTenantContext(
      db,
      { orgId: host.user.orgId, userId: null },
      async (tx) =>
        tx
          .select()
          .from(sessionClassGroups)
          .where(eq(sessionClassGroups.sessionId, sessionId)),
    );
    expect(rows.find((row) => row.id === withoutCourseId)?.courseId).toBeNull();
  });
});
