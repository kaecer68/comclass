import { describe, expect, it, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb, users, withTenantContext } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M3.5 /auth/me, courses, enrollments, and parent authorization boundaries', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('enforces role boundaries on course management and hides unapproved parent links', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '示範中學',
        orgSlug: `demo-m35-${stamp}`,
        email: `admin-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '教務主任',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token: adminToken, user: adminUser } = reg.json();
    const [stu] = await withTenantContext(
      db,
      { orgId: adminUser.orgId, userId: adminUser.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: adminUser.orgId,
              email: `stu-${stamp}@edu.tw`,
              displayName: '林同學',
              role: 'student',
            },
          ])
          .returning(),
    );
    const [par] = await withTenantContext(
      db,
      { orgId: adminUser.orgId, userId: adminUser.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: adminUser.orgId,
              email: `par-${stamp}@edu.tw`,
              displayName: '林媽媽',
              role: 'parent',
            },
          ])
          .returning(),
    );

    const stuToken = await signToken(
      { sub: stu!.id, orgId: adminUser.orgId, role: 'student' },
      SECRET,
    );
    const parToken = await signToken(
      { sub: par!.id, orgId: adminUser.orgId, role: 'parent' },
      SECRET,
    );

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.role).toBe('student');

    const stuCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: { name: '非法班', subject: '數學', gradeBand: '國中', academicTerm: '115上' },
    });
    expect(stuCreate.statusCode).toBe(403);

    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: '八年二班', subject: '自然', gradeBand: '國中', academicTerm: '115上' },
    });
    expect(cRes.statusCode).toBe(201);
    const { id: courseId, enrollCode } = cRes.json();

    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: { enrollCode },
    });
    expect(enrollRes.statusCode).toBe(200);
    expect(enrollRes.json().id).toBe(courseId);

    const linkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { parentUserId: par!.id, studentUserId: stu!.id },
    });
    expect(linkRes.statusCode).toBe(201);
    expect(linkRes.json().status).toBe('pending');

    const beforeApprove = await app.inject({
      method: 'GET',
      url: '/api/v1/parent/overview',
      headers: { authorization: `Bearer ${parToken}` },
    });
    expect(beforeApprove.statusCode).toBe(200);
    expect(beforeApprove.json().children).toHaveLength(0);
  });
});
