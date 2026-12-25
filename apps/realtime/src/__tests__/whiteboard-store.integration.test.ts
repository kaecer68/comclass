import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, organizations, whiteboardDocuments, withTenantContext } from '@comclass/db';
import { createDbWhiteboardStore } from '../whiteboard-store.js';

const ORG_ID = '0193f200-0000-7000-8000-000000000001';
const OTHER_ORG_ID = '0193f200-0000-7000-8000-000000000002';
const SESSION_ID = '0193f200-0000-7000-8000-000000000010';
const BLOCK_ID = '0193f200-0000-7000-8000-000000000011';
const KEY = {
  sessionId: SESSION_ID,
  blockId: BLOCK_ID,
  scope: 'class' as const,
  scopeId: '',
};

describe('db whiteboard store', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const store = createDbWhiteboardStore(db);

  beforeAll(async () => {
    await db.insert(organizations).values({ id: ORG_ID, slug: 'wb-org-a', name: 'WB A', plan: 'free_edu' }).onConflictDoNothing();
    await db.insert(organizations).values({ id: OTHER_ORG_ID, slug: 'wb-org-b', name: 'WB B', plan: 'free_edu' }).onConflictDoNothing();
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.delete(whiteboardDocuments).where(eq(whiteboardDocuments.sessionId, SESSION_ID));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await db.delete(organizations).where(eq(organizations.id, OTHER_ORG_ID));
    await pool.end();
  });

  it('stores and loads a Yjs state for the owning tenant', async () => {
    const state = new Uint8Array([1, 3, 3, 7]);

    await store.store({ orgId: ORG_ID, ...KEY, state });

    await expect(store.load({ orgId: ORG_ID, ...KEY })).resolves.toEqual(state);
  });

  it('does not expose a whiteboard state across tenants', async () => {
    await expect(store.load({ orgId: OTHER_ORG_ID, ...KEY })).resolves.toBeNull();
  });
});
