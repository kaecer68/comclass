import { and, eq, sql } from 'drizzle-orm';
import {
  quizSubmissions,
  sessionParticipants,
  sessions,
  sessionEvents,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import type { InternalRoomState, InternalSubmission } from '@comclass/contracts';
import type { RoomEvent } from './room-actor.js';

export function createSessionLoader(
  db: Database,
): (sessionId: string, orgId: string) => Promise<InternalRoomState> {
  return async (sessionId, orgId) =>
    withTenantContext(db, { orgId, userId: null }, async (tx) => {
      const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, sessionId));
      const session = sessionRows[0];
      if (!session) throw new Error('找不到課堂');

      const participantRows = await tx
        .select()
        .from(sessionParticipants)
        .where(eq(sessionParticipants.sessionId, sessionId));
      const participantMap = Object.fromEntries(
        participantRows.map((row) => [
          row.id,
          {
            participantId: row.id,
            userId: row.userId,
            displayName: row.displayName,
            anonAlias: row.anonAlias,
            role: row.nodeRole,
            inPhysicalRoom: row.inPhysicalRoom,
            connected: true,
            handRaised: false,
            lastSeenAtMs: Date.now(),
          },
        ]),
      );

      const submissionRows = await tx
        .select()
        .from(quizSubmissions)
        .where(eq(quizSubmissions.sessionId, sessionId));
      const submissionsByBlock: Record<string, Record<string, InternalSubmission>> = {};
      const seenMutationIds: Record<string, number> = {};
      for (const row of submissionRows) {
        const byBlock = submissionsByBlock[row.blockId] ?? {};
        const submission: InternalSubmission = {
          submissionId: row.id,
          blockId: row.blockId,
          participantId: row.participantId,
          answers: row.answersJson,
          submittedAtMs: row.submittedAt.getTime(),
        };
        byBlock[row.participantId] = submission;
        submissionsByBlock[row.blockId] = byBlock;
        seenMutationIds[row.clientMutationId] = 0;
      }

      const blocks = session.lessonSnapshotJson.blocks;
      return {
        sessionId: session.id,
        orgId: session.orgId,
        status: session.status,
        version: 1,
        activeBlockId: session.activeBlockId ?? blocks[0]?.id ?? '',
        blocks,
        screenLocked: false,
        projectorAnonymous: true,
        projectorView: 'block',
        spotlightSubmissionId: null,
        timer: null,
        pairingCode: session.pairingCode,
        joinCode: session.joinCode,
        observerCount: participantRows.filter((row) => row.nodeRole === 'observer').length,
        participants: participantMap,
        submissionsByBlock,
        seenMutationIds,
      };
    });
}

export function createEventPersister(
  db: Database,
): (input: {
  sessionId: string;
  orgId: string;
  event: RoomEvent;
  version: number;
  actorParticipantId: string;
}) => Promise<void> {
  return async (input) => {
    await withTenantContext(
      db,
      { orgId: input.orgId, userId: null },
      async (tx) => {
        await tx.insert(sessionEvents).values({
          sessionId: input.sessionId,
          orgId: input.orgId,
          version: input.version,
          actorParticipantId: input.actorParticipantId,
          verb: input.event.verb,
          objectType: input.event.objectType,
          objectId: input.event.objectId,
          payloadJson: input.event.payload,
        });
      },
    );
  };
}

export function createReadyCheck(db: Database): () => Promise<void> {
  return async () => {
    await db.execute(sql`SELECT 1`);
  };
}

export async function loadSessionVersion(db: Database, sessionId: string, orgId: string) {
  return withTenantContext(db, { orgId, userId: null }, async (tx) => {
    const rows = await tx
      .select({ version: sessionEvents.version })
      .from(sessionEvents)
      .where(and(eq(sessionEvents.sessionId, sessionId)))
      .orderBy(sql`${sessionEvents.version} DESC`)
      .limit(1);
    return rows[0]?.version ?? 0;
  });
}
