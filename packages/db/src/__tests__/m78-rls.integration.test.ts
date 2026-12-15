import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  courseSchedules,
  createDb,
  moduleFlags,
  organizations,
  schoolCalendarEvents,
  users,
  courses,
  withTenantContext,
} from '../index.js';

const ORG_A = '01940000-0000-7000-8000-00000000a7a1';
const ORG_B = '01940000-0000-7000-8000-00000000b7b1';
const USER_A = '01940000-0000-7000-8000-00000000a7a2';
const USER_B = '01940000-0000-7000-8000-00000000b7b2';
const COURSE_A = '01940000-0000-7000-8000-00000000a7a3';
const COURSE_B = '01940000-0000-7000-8000-00000000b7b3';

describe('M7.8 RLS：課表、行事曆與模組開關跨租戶阻斷', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );

  beforeAll(async () => {
    await db
      .insert(organizations)
      .values([
        { id: ORG_A, slug: 'm78-a', name: 'M78 甲校', plan: 'free_edu', settingsJson: {} },
        { id: ORG_B, slug: 'm78-b', name: 'M78 乙校', plan: 'free_edu', settingsJson: {} },
      ])
      .onConflictDoNothing();
    for (const [orgId, userId] of [
      [ORG_A, USER_A],
      [ORG_B, USER_B],
    ] as const) {
      await withTenantContext(db, { orgId, userId }, async (tx) => {
        await tx
          .insert(users)
          .values({
            id: userId,
            orgId,
            email: `${userId}@m78.test`,
            displayName: 'M78 教師',
            role: 'teacher',
          })
          .onConflictDoNothing();
      });
    }
    for (const [orgId, courseId, userId, name, code] of [
      [ORG_A, COURSE_A, USER_A, 'M78 甲班', 'M78A01'],
      [ORG_B, COURSE_B, USER_B, 'M78 乙班', 'M78B01'],
    ] as const) {
      await withTenantContext(db, { orgId, userId }, async (tx) => {
        await tx
          .insert(courses)
          .values({
            id: courseId,
            orgId,
            name,
            subject: '自然',
            gradeBand: '國中',
            academicTerm: '115上',
            enrollCode: code,
            createdBy: userId,
          })
          .onConflictDoNothing();
      });
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  it('乙校看不到也改不到甲校的課表、行事曆與模組開關', async () => {
    const scheduleId = '01940000-0000-7000-8000-00000000a7d1';
    const eventId = '01940000-0000-7000-8000-00000000a7d2';
    const flagId = '01940000-0000-7000-8000-00000000a7d3';
    await withTenantContext(db, { orgId: ORG_A, userId: USER_A }, async (tx) => {
      await tx
        .insert(courseSchedules)
        .values({
          id: scheduleId,
          orgId: ORG_A,
          courseId: COURSE_A,
          weekday: 3,
          periodNo: 2,
          startTime: '10:10',
          endTime: '11:00',
          roomLabel: '302',
          createdBy: USER_A,
        })
        .onConflictDoNothing();
      await tx
        .insert(schoolCalendarEvents)
        .values({
          id: eventId,
          orgId: ORG_A,
          title: '甲校運動會',
          category: 'school',
          startAt: new Date(Date.now() + 86400000),
          endAt: new Date(Date.now() + 90000000),
          visibility: 'org',
          createdBy: USER_A,
        })
        .onConflictDoNothing();
      await tx
        .insert(moduleFlags)
        .values({
          id: flagId,
          orgId: ORG_A,
          scope: 'org',
          flags: { ai_tutor: false },
          updatedBy: USER_A,
        })
        .onConflictDoNothing();
    });

    const result = await withTenantContext(
      db,
      { orgId: ORG_B, userId: USER_B },
      async (tx) => {
        await tx.update(courseSchedules).set({ roomLabel: '越權' }).where(eq(courseSchedules.id, scheduleId));
        await tx
          .update(schoolCalendarEvents)
          .set({ title: '越權' })
          .where(eq(schoolCalendarEvents.id, eventId));
        await tx.update(moduleFlags).set({ flags: { ai_tutor: true } }).where(eq(moduleFlags.id, flagId));
        return {
          schedules: await tx.select().from(courseSchedules).where(eq(courseSchedules.id, scheduleId)),
          events: await tx.select().from(schoolCalendarEvents).where(eq(schoolCalendarEvents.id, eventId)),
          flags: await tx.select().from(moduleFlags).where(eq(moduleFlags.id, flagId)),
        };
      },
    );
    expect(result.schedules).toHaveLength(0);
    expect(result.events).toHaveLength(0);
    expect(result.flags).toHaveLength(0);

    const intact = await withTenantContext(
      db,
      { orgId: ORG_A, userId: USER_A },
      async (tx) => ({
        schedule: (await tx.select().from(courseSchedules).where(eq(courseSchedules.id, scheduleId)))[0],
        event: (await tx.select().from(schoolCalendarEvents).where(eq(schoolCalendarEvents.id, eventId)))[0],
        flag: (await tx.select().from(moduleFlags).where(eq(moduleFlags.id, flagId)))[0],
      }),
    );
    expect(intact.schedule?.roomLabel).toBe('302');
    expect(intact.event?.title).toBe('甲校運動會');
    expect(intact.flag?.flags).toEqual({ ai_tutor: false });

    // 新表都必須 FORCE ROW LEVEL SECURITY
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
    for (const table of ['course_schedules', 'school_calendar_events', 'module_flags']) {
      expect(tables, table).toContain(table);
    }
  });
});
