import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  communityAttachments,
  communityGroupMembers,
  communityGroups,
  courseEnrollments,
  courses,
  createDb,
  ensureCourseCommunityGroup,
  organizations,
  users,
  withTenantContext,
} from '@comclass/db';
import {
  createCommunityAuthorizer,
  createCommunityMessagePersister,
} from '../community-store.js';

describe('M8.2 Realtime 社群 DB authorizer／persister', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgId = randomUUID();
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const courseId = randomUUID();
  let groupId = '';

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: orgId,
      slug: `rt-comm-${orgId.slice(0, 8)}`,
      name: 'Realtime 社群學校',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.insert(users).values([
        { id: teacherId, orgId, email: `${teacherId}@rt.test`, displayName: '林老師', role: 'teacher' },
        { id: studentId, orgId, email: `${studentId}@rt.test`, displayName: '王同學', role: 'student' },
      ]);
      await tx.insert(courses).values({
        id: courseId,
        orgId,
        name: '即時課',
        subject: '自然',
        gradeBand: '高中',
        academicTerm: '115上',
        enrollCode: 'RT8201',
        createdBy: teacherId,
      });
      await tx.insert(courseEnrollments).values([
        { orgId, courseId, userId: teacherId, courseRole: 'teacher' },
        { orgId, courseId, userId: studentId, courseRole: 'student' },
      ]);
    });
    groupId = await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      const group = await ensureCourseCommunityGroup(tx, {
        orgId,
        courseId,
        courseName: '即時課',
        createdBy: teacherId,
      });
      return group.id;
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.delete(organizations).where(eq(organizations.id, orgId));
    }).catch(() => undefined);
    await pool.end();
  });

  it('授權檢查成員與模組開關；訊息寫入冪等且 DTO 完整', async () => {
    const authorize = createCommunityAuthorizer(db);
    const allowed = await authorize({
      sub: studentId,
      orgId,
      role: 'student',
      groupId,
    });
    expect(allowed.allowed).toBe(true);
    if (allowed.allowed) {
      expect(allowed.memberRole).toBe('student');
      expect(allowed.displayName).toBe('王同學');
      expect(allowed.mode).toBe('discussion');
      expect(allowed.isClosed).toBe(false);
    }
    const denied = await authorize({
      sub: randomUUID(),
      orgId,
      role: 'student',
      groupId,
    });
    expect(denied.allowed).toBe(false);
    const wrongOrg = await authorize({
      sub: studentId,
      orgId: randomUUID(),
      role: 'student',
      groupId,
    });
    expect(wrongOrg.allowed).toBe(false);

    const persist = createCommunityMessagePersister(db);
    const first = await persist({
      orgId,
      groupId,
      senderUserId: studentId,
      senderDisplayName: '王同學',
      senderRole: 'student',
      clientMutationId: 'rt-mut-1',
      content: '即時送出的訊息',
    });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.created).toBe(true);
      expect(first.message.content).toBe('即時送出的訊息');
      expect(first.message.senderDisplayName).toBe('王同學');
      expect(first.message.senderRole).toBe('student');
    }
    const dup = await persist({
      orgId,
      groupId,
      senderUserId: studentId,
      senderDisplayName: '王同學',
      senderRole: 'student',
      clientMutationId: 'rt-mut-1',
      content: '重送',
    });
    expect(dup.ok).toBe(true);
    if (dup.ok && first.ok) {
      expect(dup.created).toBe(false);
      expect(dup.message.id).toBe(first.message.id);
    }
    const empty = await persist({
      orgId,
      groupId,
      senderUserId: studentId,
      senderDisplayName: '王同學',
      senderRole: 'student',
      clientMutationId: 'rt-mut-2',
      content: '   ',
    });
    expect(empty.ok).toBe(false);

    // 附件不可重複綁定；failed 附件不可發送
    const attachmentId = randomUUID();
    const failedAttachmentId = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.insert(communityAttachments).values([
        {
          id: attachmentId,
          orgId,
          groupId,
          uploaderUserId: studentId,
          kind: 'file',
          fileName: 'note.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 100,
          originalKey: 'quarantine/test/note.pdf',
          s3Key: `community/${orgId}/${attachmentId}`,
          status: 'ready',
        },
        {
          id: failedAttachmentId,
          orgId,
          groupId,
          uploaderUserId: studentId,
          kind: 'file',
          fileName: 'bad.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 100,
          originalKey: 'quarantine/test/bad.pdf',
          status: 'failed',
        },
      ]);
    });
    const bound = await persist({
      orgId,
      groupId,
      senderUserId: studentId,
      senderDisplayName: '王同學',
      senderRole: 'student',
      clientMutationId: 'rt-mut-attach-1',
      content: '附件訊息',
      attachmentIds: [attachmentId],
    });
    expect(bound.ok).toBe(true);
    const rebound = await persist({
      orgId,
      groupId,
      senderUserId: studentId,
      senderDisplayName: '王同學',
      senderRole: 'student',
      clientMutationId: 'rt-mut-attach-2',
      content: '重複綁定',
      attachmentIds: [attachmentId],
    });
    expect(rebound.ok).toBe(false);
    if (!rebound.ok) expect(rebound.code).toBe('CONFLICT');
    const failedSend = await persist({
      orgId,
      groupId,
      senderUserId: studentId,
      senderDisplayName: '王同學',
      senderRole: 'student',
      clientMutationId: 'rt-mut-attach-3',
      content: '失敗附件',
      attachmentIds: [failedAttachmentId],
    });
    expect(failedSend.ok).toBe(false);
    if (!failedSend.ok) expect(failedSend.code).toBe('CONFLICT');

    const groupRows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(communityGroups).where(eq(communityGroups.id, groupId)),
    );
    expect(groupRows[0]?.id).toBe(groupId);
    const memberRows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx
        .select()
        .from(communityGroupMembers)
        .where(eq(communityGroupMembers.groupId, groupId)),
    );
    expect(memberRows).toHaveLength(2);
  });
});
