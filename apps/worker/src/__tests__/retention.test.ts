import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import {
  createDb,
  organizations,
  quizSubmissions,
  sessionParticipants,
  withTenantContext,
} from '@comclass/db';
import { cleanupExpiredGuests } from '../retention.js';

const ORG_ID = '0193f800-0000-7000-8000-000000000001';
const SESSION_ID = '0193f800-0000-7000-8000-000000000002';
const EXPIRED_GUEST = '0193f800-0000-7000-8000-000000000003';
const ACTIVE_GUEST = '0193f800-0000-7000-8000-000000000004';
const SUBMISSION_ID = '0193f800-0000-7000-8000-000000000005';

describe('anonymous guest retention', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: ORG_ID,
      slug: 'guest-retention-org',
      name: 'Guest Retention',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(sessionParticipants).values([
        {
          id: EXPIRED_GUEST,
          sessionId: SESSION_ID,
          orgId: ORG_ID,
          displayName: '過期匿名',
          anonAlias: 'S-01',
          nodeRole: 'student',
          isGuest: true,
          expiresAt: new Date(Date.now() - 60_000),
        },
        {
          id: ACTIVE_GUEST,
          sessionId: SESSION_ID,
          orgId: ORG_ID,
          displayName: '未過期匿名',
          anonAlias: 'S-02',
          nodeRole: 'student',
          isGuest: true,
          expiresAt: new Date(Date.now() + 60_000),
        },
      ]);
      await tx.insert(quizSubmissions).values({
        id: SUBMISSION_ID,
        sessionId: SESSION_ID,
        orgId: ORG_ID,
        blockId: 'b1',
        participantId: EXPIRED_GUEST,
        answersJson: { q1: 'secret answer' },
        clientMutationId: 'guest-retention-mutation',
      });
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx
        .delete(quizSubmissions)
        .where(inArray(quizSubmissions.id, [SUBMISSION_ID]));
      await tx
        .delete(sessionParticipants)
        .where(inArray(sessionParticipants.id, [EXPIRED_GUEST, ACTIVE_GUEST]));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await pool.end();
  });

  it('deletes expired guests and their submissions but keeps active guests', async () => {
    const deleted = await cleanupExpiredGuests(db, new Date());
    expect(deleted).toBeGreaterThanOrEqual(1);

    const participants = await withTenantContext(
      db,
      { orgId: ORG_ID, userId: null },
      async (tx) =>
        tx
          .select({ id: sessionParticipants.id })
          .from(sessionParticipants)
          .where(inArray(sessionParticipants.id, [EXPIRED_GUEST, ACTIVE_GUEST])),
    );
    expect(participants.map((row) => row.id)).toEqual([ACTIVE_GUEST]);

    const submissions = await withTenantContext(
      db,
      { orgId: ORG_ID, userId: null },
      async (tx) =>
        tx
          .select({ id: quizSubmissions.id })
          .from(quizSubmissions)
          .where(eq(quizSubmissions.id, SUBMISSION_ID)),
    );
    expect(submissions).toHaveLength(0);
  });
});
