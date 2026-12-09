import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDb, organizations, sessionEvents, sessions, withTenantContext } from '@comclass/db';
import { createEventPersister, createSessionLoader } from '../session-loader.js';

const ORG_ID = '0193f900-0000-7000-8000-000000000001';
const SESSION_ID = '0193f900-0000-7000-8000-000000000002';

describe('session lifecycle event persistence', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: ORG_ID,
      slug: 'lifecycle-event-org',
      name: 'Lifecycle Event',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(sessions).values({
        id: SESSION_ID,
        orgId: ORG_ID,
        lessonId: '0193f900-0000-7000-8000-000000000003',
        lessonSnapshotJson: {
          schemaVersion: 1,
          blocks: [
            {
              id: 'b-pre',
              type: 'presentation',
              phase: 'pre_class',
              order: 0,
              title: '課前',
              curriculumCodes: [],
              payload: { slides: [{ title: '課前', markdown: '預習' }] },
            },
            {
              id: 'b-in',
              type: 'presentation',
              phase: 'in_class',
              order: 1,
              title: '課中',
              curriculumCodes: [],
              payload: { slides: [{ title: '課中', markdown: '上課' }] },
            },
          ],
        },
        leadTeacherId: '0193f900-0000-7000-8000-000000000004',
        status: 'scheduled',
        joinCode: 'LIFEC1',
        pairingCode: '918273',
        pairingExpiresAt: new Date(Date.now() + 60_000),
        activeBlockId: null,
        startedAt: null,
      });
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.delete(sessionEvents).where(eq(sessionEvents.sessionId, SESSION_ID));
      await tx.delete(sessions).where(eq(sessions.id, SESSION_ID));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await pool.end();
  });

  it('persists open, start, and end transitions and reloads the post-class state', async () => {
    const persist = createEventPersister(db);
    const load = createSessionLoader(db);

    await persist({
      sessionId: SESSION_ID,
      orgId: ORG_ID,
      version: 2,
      actorParticipantId: '0193f900-0000-7000-8000-000000000005',
      event: {
        verb: 'open_pre_class',
        objectType: 'session',
        objectId: SESSION_ID,
        payload: { blockId: 'b-pre' },
      },
    });
    let state = await load(SESSION_ID, ORG_ID);
    expect(state.status).toBe('pre_class');
    expect(state.activeBlockId).toBe('b-pre');

    await persist({
      sessionId: SESSION_ID,
      orgId: ORG_ID,
      version: 3,
      actorParticipantId: '0193f900-0000-7000-8000-000000000005',
      event: {
        verb: 'start_session',
        objectType: 'session',
        objectId: SESSION_ID,
        payload: { blockId: 'b-in' },
      },
    });
    state = await load(SESSION_ID, ORG_ID);
    expect(state.status).toBe('live');
    expect(state.activeBlockId).toBe('b-in');

    await persist({
      sessionId: SESSION_ID,
      orgId: ORG_ID,
      version: 4,
      actorParticipantId: '0193f900-0000-7000-8000-000000000005',
      event: {
        verb: 'end_session',
        objectType: 'session',
        objectId: SESSION_ID,
        payload: {},
      },
    });
    state = await load(SESSION_ID, ORG_ID);
    expect(state.status).toBe('ended');
    expect(state.version).toBe(4);

    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select({ status: sessions.status }).from(sessions).where(eq(sessions.id, SESSION_ID)),
    );
    expect(rows[0]?.status).toBe('ended');
  });
});
