import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import {
  createDb,
  organizations,
  sessionBridgeInvites,
  sessionClassGroups,
  sessionParticipants,
  sessionTeacherWhispers,
  sessions,
  users,
  withTenantContext,
} from '../index.js';

describe('M8.5-C DB：班班相聯表 FORCE RLS 與單一主講唯一索引', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgA = randomUUID();
  const orgB = randomUUID();
  const teacherA = randomUUID();
  const teacherB = randomUUID();
  const sessionA = randomUUID();
  const groupA = randomUUID();
  const groupB = randomUUID();

  afterAll(async () => {
    for (const orgId of [orgA, orgB]) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  it('forces RLS on all 3 bridge tables and isolates orgs', async () => {
    const tables = (
      await db.execute<{ relname: string }>(sql`
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relrowsecurity
          AND c.relforcerowsecurity
      `)
    ).rows.map((row) => row.relname);
    for (const table of [
      'session_class_groups',
      'session_bridge_invites',
      'session_teacher_whispers',
    ]) {
      expect(tables, table).toContain(table);
    }
    await db.insert(organizations).values([
      { id: orgA, slug: `m85c-a-${orgA.slice(0, 8)}`, name: '橋接學校A', plan: 'free_edu', settingsJson: {} },
      { id: orgB, slug: `m85c-b-${orgB.slice(0, 8)}`, name: '橋接學校B', plan: 'free_edu', settingsJson: {} },
    ]);
    for (const [orgId, userId, name] of [
      [orgA, teacherA, '甲師'],
      [orgB, teacherB, '乙師'],
    ] as const) {
      await withTenantContext(db, { orgId, userId }, async (tx) => {
        await tx.insert(users).values({
          id: userId,
          orgId,
          email: `${userId}@m85c.test`,
          displayName: name,
          role: 'teacher',
        });
      });
    }
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(sessions).values({
        id: sessionA,
        orgId: orgA,
        lessonId: randomUUID(),
        lessonSnapshotJson: { schemaVersion: 1, blocks: [] },
        leadTeacherId: teacherA,
        status: 'live',
        joinCode: `M85C${sessionA.slice(0, 2).toUpperCase()}`,
        pairingCode: `P${sessionA.slice(0, 5).toUpperCase()}`,
        pairingExpiresAt: new Date(Date.now() + 60_000),
      });
      await tx.insert(sessionClassGroups).values({
        id: groupA,
        orgId: orgA,
        sessionId: sessionA,
        memberOrgId: orgA,
        classLabel: '甲校主講班',
        scope: 'same_school',
        roleInBridge: 'origin_host',
        isCurrentLead: true,
      });
      await tx.insert(sessionClassGroups).values({
        id: groupB,
        orgId: orgA,
        sessionId: sessionA,
        memberOrgId: orgB,
        classLabel: '乙校協同班',
        scope: 'cross_school',
        roleInBridge: 'co_class',
      });
      await tx.insert(sessionBridgeInvites).values({
        orgId: orgA,
        sessionId: sessionA,
        inviteCode: `INV${sessionA.slice(0, 4).toUpperCase()}`,
        allowedScope: 'both',
        maxClasses: 6,
        createdBy: teacherA,
        expiresAt: new Date(Date.now() + 60_000),
      });
      await tx.insert(sessionTeacherWhispers).values({
        orgId: orgA,
        sessionId: sessionA,
        senderUserId: teacherA,
        senderClassGroupId: groupA,
        senderLabel: '甲師',
        message: '私密耳語',
      });
      await tx.insert(sessionParticipants).values({
        id: randomUUID(),
        sessionId: sessionA,
        orgId: orgA,
        userId: teacherA,
        displayName: '甲師',
        anonAlias: 'T-01',
        nodeRole: 'lead',
        classGroupId: groupA,
        memberOrgId: orgA,
        inPhysicalRoom: true,
      });
    });

    const seenByA = await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) =>
      tx.select().from(sessionClassGroups).where(eq(sessionClassGroups.sessionId, sessionA)),
    );
    expect(seenByA.length).toBe(2);
    const seenByB = await withTenantContext(db, { orgId: orgB, userId: teacherB }, async (tx) =>
      tx.select().from(sessionClassGroups).where(eq(sessionClassGroups.sessionId, sessionA)),
    );
    expect(seenByB.length).toBe(0);
  });

  it('enforces uq_bridge_single_lead so only one class group can be current lead', async () => {
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await expect(
        tx
          .update(sessionClassGroups)
          .set({ isCurrentLead: true })
          .where(eq(sessionClassGroups.id, groupB)),
      ).rejects.toThrow();
    });
  });
});
