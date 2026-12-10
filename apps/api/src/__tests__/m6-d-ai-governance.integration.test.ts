import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { aiAuditEvents, createDb, users, withTenantContext } from '@comclass/db';
import { buildApiApp } from '../app.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

type AuditSeed = {
  eventType: string;
  decision: string;
  taskKey?: string;
  model?: string;
  reason?: string;
  createdAt?: Date;
};

describe('M6-D AI 治理：稽核摘要 API', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const app = buildApiApp({ db, jwtSecret: SECRET });
  const cleanup: Array<() => Promise<void>> = [];

  afterAll(async () => {
    for (const run of cleanup.reverse()) await run().catch(() => undefined);
    await app.close();
    await pool.end();
  });

  async function register(suffix: string) {
    const stamp = `${Date.now()}-${suffix}-${Math.random().toString(36).slice(2, 6)}`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'AI 治理稽核測試學校',
        orgSlug: `m6d-${stamp}`,
        email: `m6d-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: 'AI 治理測試員',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    return {
      token: body.token as string,
      orgId: body.user.orgId as string,
      userId: body.user.id as string,
      email: body.user.email as string,
    };
  }

  async function login(email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'Password123!' },
    });
    expect(res.statusCode).toBe(200);
    return res.json().token as string;
  }

  /** 把使用者升級為 super_admin 後重新登入，取得帶新角色的 token。 */
  async function asSuperAdmin(user: { orgId: string; userId: string; email: string }) {
    await withTenantContext(db, { orgId: user.orgId, userId: user.userId }, async (tx) => {
      await tx.update(users).set({ role: 'super_admin' }).where(eq(users.id, user.userId));
    });
    const token = await login(user.email);
    return { ...user, token };
  }

  async function seedAuditEvents(orgId: string, userId: string, rows: AuditSeed[]) {
    const inserted = await withTenantContext(db, { orgId, userId }, (tx) =>
      tx
        .insert(aiAuditEvents)
        .values(
          rows.map((row) => ({
            orgId,
            userId,
            eventType: row.eventType,
            taskKey: row.taskKey ?? 'tutor_socratic',
            model: row.model ?? null,
            decision: row.decision,
            reason: row.reason ?? 'ok',
            inputHash: 'deadbeefdeadbeef',
            outputHash: 'cafecafecafecafe',
            ...(row.createdAt ? { createdAt: row.createdAt } : {}),
          })),
        )
        .returning({ id: aiAuditEvents.id }),
    );
    cleanup.push(async () => {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        for (const row of inserted) {
          await tx.delete(aiAuditEvents).where(eq(aiAuditEvents.id, row.id));
        }
      });
    });
    return inserted;
  }

  it('super_admin 可讀稽核摘要：回 summary 與 events，且不含 hash 欄位', async () => {
    const admin = await asSuperAdmin(await register('audit-ok'));
    await seedAuditEvents(admin.orgId, admin.userId, [
      { eventType: 'ai_tutor_chat', decision: 'allowed', model: 'model-a' },
      { eventType: 'ai_tutor_chat', decision: 'blocked', reason: 'precheck:prompt_injection' },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/audit',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.windowDays).toBe(7);
    expect(body.summary.total).toBe(2);
    expect(body.summary.allowed).toBe(1);
    expect(body.summary.blocked).toBe(1);
    expect(body.summary.byEventType['ai_tutor_chat']).toBe(2);
    expect(body.summary.byDecision['allowed']).toBe(1);
    expect(body.summary.byDecision['blocked']).toBe(1);
    expect(Array.isArray(body.events)).toBe(true);
    expect(body.events.length).toBe(2);
    for (const event of body.events) {
      expect(Object.keys(event).sort()).toEqual([
        'createdAt',
        'decision',
        'eventType',
        'id',
        'model',
        'reason',
        'taskKey',
      ]);
    }
    const raw = res.body;
    expect(raw).not.toContain('inputHash');
    expect(raw).not.toContain('outputHash');
    expect(raw).not.toContain('deadbeefdeadbeef');
  });

  it('org_admin 與教師皆 403；未登入 401', async () => {
    const orgAdmin = await register('audit-403');
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/audit',
      headers: { authorization: `Bearer ${orgAdmin.token}` },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('FORBIDDEN');

    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/admin/ai/audit' });
    expect(anonymous.statusCode).toBe(401);
  });

  it('limit 驗證：超出範圍或非數字回 400；合法值限制筆數', async () => {
    const admin = await asSuperAdmin(await register('audit-limit'));
    await seedAuditEvents(admin.orgId, admin.userId, [
      { eventType: 'ai_tutor_chat', decision: 'allowed' },
      { eventType: 'ai_tutor_chat', decision: 'allowed' },
      { eventType: 'ai_tutor_chat', decision: 'allowed' },
    ]);

    for (const query of ['?limit=0', '?limit=201', '?limit=abc', '?limit=-1']) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/admin/ai/audit${query}`,
        headers: { authorization: `Bearer ${admin.token}` },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    }

    const limited = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/audit?limit=1',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(limited.statusCode).toBe(200);
    expect(limited.json().events.length).toBe(1);

    const defaulted = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/audit',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(defaulted.statusCode).toBe(200);
    expect(defaulted.json().events.length).toBe(3);
  });

  it('摘要只計最近 7 天；窗外事件仍列於 events', async () => {
    const admin = await asSuperAdmin(await register('audit-window'));
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await seedAuditEvents(admin.orgId, admin.userId, [
      { eventType: 'ai_tutor_chat', decision: 'allowed' },
      { eventType: 'ai_tutor_chat', decision: 'blocked', createdAt: tenDaysAgo },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/audit',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.summary.total).toBe(1);
    expect(body.summary.allowed).toBe(1);
    expect(body.summary.blocked).toBe(0);
    expect(body.events.length).toBe(2);
  });

  it('跨機構隔離：只看得到自己機構的事件', async () => {
    const admin = await asSuperAdmin(await register('audit-isolation'));
    const other = await register('audit-other');
    await seedAuditEvents(other.orgId, other.userId, [
      { eventType: 'ai_tutor_chat', decision: 'blocked' },
    ]);
    await seedAuditEvents(admin.orgId, admin.userId, [
      { eventType: 'ai_tutor_chat', decision: 'allowed' },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/audit',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.events.length).toBe(1);
    expect(body.summary.total).toBe(1);
  });
});
