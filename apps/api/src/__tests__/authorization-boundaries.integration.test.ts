import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from '@comclass/db';
import { buildApiApp } from '../app.js';

const JWT_SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('role and session authorization boundaries', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: JWT_SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('blocks student and projector tokens from teacher REST APIs and cross-session reads', async () => {
    const stamp = Date.now();
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `授權邊界 ${stamp}`,
        orgSlug: `authz-${stamp}`,
        email: `authz-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '授權老師',
      },
    });
    expect(register.statusCode).toBe(201);
    const teacherToken = register.json().token as string;

    const lesson = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: {
        title: '授權測試教案',
        subject: '測試',
        gradeBand: '國中',
        ast: { schemaVersion: 1, blocks: [] },
      },
    });
    expect(lesson.statusCode).toBe(201);
    const lessonId = lesson.json().id as string;

    const session = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { lessonId },
    });
    expect(session.statusCode).toBe(201);
    const sessionBody = session.json();

    const join = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: {
        joinCode: sessionBody.joinCode,
        displayName: '學生',
        inPhysicalRoom: true,
      },
    });
    expect(join.statusCode).toBe(200);
    const studentToken = join.json().wsToken as string;

    const pair = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/pair-projector',
      payload: { pairingCode: sessionBody.pairingCode },
    });
    expect(pair.statusCode).toBe(200);
    const projectorToken = pair.json().wsToken as string;

    for (const [method, url, payload] of [
      ['GET', '/api/v1/lessons', undefined],
      ['GET', `/api/v1/lessons/${lessonId}`, undefined],
      ['POST', '/api/v1/lessons', { title: '越權教案', subject: '測試', gradeBand: '國中', ast: { schemaVersion: 1, blocks: [] } }],
      ['POST', '/api/v1/sessions', { lessonId }],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${studentToken}` },
        ...(payload === undefined ? {} : { payload }),
      });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
    }

    const projectorLessons = await app.inject({
      method: 'GET',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${projectorToken}` },
    });
    expect(projectorLessons.statusCode).toBe(403);

    const projectorModeration = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${randomUUID()}/moderation`,
      headers: { authorization: `Bearer ${projectorToken}` },
      payload: { decision: 'approved' },
    });
    expect(projectorModeration.statusCode).toBe(403);

    const otherGroups = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${randomUUID()}/groups`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(otherGroups.statusCode).toBe(403);

    const ownGroups = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionBody.sessionId}/groups`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(ownGroups.statusCode).toBe(200);
  });
});
