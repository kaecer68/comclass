import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  createDb,
  organizations,
  sessionClassGroups,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { createEventPersister, createSessionLoader } from '../session-loader.js';

describe('M8.5-C Realtime：主講移交事件同步 DB 與房間重載一致', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgId = randomUUID();
  const userId = randomUUID();
  const sessionId = randomUUID();
  const groupOrigin = randomUUID();
  const groupGuest = randomUUID();

  afterAll(async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.delete(organizations).where(eq(organizations.id, orgId));
    }).catch(() => undefined);
    await pool.end();
  });

  it('handoff/reclaim persist is_current_lead and reload matches event state', async () => {
    await db.insert(organizations).values({
      id: orgId,
      slug: `m85c-rt-${orgId.slice(0, 8)}`,
      name: '即時同步學校',
      plan: 'free_edu',
      settingsJson: {},
    });
    await withTenantContext(db, { orgId, userId }, async (tx) => {
      await tx.insert(users).values({
        id: userId,
        orgId,
        email: `${userId}@m85c-rt.test`,
        displayName: '林老師',
        role: 'teacher',
      });
      await tx.insert(sessions).values({
        id: sessionId,
        orgId,
        lessonId: randomUUID(),
        lessonSnapshotJson: { schemaVersion: 1, blocks: [] },
        leadTeacherId: userId,
        status: 'live',
        joinCode: `RT${sessionId.slice(0, 4).toUpperCase()}`,
        pairingCode: `P${sessionId.slice(0, 5).toUpperCase()}`,
        pairingExpiresAt: new Date(Date.now() + 60_000),
      });
      await tx.insert(sessionClassGroups).values([
        {
          id: groupOrigin,
          orgId,
          sessionId,
          memberOrgId: orgId,
          classLabel: '本校主講班',
          scope: 'same_school',
          roleInBridge: 'origin_host',
          isCurrentLead: true,
        },
        {
          id: groupGuest,
          orgId,
          sessionId,
          memberOrgId: randomUUID(),
          classLabel: '他校協同班',
          scope: 'cross_school',
          roleInBridge: 'co_class',
          isCurrentLead: false,
        },
      ]);
    });

    const persister = createEventPersister(db);
    const loader = createSessionLoader(db);

    await persister({
      sessionId,
      orgId,
      version: 1,
      actorParticipantId: null,
      event: {
        verb: 'bridge.handoff_lead',
        objectType: 'class_group',
        objectId: groupGuest,
        payload: { classGroupId: groupGuest },
      },
    });

    const afterHandoff = await withTenantContext(db, { orgId, userId }, async (tx) =>
      tx
        .select()
        .from(sessionClassGroups)
        .where(eq(sessionClassGroups.sessionId, sessionId)),
    );
    expect(afterHandoff.find((row) => row.id === groupGuest)?.isCurrentLead).toBe(true);
    expect(afterHandoff.find((row) => row.id === groupOrigin)?.isCurrentLead).toBe(false);

    const handoffState = await loader(sessionId, orgId);
    expect(handoffState.leadClassGroupId).toBe(groupGuest);
    expect(
      handoffState.classGroups?.filter((group) => group.isCurrentLead).map((g) => g.classGroupId),
    ).toEqual([groupGuest]);

    // 模擬 B 班離場：leave 端點已把 DB 主講收回 origin_host；歷史 handoff 事件不可覆蓋。
    const leftAt = new Date();
    await withTenantContext(db, { orgId, userId }, async (tx) => {
      await tx
        .update(sessionClassGroups)
        .set({ isCurrentLead: false })
        .where(eq(sessionClassGroups.sessionId, sessionId));
      await tx
        .update(sessionClassGroups)
        .set({ leftAt, isCurrentLead: false })
        .where(eq(sessionClassGroups.id, groupGuest));
      await tx
        .update(sessionClassGroups)
        .set({ isCurrentLead: true })
        .where(eq(sessionClassGroups.id, groupOrigin));
    });
    const afterLeaveState = await loader(sessionId, orgId);
    expect(afterLeaveState.leadClassGroupId).toBe(groupOrigin);
    expect(afterLeaveState.classGroups?.map((group) => group.classGroupId)).toEqual([groupOrigin]);
    expect(afterLeaveState.classGroups?.find((group) => group.isCurrentLead)?.classGroupId).toBe(
      groupOrigin,
    );

    await persister({
      sessionId,
      orgId,
      version: 2,
      actorParticipantId: null,
      event: {
        verb: 'bridge.reclaim_lead',
        objectType: 'class_group',
        objectId: groupOrigin,
        payload: { classGroupId: groupOrigin },
      },
    });

    const afterReclaim = await withTenantContext(db, { orgId, userId }, async (tx) =>
      tx
        .select()
        .from(sessionClassGroups)
        .where(eq(sessionClassGroups.sessionId, sessionId)),
    );
    expect(afterReclaim.find((row) => row.id === groupOrigin)?.isCurrentLead).toBe(true);
    expect(afterReclaim.find((row) => row.id === groupGuest)?.isCurrentLead).toBe(false);

    const reclaimState = await loader(sessionId, orgId);
    expect(reclaimState.leadClassGroupId).toBe(groupOrigin);
    expect(
      reclaimState.classGroups?.filter((group) => group.isCurrentLead).map((g) => g.classGroupId),
    ).toEqual([groupOrigin]);
  });
});
