import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  createDb,
  integrationDeliveryLogs,
  integrationEndpoints,
  organizations,
  users,
  withTenantContext,
} from '@comclass/db';
import { processXapiDelivery } from '../integrations.js';

describe('M9A-1 Worker xAPI 冪等推送與 SSRF 防護', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  let orgId = '';
  let userId = '';
  let endpointId = '';
  let deliveryId = '';
  let idempotencyKey = '';
  const statement = {
    id: randomUUID(),
    actor: { objectType: 'Agent' as const, account: { homePage: 'https://comclass.org', name: 'anon-test' } },
    verb: { id: 'https://w3id.org/xapi/adl/verbs/answered' },
    object: { id: 'https://comclass.org/activities/assignments/test' },
    result: { score: { scaled: 0.8 }, completion: true },
    context: {
      extensions: {
        'https://w3id.org/xapi/acrossx/extensions/alignment': [{ id: '自-J-A1' }],
      },
    },
    version: '2.0.0' as const,
  };

  beforeAll(async () => {
    const orgRows = await db
      .insert(organizations)
      .values({ slug: `m9a1-worker-${stamp}`, name: 'Worker 測試學校', plan: 'free_edu', settingsJson: {} })
      .returning({ id: organizations.id });
    orgId = orgRows[0]!.id;
    userId = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.insert(users).values({
        id: userId,
        orgId,
        email: `m9a1-worker-${stamp}@edu.tw`,
        displayName: 'Worker 管理員',
        role: 'org_admin',
      }),
    );
    const endpointRows = await withTenantContext(db, { orgId, userId }, (tx) =>
      tx
        .insert(integrationEndpoints)
        .values({
          orgId,
          kind: 'xapi_lrs',
          name: 'Mock LRS',
          configJson: { url: 'http://127.0.0.1:19999/xapi', xapiVersion: '2.0.0' },
          enabled: true,
          createdBy: userId,
        })
        .returning({ id: integrationEndpoints.id }),
    );
    endpointId = endpointRows[0]!.id;
    idempotencyKey = `pads:${statement.id}`;
    const logRows = await withTenantContext(db, { orgId, userId }, (tx) =>
      tx
        .insert(integrationDeliveryLogs)
        .values({
          orgId,
          endpointId,
          deliveryKind: 'xapi_statement',
          idempotencyKey,
          status: 'pending',
          attemptCount: 0,
        })
        .returning({ id: integrationDeliveryLogs.id }),
    );
    deliveryId = logRows[0]!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('預設阻斷私有網段（SSRF），記錄失敗且不呼叫外部 fetch', async () => {
    let fetchCalled = false;
    await expect(
      processXapiDelivery({
        db,
        orgId,
        endpointId,
        deliveryId,
        statement,
        fetchImpl: (async () => {
          fetchCalled = true;
          return new Response('{}', { status: 200 });
        }) as typeof fetch,
      }),
    ).rejects.toThrow(/SSRF/);
    expect(fetchCalled).toBe(false);
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(integrationDeliveryLogs).where(eq(integrationDeliveryLogs.id, deliveryId)),
    );
    expect(rows[0]!.status).toBe('failed');
    expect(rows[0]!.attemptCount).toBe(1);
  });

  it('白名單允許 mock LRS、帶版本與冪等鍵，成功後更新 delivered', async () => {
    await withTenantContext(db, { orgId, userId }, (tx) =>
      tx
        .update(integrationDeliveryLogs)
        .set({ status: 'pending', attemptCount: 0, errorMessage: null })
        .where(eq(integrationDeliveryLogs.id, deliveryId)),
    );
    const captured: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const result = await processXapiDelivery({
      db,
      orgId,
      endpointId,
      deliveryId,
      statement,
      allowedHosts: ['127.0.0.1'],
      fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
        captured.push({
          url: input.toString(),
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: String(init?.body ?? ''),
        });
        return new Response(JSON.stringify({}), { status: 200 });
      }) as typeof fetch,
    });
    expect(result).toBe('delivered');
    expect(captured).toHaveLength(1);
    expect(captured[0]!.headers['X-Experience-API-Version']).toBe('2.0.0');
    expect(captured[0]!.headers['Idempotency-Key']).toBe(idempotencyKey);
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(integrationDeliveryLogs).where(eq(integrationDeliveryLogs.id, deliveryId)),
    );
    expect(rows[0]!.status).toBe('delivered');
    expect(rows[0]!.attemptCount).toBe(1);
    const again = await processXapiDelivery({
      db,
      orgId,
      endpointId,
      deliveryId,
      statement,
      allowedHosts: ['127.0.0.1'],
      fetchImpl: (async () => {
        throw new Error('不應再次呼叫');
      }) as typeof fetch,
    });
    expect(again).toBe('skipped');
  });
});
