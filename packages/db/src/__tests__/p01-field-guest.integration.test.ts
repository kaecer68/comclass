import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import {
  createDb,
  fieldGuestInvites,
  fieldGuestStreams,
  organizations,
  sessions,
  users,
  withTenantContext,
} from '../index.js';

describe('P0-1 DB：外景訪客邀請與串流表 FORCE RLS 與公開查核函式', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgA = randomUUID();
  const orgB = randomUUID();
  const teacherA = randomUUID();
  const teacherB = randomUUID();
  const sessionA = randomUUID();
  const inviteId = randomUUID();
  const streamId = randomUUID();
  // 060000–099999：避開 API 路由邀請碼（100000–999999）與其他 p01 測試固定區間。
  const inviteCode = String(60000 + Math.floor(Math.random() * 40000)).padStart(6, '0');
  const tokenHash = `hash-${randomUUID()}`;

  afterAll(async () => {
    for (const orgId of [orgA, orgB]) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(fieldGuestStreams).where(eq(fieldGuestStreams.orgId, orgId));
        await tx.delete(fieldGuestInvites).where(eq(fieldGuestInvites.orgId, orgId));
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  it('forces RLS on both field guest tables and isolates tenants', async () => {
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
    for (const table of ['field_guest_invites', 'field_guest_streams']) {
      expect(tables, table).toContain(table);
    }

    await db.insert(organizations).values([
      { id: orgA, slug: `p01-a-${orgA.slice(0, 8)}`, name: '外景學校A', plan: 'free_edu', settingsJson: {} },
      { id: orgB, slug: `p01-b-${orgB.slice(0, 8)}`, name: '外景學校B', plan: 'free_edu', settingsJson: {} },
    ]);
    for (const [orgId, userId, name] of [
      [orgA, teacherA, '甲師'],
      [orgB, teacherB, '乙師'],
    ] as const) {
      await withTenantContext(db, { orgId, userId }, async (tx) => {
        await tx.insert(users).values({
          id: userId,
          orgId,
          email: `${userId}@p01.test`,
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
        joinCode: `F${sessionA.slice(0, 2).toUpperCase()}${sessionA.slice(2, 5).toUpperCase()}`,
        pairingCode: `P${sessionA.slice(0, 5).toUpperCase()}`,
        pairingExpiresAt: new Date(Date.now() + 60_000),
      });
      await tx.insert(fieldGuestInvites).values({
        id: inviteId,
        orgId: orgA,
        sessionId: sessionA,
        code: inviteCode,
        tokenHash,
        createdBy: teacherA,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      });
      await tx.insert(fieldGuestStreams).values({
        id: streamId,
        orgId: orgA,
        sessionId: sessionA,
        inviteId,
        guestLabel: '科博館解說員',
        livekitIdentity: `field-guest-${streamId}`,
        status: 'waiting_preview',
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      });
    });

    const seenByA = await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => ({
      invites: await tx.select().from(fieldGuestInvites).where(eq(fieldGuestInvites.sessionId, sessionA)),
      streams: await tx.select().from(fieldGuestStreams).where(eq(fieldGuestStreams.sessionId, sessionA)),
    }));
    expect(seenByA.invites).toHaveLength(1);
    expect(seenByA.streams[0]?.status).toBe('waiting_preview');

    const seenByB = await withTenantContext(db, { orgId: orgB, userId: teacherB }, async (tx) => {
      await tx
        .update(fieldGuestInvites)
        .set({ revokedAt: new Date() })
        .where(eq(fieldGuestInvites.id, inviteId));
      await tx
        .update(fieldGuestStreams)
        .set({ status: 'disconnected' })
        .where(eq(fieldGuestStreams.id, streamId));
      return {
        invites: await tx.select().from(fieldGuestInvites).where(eq(fieldGuestInvites.id, inviteId)),
        streams: await tx.select().from(fieldGuestStreams).where(eq(fieldGuestStreams.id, streamId)),
      };
    });
    expect(seenByB.invites).toHaveLength(0);
    expect(seenByB.streams).toHaveLength(0);

    const intact = await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => ({
      invite: (await tx.select().from(fieldGuestInvites).where(eq(fieldGuestInvites.id, inviteId)))[0],
      stream: (await tx.select().from(fieldGuestStreams).where(eq(fieldGuestStreams.id, streamId)))[0],
    }));
    expect(intact.invite?.revokedAt).toBeNull();
    expect(intact.stream?.status).toBe('waiting_preview');
  });

  it('lookup_field_guest_invite 可由 comclass_app 查核但不洩漏其他欄位', async () => {
    const found = await db.execute<{
      invite_id: string;
      org_id: string;
      session_id: string;
    }>(sql`SELECT invite_id, org_id, session_id FROM lookup_field_guest_invite(${inviteCode}, ${null})`);
    expect(found.rows[0]?.invite_id).toBe(inviteId);
    expect(found.rows[0]?.org_id).toBe(orgA);

    const byToken = await db.execute<{ invite_id: string }>(
      sql`SELECT invite_id FROM lookup_field_guest_invite(${null}, ${tokenHash})`,
    );
    expect(byToken.rows[0]?.invite_id).toBe(inviteId);

    const missing = await db.execute<{ invite_id: string }>(
      sql`SELECT invite_id FROM lookup_field_guest_invite(${'000000'}, ${'wrong-hash'})`,
    );
    expect(missing.rows).toHaveLength(0);
  });
});
