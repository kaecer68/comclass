import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildWhiteboardDocumentName } from '@comclass/contracts';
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
const CLASS_BLOCK_ID = '0193f200-0000-7000-8000-000000000022';
const GROUP_BLOCK_ID = '0193f200-0000-7000-8000-000000000023';
const GROUP_ID = '0193f200-0000-7000-8000-000000000024';
const CLASS_DOCUMENT = buildWhiteboardDocumentName({
  sessionId: SESSION_ID,
  blockId: CLASS_BLOCK_ID,
  scope: 'class',
  scopeId: '',
});
const GROUP_DOCUMENT = buildWhiteboardDocumentName({
  sessionId: SESSION_ID,
  blockId: GROUP_BLOCK_ID,
  scope: 'group',
  scopeId: GROUP_ID,
});
const context: WhiteboardContext = {
  orgId: ORG_ID,
  sessionId: SESSION_ID,
  participantId: 'lead-1',
  nodeRole: 'lead',
  anonAlias: 'T-01',
  documentName: CLASS_DOCUMENT,
  blockId: CLASS_BLOCK_ID,
  scope: 'class',
  scopeId: '',
};

describe('whiteboard hocuspocus persistence', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const hocuspocus = createWhiteboardHocuspocus({
    jwtSecret: SECRET,
    store: createDbWhiteboardStore(db),
    authorizeDocument: async () => ({
      allowed: true,
      readOnly: false,
      blockId: CLASS_BLOCK_ID,
      scope: 'class',
      scopeId: '',
    }),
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
    const first = await hocuspocus.openDirectConnection(CLASS_DOCUMENT, context);
    await first.transact((doc) => {
      doc.getMap('elements').set('a', 1);
    });
    await first.disconnect();

    const second = await hocuspocus.openDirectConnection(CLASS_DOCUMENT, context);
    expect(second.document?.getMap('elements').get('a')).toBe(1);
    await second.disconnect();
  });

  it('keeps class and group documents isolated', async () => {
    const groupContext: WhiteboardContext = {
      ...context,
      documentName: GROUP_DOCUMENT,
      blockId: GROUP_BLOCK_ID,
      scope: 'group',
      scopeId: GROUP_ID,
    };
    const classDoc = await hocuspocus.openDirectConnection(CLASS_DOCUMENT, context);
    const groupDoc = await hocuspocus.openDirectConnection(GROUP_DOCUMENT, groupContext);
    await classDoc.transact((doc) => doc.getMap('elements').set('class-only', 1));
    await groupDoc.transact((doc) => doc.getMap('elements').set('group-only', 1));
    await classDoc.disconnect();
    await groupDoc.disconnect();

    const classReload = await hocuspocus.openDirectConnection(CLASS_DOCUMENT, context);
    const groupReload = await hocuspocus.openDirectConnection(GROUP_DOCUMENT, groupContext);
    expect(classReload.document?.getMap('elements').has('class-only')).toBe(true);
    expect(classReload.document?.getMap('elements').has('group-only')).toBe(false);
    expect(groupReload.document?.getMap('elements').has('group-only')).toBe(true);
    expect(groupReload.document?.getMap('elements').has('class-only')).toBe(false);
    await classReload.disconnect();
    await groupReload.disconnect();
  });
});
