import { and, asc, eq, sql } from 'drizzle-orm';
import {
  closeOpenAttendanceIntervals,
  ensureCommunityGroupForEndedSession,
  quizSubmissions,
  sessionParticipants,
  sessions,
  sessionEvents,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import type {
  InternalRoomState,
  InternalSubmission,
  ProjectorView,
} from '@comclass/contracts';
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
            groupId: row.groupId,
            inPhysicalRoom: row.inPhysicalRoom,
            connected: true,
            handRaised: false,
            speakingAllowed: row.speakingAllowed,
            speakingRequested: row.speakingRequested,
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
      const eventRows = await tx
        .select()
        .from(sessionEvents)
        .where(eq(sessionEvents.sessionId, sessionId))
        .orderBy(asc(sessionEvents.version));
      let screenLocked = false;
      let projectorAnonymous = true;
      let projectorView: ProjectorView = 'block';
      let spotlightSubmissionId: string | null = null;
      let activeBlockId = session.activeBlockId ?? '';
      let timer: { endsAtMs: number; running: boolean } | null = null;
      let status = session.status;
      let fieldTask: InternalRoomState['fieldTask'] = null;
      const fieldAssets: InternalRoomState['fieldAssets'] = [];
      for (const event of eventRows) {
        if (event.verb === 'goto_block') {
          const blockId = event.payloadJson.blockId;
          if (typeof blockId === 'string') activeBlockId = blockId;
        }
        if (event.verb === 'set_lock' && typeof event.payloadJson.locked === 'boolean') {
          screenLocked = event.payloadJson.locked;
        }
        if (
          event.verb === 'set_anonymous' &&
          typeof event.payloadJson.anonymous === 'boolean'
        ) {
          projectorAnonymous = event.payloadJson.anonymous;
        }
        if (event.verb === 'set_timer') {
          const endsAtMs = event.payloadJson.endsAtMs;
          const running = event.payloadJson.running;
          timer =
            typeof endsAtMs === 'number' && typeof running === 'boolean'
              ? { endsAtMs, running }
              : null;
        }
        if (event.verb === 'spotlight') {
          const submissionId = event.payloadJson.submissionId;
          spotlightSubmissionId =
            typeof submissionId === 'string' ? submissionId : null;
          projectorView = spotlightSubmissionId ? 'spotlight' : 'block';
        }
        if (event.verb === 'open_pre_class') {
          status = 'pre_class';
          const blockId = event.payloadJson.blockId;
          if (typeof blockId === 'string') activeBlockId = blockId;
        }
        if (event.verb === 'start_session') {
          status = 'live';
          const blockId = event.payloadJson.blockId;
          if (typeof blockId === 'string') activeBlockId = blockId;
        }
        if (event.verb === 'end_session') status = 'ended';
        if (
          event.verb === 'set_view' &&
          (event.payloadJson.view === 'block' ||
            event.payloadJson.view === 'spotlight' ||
            event.payloadJson.view === 'field_stream' ||
            event.payloadJson.view === 'field_map' ||
            event.payloadJson.view === 'blank')
        ) {
          projectorView = event.payloadJson.view;
        }
        if (event.verb === 'assign_task') {
          const taskId = event.payloadJson.id;
          const text = event.payloadJson.text;
          const assignedAtMs = event.payloadJson.assignedAtMs;
          if (typeof taskId === 'string' && typeof text === 'string') {
            fieldTask = {
              id: taskId,
              text,
              assignedAtMs: typeof assignedAtMs === 'number' ? assignedAtMs : 0,
            };
          }
        }
        if (event.verb === 'clear_task') fieldTask = null;
        if (event.verb === 'field.asset_sent') {
          const assetId = event.payloadJson.assetId;
          if (typeof assetId === 'string') {
            fieldAssets.unshift({
              assetId,
              atMs:
                typeof event.payloadJson.atMs === 'number' ? event.payloadJson.atMs : 0,
              caption: typeof event.payloadJson.caption === 'string' ? event.payloadJson.caption : null,
              lat: typeof event.payloadJson.lat === 'number' ? event.payloadJson.lat : null,
              lng: typeof event.payloadJson.lng === 'number' ? event.payloadJson.lng : null,
            });
          }
        }
        if (event.verb === 'session_status_changed') {
          const changed = event.payloadJson.status;
          if (
            changed === 'scheduled' ||
            changed === 'pre_class' ||
            changed === 'live' ||
            changed === 'paused' ||
            changed === 'ended'
          ) {
            status = changed;
          }
          const blockId = event.payloadJson.blockId;
          if (typeof blockId === 'string') activeBlockId = blockId;
        }
      }
      return {
        sessionId: session.id,
        orgId: session.orgId,
        status,
        deliveryMode: session.deliveryMode,
        auditPolicy: session.auditPolicy,
        version: Math.max(1, eventRows.at(-1)?.version ?? 1),
        activeBlockId,
        blocks,
        screenLocked,
        projectorAnonymous,
        projectorView,
        spotlightSubmissionId,
        timer,
        pairingCode: session.pairingCode,
        joinCode: session.joinCode,
        observerCount: participantRows.filter((row) => row.nodeRole === 'observer').length,
        participants: participantMap,
        submissionsByBlock,
        seenMutationIds,
        fieldTask,
        fieldAssets: fieldAssets.slice(0, 50),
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
  // 外部訊號（REST 狀態切換）沒有操作者參與者
  actorParticipantId: string | null;
}) => Promise<number> {
  return async (input) => {
    return withTenantContext(
      db,
      { orgId: input.orgId, userId: null },
      async (tx) => {
        // REST 端（M7A 邀請／等候／出席）也會寫同一個 session_events；
        // 以課堂鎖重新取號，避免與記憶體 actor 的版本號碰撞。
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.sessionId}, 0))`,
        );
        const versionRows = await tx
          .select({ value: sql<number>`coalesce(max(${sessionEvents.version}), 0)` })
          .from(sessionEvents)
          .where(eq(sessionEvents.sessionId, input.sessionId));
        const version = Math.max(input.version, Number(versionRows[0]?.value ?? 0) + 1);
        await tx.insert(sessionEvents).values({
          sessionId: input.sessionId,
          orgId: input.orgId,
          version,
          actorParticipantId: input.actorParticipantId,
          verb: input.event.verb,
          objectType: input.event.objectType,
          objectId: input.event.objectId,
          payloadJson: input.event.payload,
        });

        if (input.event.verb === 'open_pre_class') {
          await tx
            .update(sessions)
            .set({ status: 'pre_class' })
            .where(eq(sessions.id, input.sessionId));
        }

        if (input.event.verb === 'start_session') {
          await tx
            .update(sessions)
            .set({ status: 'live', startedAt: new Date() })
            .where(eq(sessions.id, input.sessionId));
        }

        if (input.event.verb === 'end_session') {
          const endedAt = new Date();
          await tx
            .update(sessions)
            .set({ status: 'ended', endedAt })
            .where(eq(sessions.id, input.sessionId));
          await closeOpenAttendanceIntervals(tx, {
            sessionId: input.sessionId,
            at: endedAt,
          });
          await ensureCommunityGroupForEndedSession(tx, {
            orgId: input.orgId,
            sessionId: input.sessionId,
          });
        }

        if (input.event.verb === 'session_status_changed') {
          const changed = input.event.payload.status;
          if (
            changed === 'scheduled' ||
            changed === 'pre_class' ||
            changed === 'live' ||
            changed === 'paused' ||
            changed === 'ended'
          ) {
            const set: Partial<{ status: typeof changed; startedAt: Date; endedAt: Date }> = {
              status: changed,
            };
            if (changed === 'ended') set.endedAt = new Date();
            if (changed === 'live') {
              // 與 API 端點一致：僅在尚未記錄開始時間時補上
              const currentRows = await tx
                .select({ startedAt: sessions.startedAt })
                .from(sessions)
                .where(eq(sessions.id, input.sessionId));
              if (!currentRows[0]?.startedAt) set.startedAt = new Date();
            }
            await tx.update(sessions).set(set).where(eq(sessions.id, input.sessionId));
            if (changed === 'ended') {
              await closeOpenAttendanceIntervals(tx, {
                sessionId: input.sessionId,
                at: set.endedAt ?? new Date(),
              });
              await ensureCommunityGroupForEndedSession(tx, {
                orgId: input.orgId,
                sessionId: input.sessionId,
              });
            }
          }
        }

        if (input.event.verb === 'assign_group') {
          const participantId = input.event.payload.participantId;
          const groupId = input.event.payload.groupId;
          if (typeof participantId === 'string') {
            await tx
              .update(sessionParticipants)
              .set({ groupId: typeof groupId === 'string' ? groupId : null })
              .where(
                and(
                  eq(sessionParticipants.id, participantId),
                  eq(sessionParticipants.sessionId, input.sessionId),
                ),
              );
          }
        }

        if (input.event.verb === 'set_speaking') {
          const participantId = input.event.payload.participantId;
          const allowed = input.event.payload.allowed;
          if (typeof participantId === 'string' && typeof allowed === 'boolean') {
            await tx
              .update(sessionParticipants)
              .set({
                speakingAllowed: allowed,
                ...(allowed ? { speakingRequested: false } : {}),
              })
              .where(
                and(
                  eq(sessionParticipants.id, participantId),
                  eq(sessionParticipants.sessionId, input.sessionId),
                ),
              );
          }
        }

        if (input.event.verb === 'request_speaking') {
          const participantId = input.event.payload.participantId;
          if (typeof participantId === 'string') {
            await tx
              .update(sessionParticipants)
              .set({ speakingRequested: true })
              .where(
                and(
                  eq(sessionParticipants.id, participantId),
                  eq(sessionParticipants.sessionId, input.sessionId),
                ),
              );
          }
        }
        return version;
      },
    );
  };
}

export function createSubmissionPersister(
  db: Database,
): (input: {
  sessionId: string;
  orgId: string;
  blockId: string;
  participantId: string;
  answers: Record<string, unknown>;
  clientMutationId: string;
}) => Promise<void> {
  return async (input) => {
    await withTenantContext(
      db,
      { orgId: input.orgId, userId: null },
      async (tx) => {
        await tx
          .insert(quizSubmissions)
          .values({
            sessionId: input.sessionId,
            orgId: input.orgId,
            blockId: input.blockId,
            participantId: input.participantId,
            answersJson: input.answers,
            clientMutationId: input.clientMutationId,
          })
          .onConflictDoNothing({ target: quizSubmissions.clientMutationId });
      },
    );
  };
}

export function createReadyCheck(db: Database): () => Promise<void> {
  return async () => {
    await db.execute(sql`SELECT 1`);
  };
}
