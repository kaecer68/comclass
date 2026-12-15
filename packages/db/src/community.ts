import { and, eq, inArray } from 'drizzle-orm';
import {
  communityGroupMembers,
  communityGroups,
  communityMessages,
  courseEnrollments,
  courses,
  sessions,
  sessionParticipants,
} from './schema.js';
import type { TenantTransaction } from './tenant.js';

export type CommunityGroupRow = typeof communityGroups.$inferSelect;
export type CommunityGroupMemberRow = typeof communityGroupMembers.$inferSelect;
export type CommunityMessageRow = typeof communityMessages.$inferSelect;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

export function isCommunityGroupClosed(
  group: Pick<CommunityGroupRow, 'autoCloseAt'>,
  now: Date = new Date(),
): boolean {
  return group.autoCloseAt !== null && group.autoCloseAt.getTime() <= now.getTime();
}

export async function syncCommunityGroupMembersFromCourse(
  tx: TenantTransaction,
  input: { orgId: string; groupId: string; courseId: string },
): Promise<void> {
  const enrollments = await tx
    .select({ userId: courseEnrollments.userId, courseRole: courseEnrollments.courseRole })
    .from(courseEnrollments)
    .where(eq(courseEnrollments.courseId, input.courseId));
  if (enrollments.length === 0) return;
  await tx
    .insert(communityGroupMembers)
    .values(
      enrollments.map((enrollment) => ({
        orgId: input.orgId,
        groupId: input.groupId,
        userId: enrollment.userId,
        memberRole:
          enrollment.courseRole === 'student'
            ? ('student' as const)
            : ('teacher' as const),
      })),
    )
    .onConflictDoNothing();
}

export async function ensureCourseCommunityGroup(
  tx: TenantTransaction,
  input: {
    orgId: string;
    courseId: string;
    courseName?: string;
    createdBy?: string | null;
  },
): Promise<CommunityGroupRow> {
  const existing = await tx
    .select()
    .from(communityGroups)
    .where(
      and(
        eq(communityGroups.orgId, input.orgId),
        eq(communityGroups.courseId, input.courseId),
      ),
    );
  let group = existing[0];
  if (!group) {
    let courseName = input.courseName;
    if (!courseName) {
      const courseRows = await tx
        .select({ name: courses.name })
        .from(courses)
        .where(eq(courses.id, input.courseId));
      courseName = courseRows[0]?.name;
    }
    if (!courseName) throw new Error('找不到課程，無法建立交流群組');
    try {
      const inserted = await tx
        .insert(communityGroups)
        .values({
          orgId: input.orgId,
          courseId: input.courseId,
          kind: 'course',
          name: `${courseName} 交流群組`,
          createdBy: input.createdBy ?? null,
        })
        .returning();
      group = inserted[0];
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    if (!group) {
      const retry = await tx
        .select()
        .from(communityGroups)
        .where(
          and(
            eq(communityGroups.orgId, input.orgId),
            eq(communityGroups.courseId, input.courseId),
          ),
        );
      group = retry[0];
    }
  }
  if (!group) {
    throw new Error('無法建立課程交流群組');
  }
  await syncCommunityGroupMembersFromCourse(tx, {
    orgId: input.orgId,
    groupId: group.id,
    courseId: input.courseId,
  });
  if (input.createdBy) {
    const existingMember = await tx
      .select({ id: communityGroupMembers.id })
      .from(communityGroupMembers)
      .where(
        and(
          eq(communityGroupMembers.groupId, group.id),
          eq(communityGroupMembers.userId, input.createdBy),
        ),
      );
    if (!existingMember[0]) {
      await tx
        .insert(communityGroupMembers)
        .values({
          orgId: input.orgId,
          groupId: group.id,
          userId: input.createdBy,
          memberRole: 'teacher',
        })
        .onConflictDoNothing();
    }
  }
  return group;
}

export async function ensureCourseCommunityGroupForUserEnrollments(
  tx: TenantTransaction,
  input: { orgId: string; userId: string },
): Promise<void> {
  const enrollments = await tx
    .select({ courseId: courseEnrollments.courseId })
    .from(courseEnrollments)
    .where(eq(courseEnrollments.userId, input.userId));
  const courseIds = new Set(enrollments.map((row) => row.courseId));
  const createdCourses = await tx
    .select({ id: courses.id })
    .from(courses)
    .where(and(eq(courses.orgId, input.orgId), eq(courses.createdBy, input.userId)));
  for (const course of createdCourses) courseIds.add(course.id);
  if (courseIds.size === 0) return;
  const courseRows = await tx
    .select({ id: courses.id, createdBy: courses.createdBy })
    .from(courses)
    .where(
      and(
        eq(courses.orgId, input.orgId),
        inArray(courses.id, [...courseIds]),
      ),
    );
  const creatorByCourse = new Map(courseRows.map((row) => [row.id, row.createdBy]));
  for (const courseId of courseIds) {
    await ensureCourseCommunityGroup(tx, {
      orgId: input.orgId,
      courseId,
      createdBy: creatorByCourse.get(courseId) ?? null,
    });
  }
}

export async function ensureCommunityGroupForSession(
  tx: TenantTransaction,
  input: {
    orgId: string;
    sessionId: string;
    name?: string;
    createdBy: string;
  },
): Promise<CommunityGroupRow | null> {
  const existing = await tx
    .select()
    .from(communityGroups)
    .where(
      and(
        eq(communityGroups.orgId, input.orgId),
        eq(communityGroups.sessionId, input.sessionId),
      ),
    );
  if (existing[0]) return existing[0];
  const sessionRows = await tx
    .select({
      id: sessions.id,
      lessonSnapshotJson: sessions.lessonSnapshotJson,
      leadTeacherId: sessions.leadTeacherId,
    })
    .from(sessions)
    .where(eq(sessions.id, input.sessionId));
  const session = sessionRows[0];
  if (!session) return null;
  const title = input.name?.trim() || '課堂交流群組';
  const inserted = await tx
    .insert(communityGroups)
    .values({
      orgId: input.orgId,
      sessionId: input.sessionId,
      kind: 'class',
      name: `${title} 交流群組`,
      createdBy: input.createdBy,
    })
    .returning();
  const group = inserted[0];
  if (!group) return null;
  const participants = await tx
    .select({ userId: sessionParticipants.userId, nodeRole: sessionParticipants.nodeRole })
    .from(sessionParticipants)
    .where(eq(sessionParticipants.sessionId, input.sessionId));
  const memberRows = new Map<string, 'teacher' | 'student'>();
  memberRows.set(input.createdBy, 'teacher');
  memberRows.set(session.leadTeacherId, 'teacher');
  for (const participant of participants) {
    if (!participant.userId) continue;
    if (participant.nodeRole === 'observer' || participant.nodeRole === 'projector') continue;
    const role =
      participant.nodeRole === 'lead' || participant.nodeRole === 'co_teacher'
        ? ('teacher' as const)
        : ('student' as const);
    if (!memberRows.has(participant.userId) || role === 'teacher') {
      memberRows.set(participant.userId, role);
    }
  }
  if (memberRows.size > 0) {
    await tx
      .insert(communityGroupMembers)
      .values(
        [...memberRows.entries()].map(([userId, memberRole]) => ({
          orgId: input.orgId,
          groupId: group.id,
          userId,
          memberRole,
        })),
      )
      .onConflictDoNothing();
  }
  return group;
}

export async function insertCommunityMessage(
  tx: TenantTransaction,
  input: {
    orgId: string;
    groupId: string;
    senderUserId: string | null;
    kind: 'message' | 'announcement' | 'system';
    content: string;
    clientMutationId?: string | null;
    metaJson?: Record<string, unknown>;
  },
): Promise<{ message: CommunityMessageRow; created: boolean }> {
  if (input.clientMutationId && input.senderUserId) {
    const existing = await tx
      .select()
      .from(communityMessages)
      .where(
        and(
          eq(communityMessages.groupId, input.groupId),
          eq(communityMessages.senderUserId, input.senderUserId),
          eq(communityMessages.clientMutationId, input.clientMutationId),
        ),
      );
    if (existing[0]) return { message: existing[0], created: false };
  }
  try {
    const inserted = await tx
      .insert(communityMessages)
      .values({
        orgId: input.orgId,
        groupId: input.groupId,
        senderUserId: input.senderUserId,
        kind: input.kind,
        content: input.content,
        clientMutationId: input.clientMutationId ?? null,
        metaJson: input.metaJson ?? {},
      })
      .returning();
    return { message: inserted[0]!, created: true };
  } catch (error) {
    if (isUniqueViolation(error) && input.clientMutationId && input.senderUserId) {
      const existing = await tx
        .select()
        .from(communityMessages)
        .where(
          and(
            eq(communityMessages.groupId, input.groupId),
            eq(communityMessages.senderUserId, input.senderUserId),
            eq(communityMessages.clientMutationId, input.clientMutationId),
          ),
        );
      if (existing[0]) return { message: existing[0], created: false };
    }
    throw error;
  }
}

export async function ensureCommunityGroupForEndedSession(
  tx: TenantTransaction,
  input: { orgId: string; sessionId: string },
): Promise<void> {
  const rows = await tx
    .select({ courseId: sessions.courseId, leadTeacherId: sessions.leadTeacherId })
    .from(sessions)
    .where(eq(sessions.id, input.sessionId));
  const session = rows[0];
  if (!session?.courseId) return;
  await ensureCourseCommunityGroup(tx, {
    orgId: input.orgId,
    courseId: session.courseId,
    createdBy: session.leadTeacherId,
  });
}
