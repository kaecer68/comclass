import { and, eq, inArray, lte } from 'drizzle-orm';
import {
  organizations,
  quizSubmissions,
  sessionParticipants,
  withTenantContext,
  type Database,
} from '@comclass/db';

const BATCH_SIZE = 500;

export async function cleanupExpiredGuests(
  db: Database,
  now = new Date(),
): Promise<number> {
  const orgRows = await db.select({ id: organizations.id }).from(organizations);
  let deleted = 0;

  for (const org of orgRows) {
    const expired = await withTenantContext(
      db,
      { orgId: org.id, userId: null },
      async (tx) =>
        tx
          .select({ id: sessionParticipants.id })
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.isGuest, true),
              lte(sessionParticipants.expiresAt, now),
            ),
          )
          .limit(BATCH_SIZE),
    );
    if (expired.length === 0) continue;
    const ids = expired.map((row) => row.id);

    await withTenantContext(
      db,
      { orgId: org.id, userId: null },
      async (tx) => {
        await tx.delete(quizSubmissions).where(inArray(quizSubmissions.participantId, ids));
        await tx.delete(sessionParticipants).where(inArray(sessionParticipants.id, ids));
      },
    );
    deleted += ids.length;
  }

  return deleted;
}
