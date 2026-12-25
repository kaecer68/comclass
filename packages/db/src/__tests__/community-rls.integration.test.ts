import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  communityAttachments,
  communityGroupMembers,
  communityGroups,
  communityMessages,
  communityPins,
  communityGroupUserPrefs,
  courseEnrollments,
  courses,
  createDb,
  ensureCourseCommunityGroup,
  insertCommunityMessage,
  organizations,
  userCourseVisualPrefs,
  users,
  withTenantContext,
} from '../index.js';

describe('M7.8 R3＋M8.2 DB：RLS、社群群組與置頂上限', () => {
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

  afterAll(async () => {
    for (const orgId of [orgA, orgB]) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  it('forces RLS on new tenant tables and isolates orgs', async () => {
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
      'community_groups',
      'community_group_members',
      'community_messages',
      'community_attachments',
      'community_pins',
      'community_group_user_prefs',
      'user_course_visual_prefs',
    ]) {
      expect(tables, table).toContain(table);
    }

    await db.insert(organizations).values([
      { id: orgA, slug: `rls-a-${orgA.slice(0, 8)}`, name: '學校A', plan: 'free_edu', settingsJson: {} },
      { id: orgB, slug: `rls-b-${orgB.slice(0, 8)}`, name: '學校B', plan: 'free_edu', settingsJson: {} },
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
          email: `${userId}@rls.test`,
          displayName: name,
          role,
        });
      });
    }
    await withTenantContext(db, { orgId: orgA, userId: teacherA }, async (tx) => {
      await tx.insert(courses).values({
        id: courseA,
        orgId: orgA,
        name: '甲班自然',
        subject: '自然',
        gradeBand: '國中',
        academicTerm: '115上',
        enrollCode: 'RLS8201',
        createdBy: teacherA,
      });
      await tx.insert(courseEnrollments).values([
        { orgId: orgA, courseId: courseA, userId: teacherA, courseRole: 'teacher' },
        { orgId: orgA, courseId: courseA, userId: studentA, courseRole: 'student' },
      ]);
    });

    const group = await withTenantContext(db, { orgId: orgA, userId: teacherA }, (tx) =>
      ensureCourseCommunityGroup(tx, {
        orgId: orgA,
        courseId: courseA,
        courseName: '甲班自然',
        createdBy: teacherA,
      }),
    );
    expect(group.kind).toBe('course');
    const again = await withTenantContext(db, { orgId: orgA, userId: teacherA }, (tx) =>
      ensureCourseCommunityGroup(tx, {
        orgId: orgA,
        courseId: courseA,
        courseName: '甲班自然',
        createdBy: teacherA,
      }),
    );
    expect(again.id).toBe(group.id);
    const members = await withTenantContext(db, { orgId: orgA, userId: teacherA }, (tx) =>
      tx.select().from(communityGroupMembers).where(eq(communityGroupMembers.groupId, group.id)),
    );
    expect(members.map((m) => m.userId).sort()).toEqual([teacherA, studentA].sort());

    const seenByB = await withTenantContext(db, { orgId: orgB, userId: teacherB }, async (tx) => {
      const rows = await tx.select().from(communityGroups).where(eq(communityGroups.id, group.id));
      const update = await tx
        .update(communityGroups)
        .set({ name: '越權改名' })
        .where(eq(communityGroups.id, group.id))
        .returning();
      return { rows, update };
    });
    expect(seenByB.rows).toHaveLength(0);
    expect(seenByB.update).toHaveLength(0);
  });

  it('inserts messages idempotently and enforces student pin limit 2', async () => {
    const groupRows = await withTenantContext(db, { orgId: orgA, userId: teacherA }, (tx) =>
      tx
        .select()
        .from(communityGroups)
        .where(and(eq(communityGroups.orgId, orgA), eq(communityGroups.courseId, courseA))),
    );
    const group = groupRows[0]!;
    const first = await withTenantContext(db, { orgId: orgA, userId: studentA }, (tx) =>
      insertCommunityMessage(tx, {
        orgId: orgA,
        groupId: group.id,
        senderUserId: studentA,
        kind: 'message',
        content: '第一則',
        clientMutationId: 'mutation-1',
      }),
    );
    expect(first.created).toBe(true);
    const dup = await withTenantContext(db, { orgId: orgA, userId: studentA }, (tx) =>
      insertCommunityMessage(tx, {
        orgId: orgA,
        groupId: group.id,
        senderUserId: studentA,
        kind: 'message',
        content: '重送',
        clientMutationId: 'mutation-1',
      }),
    );
    expect(dup.created).toBe(false);
    expect(dup.message.id).toBe(first.message.id);

    const messages = [];
    for (const content of ['第二則', '第三則']) {
      const result = await withTenantContext(db, { orgId: orgA, userId: studentA }, (tx) =>
        insertCommunityMessage(tx, {
          orgId: orgA,
          groupId: group.id,
          senderUserId: studentA,
          kind: 'message',
          content,
          clientMutationId: `mutation-${content}`,
        }),
      );
      messages.push(result.message);
    }
    const allMessages = [first.message, ...messages];
    await withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
      for (const message of allMessages.slice(0, 2)) {
        await tx.insert(communityPins).values({
          orgId: orgA,
          groupId: group.id,
          targetType: 'message',
          targetMessageId: message.id,
          pinnedByUserId: studentA,
          pinnedByRole: 'student',
        });
      }
    });
    await expect(
      withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
        await tx.insert(communityPins).values({
          orgId: orgA,
          groupId: group.id,
          targetType: 'message',
          targetMessageId: allMessages[2]!.id,
          pinnedByUserId: studentA,
          pinnedByRole: 'student',
        });
      }),
    ).rejects.toThrow();
    const pins = await withTenantContext(db, { orgId: orgA, userId: studentA }, (tx) =>
      tx.select().from(communityPins).where(eq(communityPins.groupId, group.id)),
    );
    expect(pins).toHaveLength(2);

    // 其他新表可寫入且受 RLS 保護
    await withTenantContext(db, { orgId: orgA, userId: studentA }, async (tx) => {
      await tx.insert(communityGroupUserPrefs).values({
        orgId: orgA,
        groupId: group.id,
        userId: studentA,
        sortOrder: 1,
        stickyNoteText: '待複習',
        stickyNoteColor: 'amber',
      });
      await tx.insert(userCourseVisualPrefs).values({
        orgId: orgA,
        userId: studentA,
        courseId: courseA,
        colorKey: 'sky',
        memoLabel: '自然課',
      });
      await tx.insert(communityAttachments).values({
        orgId: orgA,
        groupId: group.id,
        uploaderUserId: studentA,
        kind: 'voice',
        fileName: 'voice.webm',
        mimeType: 'audio/webm',
        sizeBytes: 100,
        durationMs: 1200,
        originalKey: 'quarantine/community/test/voice',
        status: 'pending',
      });
      await tx.insert(communityMessages).values({
        orgId: orgA,
        groupId: group.id,
        senderUserId: null,
        kind: 'system',
        content: '系統通知',
      });
    });
  });
});
