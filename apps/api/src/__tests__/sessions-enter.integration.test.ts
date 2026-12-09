import { describe, expect, it, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb, users, withTenantContext } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M3.5 sessions list, course binding, and authenticated enter', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('allows enrolled student to list pre_class session and enter without 6-char joinCode, while blocking unenrolled student', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '翻轉高中',
        orgSlug: `flip-${stamp}`,
        email: `t-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '黃老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token: teacherToken, user: teacher } = reg.json();
    const inserted = await withTenantContext(
      db,
      { orgId: teacher.orgId, userId: teacher.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: teacher.orgId,
              email: `in-${stamp}@edu.tw`,
              displayName: '班內生',
              role: 'student',
            },
            {
              orgId: teacher.orgId,
              email: `out-${stamp}@edu.tw`,
              displayName: '班外生',
              role: 'student',
            },
          ])
          .returning(),
    );
    const stuIn = inserted[0]!;
    const stuOut = inserted[1]!;
    const inToken = await signToken(
      { sub: stuIn.id, orgId: teacher.orgId, role: 'student' },
      SECRET,
    );
    const outToken = await signToken(
      { sub: stuOut.id, orgId: teacher.orgId, role: 'student' },
      SECRET,
    );

    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { name: '高一忠班', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(cRes.statusCode).toBe(201);
    const course = cRes.json();
    const enroll = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: { authorization: `Bearer ${inToken}` },
      payload: { enrollCode: course.enrollCode },
    });
    expect(enroll.statusCode).toBe(200);

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: {
        title: '牛頓定律',
        subject: '物理',
        gradeBand: '高中',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000031',
              type: 'presentation',
              phase: 'pre_class',
              order: 0,
              title: '預習簡報',
              curriculumCodes: [],
              payload: { slides: [{ title: '慣性', markdown: '閱讀' }] },
            },
          ],
        },
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    const sessRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { lessonId: lessonRes.json().id, courseId: course.id, startMode: 'pre_class' },
    });
    expect(sessRes.statusCode).toBe(201);
    const { sessionId } = sessRes.json();

    const listIn = await app.inject({
      method: 'GET',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${inToken}` },
    });
    expect(listIn.statusCode).toBe(200);
    expect(listIn.json().some((s: { id: string }) => s.id === sessionId)).toBe(true);

    const enterIn = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/enter`,
      headers: { authorization: `Bearer ${inToken}` },
    });
    expect(enterIn.statusCode).toBe(200);
    expect(enterIn.json().nodeRole).toBe('student');

    const enterOut = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/enter`,
      headers: { authorization: `Bearer ${outToken}` },
    });
    expect(enterOut.statusCode).toBe(403);
  });
});
