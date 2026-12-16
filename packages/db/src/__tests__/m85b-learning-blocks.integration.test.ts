import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import {
  courseEnrollments,
  courses,
  createDb,
  errorNotebookEntries,
  errorReviewLogs,
  organizations,
  selfAssessmentAttempts,
  selfAssessmentQuestions,
  selfAssessments,
  selfDirectedLogs,
  selfDirectedPlanRevisions,
  selfDirectedPlans,
  users,
  withTenantContext,
} from '../index.js';

describe('M8.5-B DB：10 張表 FORCE RLS 與跨租戶隔離', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgA = randomUUID();
  const orgB = randomUUID();
  const teacherA = randomUUID();
  const studentA = randomUUID();
  const teacherB = randomUUID();
  const courseA = randomUUID();
  const planA = randomUUID();
  const entryA = randomUUID();
  const assessmentA = randomUUID();

  afterAll(async () => {
    for (const orgId of [orgA, orgB]) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  it('forces RLS on all 10 M8.5-B tables and isolates orgs', async () => {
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
      'self_directed_plans',
      'self_directed_plan_revisions',
      'self_directed_logs',
      'self_directed_exports',
      'error_notebook_entries',
      'error_review_logs',
      'self_assessments',
      'self_assessment_questions',
      'self_assessment_attempts',
      'error_notebook_print_exports',
    ]) {
      expect(tables, table).toContain(table);
    }

    await db.insert(organizations).values([
      { id: orgA, slug: `m85b-a-${orgA.slice(0, 8)}`, name: '學習學校A', plan: 'free_edu', settingsJson: {} },
      { id: orgB, slug: `m85b-b-${orgB.slice(0, 8)}`, name: '學習學校B', plan: 'free_edu', settingsJson: {} },
    ]);
    for (const [orgId, userId, role, name] of [
      [orgA, teacherA, 'teacher', '甲師'],
      [orgA, studentA, 'student', '甲生'],
      [orgB, teacherB, 'teacher', '乙師'],
    ] as const) {
      await withTenantContext(db, { orgId, userId }, async (tx) => {
        await tx.insert(users).values({
          id: userId,
          orgId,
          email: `${userId}@m85b.test`,
          displayName: name,
          role,
        });
      });
    }
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(courses).values({
        id: courseA,
        orgId: orgA,
        name: '高二乙班',
        subject: '數學',
        gradeBand: '高中',
        academicTerm: '115上',
        enrollCode: 'M85B01',
        createdBy: teacherA,
      });
      await tx.insert(courseEnrollments).values([
        { orgId: orgA, courseId: courseA, userId: teacherA, courseRole: 'teacher' },
        { orgId: orgA, courseId: courseA, userId: studentA, courseRole: 'student' },
      ]);
      await tx.insert(selfDirectedPlans).values({
        id: planA,
        orgId: orgA,
        studentId: studentA,
        courseId: courseA,
        advisorTeacherId: teacherA,
        academicTerm: '115上',
        category: 'coding',
        title: '用 Python 做校園氣象小工具',
        status: 'pending_approval',
      });
      await tx.insert(selfDirectedPlanRevisions).values({
        orgId: orgA,
        planId: planA,
        actorId: studentA,
        revisionType: 'student_revision',
        reason: '縮小範圍',
      });
      await tx.insert(selfDirectedLogs).values({
        id: randomUUID(),
        orgId: orgA,
        planId: planA,
        studentId: studentA,
        weekNo: 1,
        hoursSpent: 2,
        moodStatus: 'smooth',
        summary: '完成環境安裝',
      });
      await tx.insert(errorNotebookEntries).values({
        id: entryA,
        orgId: orgA,
        studentId: studentA,
        subject: '數學',
        unitName: '多項式',
        title: '餘式定理',
        causes: ['觀念模糊'],
      });
      await tx.insert(errorReviewLogs).values({
        orgId: orgA,
        entryId: entryA,
        studentId: studentA,
        outcome: 'mastered',
      });
      await tx.insert(selfAssessments).values({
        id: assessmentA,
        orgId: orgA,
        courseId: courseA,
        createdBy: teacherA,
        subject: '數學',
        unitName: '多項式',
        title: '多項式自我檢核',
      });
      const q = await tx
        .insert(selfAssessmentQuestions)
        .values({
          orgId: orgA,
          assessmentId: assessmentA,
          orderIndex: 0,
          conceptTag: '餘式定理',
          stem: 'f(x) 除以 x-2 的餘式為？',
          options: ['f(2)', 'f(-2)'],
          correctIndex: 0,
        })
        .returning();
      await tx.insert(selfAssessmentAttempts).values({
        orgId: orgA,
        assessmentId: assessmentA,
        studentId: studentA,
        answers: { [q[0]!.id]: 1 },
        correctCount: 0,
        totalCount: 1,
        wrongQuestionIds: [q[0]!.id],
      });
    });

    const seenByB = await withTenantContext(db, { orgId: orgB, userId: teacherB }, async (tx) => {
      const plans = await tx.select().from(selfDirectedPlans).where(eq(selfDirectedPlans.id, planA));
      const entries = await tx
        .select()
        .from(errorNotebookEntries)
        .where(eq(errorNotebookEntries.id, entryA));
      const update = await tx
        .update(selfDirectedPlans)
        .set({ title: '越權修改' })
        .where(eq(selfDirectedPlans.id, planA))
        .returning();
      return { plans, entries, update };
    });
    expect(seenByB.plans).toHaveLength(0);
    expect(seenByB.entries).toHaveLength(0);
    expect(seenByB.update).toHaveLength(0);
  });
});
