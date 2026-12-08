import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  createDb,
  organizations,
  whiteboardDocuments,
  withTenantContext,
} from '@comclass/db';
import { createWhiteboardHocuspocus, type WhiteboardContext } from '../whiteboard-server.js';
import { createDbWhiteboardStore } from '../whiteboard-store.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const ORG_ID = '0193f200-0000-7000-8000-000000000020';
const SESSION_ID = '0193f200-0000-7000-8000-000000000021';
const context: WhiteboardContext = {
  orgId: ORG_ID,
  sessionId: SESSION_ID,
  participantId: 'lead-1',
  nodeRole: 'lead',
};

describe('whiteboard hocuspocus persistence', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const hocuspocus = createWhiteboardHocuspocus({
    jwtSecret: SECRET,
    store: createDbWhiteboardStore(db),
  });

  beforeAll(async () => {
    await db.insert(organizations)
      .values({ id: ORG_ID, slug: 'wb-persist-org', name: 'WB Persist', plan: 'free_edu' })
      .onConflictDoNothing();
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.delete(whiteboardDocuments).where(eq(whiteboardDocuments.sessionId, SESSION_ID));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await pool.end();
  });

  it('restores document state after unload and reconnect', async () => {
    const first = await hocuspocus.openDirectConnection(SESSION_ID, context);
    await first.transact((doc) => {
      doc.getMap('elements').set('a', 1);
    });
    await first.disconnect();

    const second = await hocuspocus.openDirectConnection(SESSION_ID, context);
    expect(second.document?.getMap('elements').get('a')).toBe(1);
    await second.disconnect();
  });
});
