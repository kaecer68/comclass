import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  assignmentDistributions,
  assignmentGroupMembers,
  assignmentGroups,
  assignmentReminders,
  assignments,
  courseEnrollments,
  courses,
  createDb,
  gradeAuditLogs,
  gradeEntries,
  organizations,
  peerReviewAssignments,
  peerReviews,
  rubricTemplates,
  submissionVersions,
  submissions,
  users,
  withTenantContext,
} from '../index.js';

describe('M8.5-A DB：12 張表 RLS、繳交互斥與唯一索引', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgA = randomUUID();
  const orgB = randomUUID();
  const teacherA = randomUUID();
  const studentA = randomUUID();
  const studentA2 = randomUUID();
  const teacherB = randomUUID();
  const courseA = randomUUID();
  const assignmentA = randomUUID();
  const distA = randomUUID();

  afterAll(async () => {
    for (const orgId of [orgA, orgB]) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  it('forces RLS on all 12 M8.5-A tables and isolates orgs', async () => {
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
      'rubric_templates',
      'assignments',
      'assignment_distributions',
      'assignment_groups',
      'assignment_group_members',
      'submissions',
      'submission_versions',
      'grade_entries',
      'grade_audit_logs',
      'peer_review_assignments',
      'peer_reviews',
      'assignment_reminders',
    ]) {
      expect(tables, table).toContain(table);
    }

    await db.insert(organizations).values([
      { id: orgA, slug: `m85-a-${orgA.slice(0, 8)}`, name: '作業學校A', plan: 'free_edu', settingsJson: {} },
      { id: orgB, slug: `m85-b-${orgB.slice(0, 8)}`, name: '作業學校B', plan: 'free_edu', settingsJson: {} },
    ]);
    for (const [orgId, userId, role, name] of [
      [orgA, teacherA, 'teacher', '甲師'],
      [orgA, studentA, 'student', '甲生一'],
      [orgA, studentA2, 'student', '甲生二'],
      [orgB, teacherB, 'teacher', '乙師'],
    ] as const) {
      await withTenantContext(db, { orgId, userId }, async (tx) => {
        await tx.insert(users).values({
          id: userId,
          orgId,
          email: `${userId}@m85.test`,
          displayName: name,
          role,
        });
      });
    }
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(courses).values({
        id: courseA,
        orgId: orgA,
        name: '甲班國文',
        subject: '國文',
        gradeBand: '國中',
        academicTerm: '115上',
        enrollCode: 'M85A01',
        createdBy: teacherA,
      });
      await tx.insert(courseEnrollments).values([
        { orgId: orgA, courseId: courseA, userId: teacherA, courseRole: 'teacher' },
        { orgId: orgA, courseId: courseA, userId: studentA, courseRole: 'student' },
        { orgId: orgA, courseId: courseA, userId: studentA2, courseRole: 'student' },
      ]);
      await tx.insert(assignments).values({
        id: assignmentA,
        orgId: orgA,
        teacherId: teacherA,
        title: '第一份作業',
        description: '說明',
      });
      await tx.insert(assignmentDistributions).values({
        id: distA,
        orgId: orgA,
        assignmentId: assignmentA,
        courseId: courseA,
        dueAt: new Date(Date.now() + 86400000),
      });
    });

    const seenByB = await withTenantContext(db, { orgId: orgB, userId: teacherB }, async (tx) => {
      const rows = await tx.select().from(assignments).where(eq(assignments.id, assignmentA));
      const update = await tx
        .update(assignments)
        .set({ title: '越權修改' })
        .where(eq(assignments.id, assignmentA))
        .returning();
      return { rows, update };
    });
    expect(seenByB.rows).toHaveLength(0);
    expect(seenByB.update).toHaveLength(0);
  });

  it('enforces submissions owner check and partial unique indexes', async () => {
    const subA = randomUUID();
    await withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
      await tx.insert(submissions).values({
        id: subA,
        orgId: orgA,
        distributionId: distA,
        studentId: studentA,
        status: 'submitted',
      });
    });
    await expect(
      withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
        await tx.insert(submissions).values({
          orgId: orgA,
          distributionId: distA,
          studentId: null,
          groupId: null,
          status: 'submitted',
        });
      }),
    ).rejects.toThrow();
    await expect(
      withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
        await tx.insert(submissions).values({
          orgId: orgA,
          distributionId: distA,
          studentId: studentA,
          status: 'submitted',
        });
      }),
    ).rejects.toThrow();
    const rows = await withTenantContext(db, { orgId: orgA, userId: teacherA }, (tx) =>
      tx.select().from(submissions).where(eq(submissions.id, subA)),
    );
    expect(rows).toHaveLength(1);
  });

  it('supports group submissions, unique group member and submission versions', async () => {
    const groupId = randomUUID();
    const groupSubId = randomUUID();
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(assignmentGroups).values({
        id: groupId,
        orgId: orgA,
        distributionId: distA,
        groupName: '第一組',
      });
      await tx.insert(assignmentGroupMembers).values([
        { orgId: orgA, groupId, studentId: studentA, isRepresentative: true },
        { orgId: orgA, groupId, studentId: studentA2, isRepresentative: false },
      ]);
      await tx.insert(submissions).values({
        id: groupSubId,
        orgId: orgA,
        distributionId: distA,
        groupId,
        status: 'submitted',
      });
      await tx.insert(submissionVersions).values({
        orgId: orgA,
        submissionId: groupSubId,
        versionNo: 1,
        uploadedBy: studentA,
        fileName: '作品.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 1024,
      });
    });
    await expect(
      withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
        await tx.insert(submissionVersions).values({
          orgId: orgA,
          submissionId: groupSubId,
          versionNo: 1,
          uploadedBy: studentA,
          fileName: '重複版本.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
        });
      }),
    ).rejects.toThrow();
    await expect(
      withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
        await tx.insert(assignmentGroupMembers).values({
          orgId: orgA,
          groupId,
          studentId: studentA,
          isRepresentative: false,
        });
      }),
    ).rejects.toThrow();
  });

  it('enforces unique grade entries and peer review assignment uniqueness', async () => {
    const subRows = await withTenantContext(db, { orgId: orgA, userId: teacherA }, (tx) =>
      tx
        .select()
        .from(submissions)
        .where(and(eq(submissions.distributionId, distA), eq(submissions.studentId, studentA))),
    );
    const subId = subRows[0]!.id;
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(gradeEntries).values({
        orgId: orgA,
        distributionId: distA,
        studentId: studentA,
        submissionId: subId,
        gradingStatus: 'ungraded',
      });
    });
    await expect(
      withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
        await tx.insert(gradeEntries).values({
          orgId: orgA,
          distributionId: distA,
          studentId: studentA,
        });
      }),
    ).rejects.toThrow();

    const assignmentRow = await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      const inserted = await tx
        .insert(peerReviewAssignments)
        .values({
          orgId: orgA,
          distributionId: distA,
          reviewerStudentId: studentA,
          targetSubmissionId: subId,
          blindLabel: '作品 #A1',
        })
        .returning();
      return inserted[0]!;
    });
    await expect(
      withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
        await tx.insert(peerReviewAssignments).values({
          orgId: orgA,
          distributionId: distA,
          reviewerStudentId: studentA,
          targetSubmissionId: subId,
          blindLabel: '作品 #A2',
        });
      }),
    ).rejects.toThrow();
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(peerReviews).values({
        orgId: orgA,
        peerReviewAssignmentId: assignmentRow.id,
        rubricSelections: {},
        comment: '完成',
      });
    });
    await expect(
      withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
        await tx.insert(peerReviews).values({
          orgId: orgA,
          peerReviewAssignmentId: assignmentRow.id,
          rubricSelections: {},
          comment: '重複',
        });
      }),
    ).rejects.toThrow();
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(assignmentReminders).values({
        orgId: orgA,
        distributionId: distA,
        sentBy: teacherA,
        targetStudentIds: [studentA2],
        message: '請儘快繳交',
      });
      await tx.insert(gradeAuditLogs).values({
        orgId: orgA,
        gradeEntryId: (await tx.select().from(gradeEntries).where(eq(gradeEntries.studentId, studentA)))[0]!.id,
        actorId: teacherA,
        beforeScore: 80,
        afterScore: 85,
        reason: '重新核對',
      });
    });
    expect(rubricTemplates).toBeDefined();
  });
});
