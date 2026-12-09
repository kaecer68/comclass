import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createDb, auditLogs, users, withTenantContext } from '@comclass/db';
import { buildApiApp } from '../app.js';

describe('tenant administration overview and role changes', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const app = buildApiApp({ db, jwtSecret: 'test-secret-must-be-at-least-32-chars!!' });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('guards the admin overview and applies role changes inside the tenant', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '行政測試學校',
        orgSlug: `admin-${stamp}`,
        email: `admin-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '行政老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const orgId = reg.json().user.orgId as string;
    const adminId = reg.json().user.id as string;

    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { authorization: `Bearer ${reg.json().token}` },
    });
    expect(denied.statusCode).toBe(403);

    await withTenantContext(db, { orgId, userId: adminId }, async (tx) => {
      await tx.update(users).set({ role: 'org_admin' }).where(eq(users.id, adminId));
    });
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `admin-${stamp}@edu.tw`, password: 'Password123!' },
    });
    expect(login.statusCode).toBe(200);
    const adminToken = login.json().token as string;

    const targetId = randomUUID();
    await withTenantContext(db, { orgId, userId: adminId }, async (tx) => {
      await tx.insert(users).values({
        id: targetId,
        orgId,
        email: `student-${stamp}@edu.tw`,
        displayName: '待調整學生',
        role: 'student',
      });
    });

    const overview = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().viewerRole).toBe('org_admin');
    expect(overview.json().users.some((user: { id: string }) => user.id === targetId)).toBe(true);

    const changed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${targetId}/role`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { role: 'teacher' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().role).toBe('teacher');

    const auditRows = await withTenantContext(db, { orgId, userId: adminId }, async (tx) =>
      tx
        .select({ action: auditLogs.action, targetId: auditLogs.targetId })
        .from(auditLogs)
        .where(and(eq(auditLogs.action, 'user.role_changed'), eq(auditLogs.targetId, targetId))),
    );
    expect(auditRows).toHaveLength(1);

    const self = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${adminId}/role`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { role: 'teacher' },
    });
    expect(self.statusCode).toBe(400);

    const orgsDenied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/orgs',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(orgsDenied.statusCode).toBe(403);

    await withTenantContext(db, { orgId, userId: adminId }, async (tx) => {
      await tx.update(users).set({ role: 'super_admin' }).where(eq(users.id, adminId));
    });
    const superLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `admin-${stamp}@edu.tw`, password: 'Password123!' },
    });
    const orgs = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/orgs',
      headers: { authorization: `Bearer ${superLogin.json().token}` },
    });
    expect(orgs.statusCode).toBe(200);
    expect(orgs.json().orgs.some((org: { id: string }) => org.id === orgId)).toBe(true);
  });
});
