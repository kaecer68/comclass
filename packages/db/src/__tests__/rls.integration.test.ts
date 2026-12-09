import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createDb, withTenantContext, organizations, lessons } from '../index.js';

const ORG_A = '0193f000-0000-7000-8000-000000000101';
const ORG_B = '0193f000-0000-7000-8000-000000000202';
const USER_A = '0193f000-0000-7000-8000-000000001101';
const USER_B = '0193f000-0000-7000-8000-000000001202';

describe('PostgreSQL RLS multi-tenant isolation', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);

  beforeAll(async () => {
    await db
      .insert(organizations)
      .values([
        { id: ORG_A, slug: 'school-a', name: '學校A', plan: 'free_edu', settingsJson: {} },
        { id: ORG_B, slug: 'school-b', name: '學校B', plan: 'free_edu', settingsJson: {} },
      ])
      .onConflictDoNothing();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('forces RLS on every tenant table and keeps the app role non-superuser', async () => {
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
      'users',
      'lessons',
      'sessions',
      'session_participants',
      'session_events',
      'quiz_submissions',
      'audit_logs',
      'whiteboard_documents',
      'session_groups',
      'media_assets',
    ]) {
      expect(tables, table).toContain(table);
    }

    const role = (
      await db.execute<{ rolsuper: boolean; rolbypassrls: boolean }>(sql`
        SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'comclass_app'
      `)
    ).rows[0];
    expect(role?.rolsuper).toBe(false);
    expect(role?.rolbypassrls).toBe(false);
  });

  it('prevents Org B from reading or updating Org A lessons', async () => {
    const lessonId = '0193f000-0000-7000-8000-000000009001';
    await withTenantContext(db, { orgId: ORG_A, userId: USER_A }, async (tx) => {
      await tx
        .insert(lessons)
        .values({
          id: lessonId,
          orgId: ORG_A,
          authorId: USER_A,
          title: '校A機密教案',
          subject: '自然',
          gradeBand: '國中',
          astJson: { schemaVersion: 1, blocks: [] },
          version: 1,
          visibility: 'private',
          contentLicense: 'cc_by_sa',
        })
        .onConflictDoNothing();
    });

    const seenByB = await withTenantContext(db, { orgId: ORG_B, userId: USER_B }, async (tx) => {
      await tx.update(lessons).set({ title: '越權修改' }).where(eq(lessons.id, lessonId));
      return tx.select().from(lessons).where(eq(lessons.id, lessonId));
    });
    expect(seenByB).toHaveLength(0);

    const seenByA = await withTenantContext(db, { orgId: ORG_A, userId: USER_A }, async (tx) => {
      return tx.select().from(lessons).where(eq(lessons.id, lessonId));
    });
    expect(seenByA[0]?.title).toBe('校A機密教案');
  });
});
