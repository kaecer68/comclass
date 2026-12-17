import { afterAll, describe, expect, it } from 'vitest';
import { jwtVerify } from 'jose';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';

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
});
