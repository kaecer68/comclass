import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateParentLinkSchema,
  ParentLinkSchema,
  ParentOverviewSchema,
  ReviewParentLinkSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateParentLinkInput,
  ParentChildSummary,
  ParentLink,
  ReviewParentLinkInput,
  SessionListItem,
} from '@comclass/contracts';
import {
  auditLogs,
  courseEnrollments,
  courses,
  lessons,
  parentStudentLinks,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database, TenantTransaction } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireOrgAdmin } from '../auth/guard.js';

const LinkParamsSchema = z.object({ id: z.string().uuid() });

type LinkRow = typeof parentStudentLinks.$inferSelect;
type UserRow = typeof users.$inferSelect;
type CourseRow = typeof courses.$inferSelect;
type SessionRow = typeof sessions.$inferSelect;

function linkDto(row: LinkRow, parent: UserRow, student: UserRow): ParentLink {
  return {
    id: row.id,
    orgId: row.orgId,
    parentUserId: row.parentUserId,
    parentDisplayName: parent.displayName,
    parentEmail: parent.email,
    studentUserId: row.studentUserId,
    studentDisplayName: student.displayName,
    studentEmail: student.email,
    status: row.status,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function findUser(
  tx: TenantTransaction,
  orgId: string,
  input: { userId?: string; email?: string; role: 'parent' | 'student' },
): Promise<UserRow> {
  const field = input.userId
    ? eq(users.id, input.userId)
    : eq(users.email, (input.email ?? '').trim().toLowerCase());
  const rows = await tx
    .select()
    .from(users)
    .where(and(eq(users.orgId, orgId), field));
  const user = rows[0];
  // 統一錯誤訊息：不得以「不存在」vs「角色不符」區分枚舉機構內 email
  if (!user || user.role !== input.role) {
    throw new AppError('NOT_FOUND', '找不到對應的家長或學生，請確認電子郵件', 404);
  }
  return user;
}

// 家長自行申請且尚未核准時，不回傳目標學生的真實姓名與 Email（防枚舉）
function redactPendingForParent(dto: ParentLink, requesterIsParent: boolean): ParentLink {
  if (!requesterIsParent || dto.status !== 'pending') return dto;
  return { ...dto, studentDisplayName: null, studentEmail: null };
}

function sessionItem(
  session: SessionRow,
  course: CourseRow | undefined,
  lessonTitle: string,
): SessionListItem {
  return {
    id: session.id,
    lessonId: session.lessonId,
    lessonTitle,
    courseId: session.courseId,
    courseName: course?.name ?? null,
    status: session.status,
    joinCode: session.joinCode,
    activeBlockId: session.activeBlockId,
    scheduledAt: session.scheduledAt?.toISOString() ?? null,
    startedAt: session.startedAt?.toISOString() ?? null,
    endedAt: session.endedAt?.toISOString() ?? null,
    createdAt: session.createdAt.toISOString(),
  };
}

export function registerParentRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
): void {
  app.post(
    '/api/v1/parent-links',
    { schema: { body: CreateParentLinkSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      // 僅家長（自行申請）與機構管理員可建立綁定；學生／教師不可替他人申請
      if (auth.role !== 'parent' && auth.role !== 'org_admin' && auth.role !== 'super_admin') {
        throw new AppError('FORBIDDEN', '僅家長或機構管理員可申請親子綁定', 403);
      }
      const body = request.body as CreateParentLinkInput;
      // 家長申請時綁定對象強制為本人，不得代指定其他家長
      const parentRef =
        auth.role === 'parent'
          ? { userId: auth.sub }
          : (() => {
              if (!body.parentUserId && !body.parentEmail) {
                throw new AppError(
                  'VALIDATION_ERROR',
                  '管理員代申請時請提供家長使用者 ID 或電子郵件',
                  400,
                );
              }
              return { userId: body.parentUserId, email: body.parentEmail };
            })();
      const studentRef = { userId: body.studentUserId, email: body.studentEmail };

      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const parent = await findUser(tx, auth.orgId, { ...parentRef, role: 'parent' });
          const student = await findUser(tx, auth.orgId, { ...studentRef, role: 'student' });
          if (parent.id === student.id) {
            throw new AppError('VALIDATION_ERROR', '不可將自己綁定為自己的孩子', 400);
          }
          let row = (
            await tx
              .select()
              .from(parentStudentLinks)
              .where(
                and(
                  eq(parentStudentLinks.orgId, auth.orgId),
                  eq(parentStudentLinks.parentUserId, parent.id),
                  eq(parentStudentLinks.studentUserId, student.id),
                ),
              )
          )[0];

          if (!row) {
            const inserted = await tx
              .insert(parentStudentLinks)
              .values({
                orgId: auth.orgId,
                parentUserId: parent.id,
                studentUserId: student.id,
                status: 'pending',
              })
              .returning();
            row = inserted[0];
          } else if (row.status === 'revoked') {
            // 曾遭撤銷的綁定重新提出申請
            const updated = await tx
              .update(parentStudentLinks)
              .set({ status: 'pending', approvedBy: null, approvedAt: null })
              .where(eq(parentStudentLinks.id, row.id))
              .returning();
            row = updated[0];
          }
          if (!row) throw new AppError('INTERNAL_ERROR', '建立親子綁定失敗', 500);
          return { row, parent, student };
        },
      );
      const dto = linkDto(result.row, result.parent, result.student);
      return reply
        .status(201)
        .send(
          ParentLinkSchema.parse(redactPendingForParent(dto, auth.role === 'parent')),
        );
    },
  );

  app.get('/api/v1/parent-links', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    // 僅家長（查自己的綁定）與機構管理員（查全校待審）可讀取；教師／學生一律 403
    if (
      auth.role !== 'parent' &&
      auth.role !== 'org_admin' &&
      auth.role !== 'super_admin'
    ) {
      throw new AppError('FORBIDDEN', '僅家長或機構管理員可查詢親子綁定', 403);
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const linkRows = await tx
          .select()
          .from(parentStudentLinks)
          .where(
            auth.role === 'parent'
              ? eq(parentStudentLinks.parentUserId, auth.sub)
              : eq(parentStudentLinks.orgId, auth.orgId),
          )
          .orderBy(desc(parentStudentLinks.createdAt));
        const userIds = Array.from(
          new Set(linkRows.flatMap((link) => [link.parentUserId, link.studentUserId])),
        );
        const userRows = userIds.length
          ? await tx.select().from(users).where(inArray(users.id, userIds))
          : [];
        return { linkRows, userRows };
      },
    );
    const userMap = new Map(result.userRows.map((user) => [user.id, user]));
    const requesterIsParent = auth.role === 'parent';
    const links = result.linkRows
      .map((link) => {
        const parent = userMap.get(link.parentUserId);
        const student = userMap.get(link.studentUserId);
        return parent && student
          ? redactPendingForParent(linkDto(link, parent, student), requesterIsParent)
          : null;
      })
      .filter((link): link is ParentLink => Boolean(link));
    return reply.send(ParentLinkSchema.array().parse(links));
  });

  app.patch(
    '/api/v1/parent-links/:id',
    { schema: { body: ReviewParentLinkSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireOrgAdmin(auth);
      const params = LinkParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '綁定 ID 格式錯誤', request.id));
      }
      const body = request.body as ReviewParentLinkInput;
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .update(parentStudentLinks)
            .set({
              status: body.status,
              approvedBy: auth.sub,
              approvedAt: body.status === 'approved' ? new Date() : null,
            })
            .where(eq(parentStudentLinks.id, params.data.id))
            .returning();
          const row = rows[0];
          if (!row) return null;
          await tx.insert(auditLogs).values({
            orgId: row.orgId,
            actorUserId: auth.sub,
            action: 'parent_link.status_changed',
            targetType: 'parent_student_link',
            targetId: row.id,
            metaJson: { status: body.status },
          });
          const userRows = await tx
            .select()
            .from(users)
            .where(inArray(users.id, [row.parentUserId, row.studentUserId]));
          const userMap = new Map(userRows.map((user) => [user.id, user]));
          const parent = userMap.get(row.parentUserId);
          const student = userMap.get(row.studentUserId);
          if (!parent || !student) return null;
          return linkDto(row, parent, student);
        },
      );
      if (!result) {
        return reply.status(404).send(createApiError('NOT_FOUND', '找不到親子綁定', request.id));
      }
      return reply.send(ParentLinkSchema.parse(result));
    },
  );

  app.get('/api/v1/parent/overview', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    if (auth.role !== 'parent') {
      throw new AppError('FORBIDDEN', '僅家長可取回親子總覽', 403);
    }
    const overview = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const linkRows = await tx
          .select()
          .from(parentStudentLinks)
          .where(
            and(
              eq(parentStudentLinks.orgId, auth.orgId),
              eq(parentStudentLinks.parentUserId, auth.sub),
              eq(parentStudentLinks.status, 'approved'),
            ),
          );
        const studentIds = linkRows.map((row) => row.studentUserId);
        if (studentIds.length === 0) return [];
        const studentRows = await tx.select().from(users).where(inArray(users.id, studentIds));
        const studentMap = new Map(studentRows.map((row) => [row.id, row]));

        const enrollRows = await tx
          .select()
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.orgId, auth.orgId),
              eq(courseEnrollments.courseRole, 'student'),
              inArray(courseEnrollments.userId, studentIds),
            ),
          );
        const courseRows = await tx.select().from(courses).where(eq(courses.orgId, auth.orgId));
        const courseMap = new Map(courseRows.map((course) => [course.id, course]));
        const allCourseIds = Array.from(
          new Set(
            enrollRows
              .map((entry) => entry.courseId)
              .filter((courseId) => courseMap.has(courseId)),
          ),
        );
        const sessionRows = allCourseIds.length
          ? await tx
              .select()
              .from(sessions)
              .where(inArray(sessions.courseId, allCourseIds))
              .orderBy(desc(sessions.createdAt))
          : [];
        const lessonRows = await tx
          .select({ id: lessons.id, title: lessons.title })
          .from(lessons)
          .where(eq(lessons.orgId, auth.orgId));
        const lessonMap = new Map(lessonRows.map((lesson) => [lesson.id, lesson.title]));

        return linkRows.reduce<ParentChildSummary[]>((children, link) => {
          const student = studentMap.get(link.studentUserId);
          if (!student) return children;
          const ownEnrollments = enrollRows.filter((entry) => entry.userId === student.id);
          const childCourses = ownEnrollments
            .map((entry) => courseMap.get(entry.courseId))
            .filter((course): course is CourseRow => Boolean(course))
            .map((course) => ({
              id: course.id,
              name: course.name,
              subject: course.subject,
              gradeBand: course.gradeBand,
              academicTerm: course.academicTerm,
            }));
          const courseIds = new Set(childCourses.map((course) => course.id));
          const childSessions = sessionRows
            .filter(
              (session) =>
                session.status !== 'scheduled' &&
                session.courseId !== null &&
                courseIds.has(session.courseId),
            )
            .slice(0, 10)
            .map((session) =>
              sessionItem(
                session,
                session.courseId ? courseMap.get(session.courseId) : undefined,
                lessonMap.get(session.lessonId) ?? '未命名教案',
              ),
            );
          children.push({
            studentUserId: student.id,
            displayName: student.displayName,
            courses: childCourses,
            recentSessions: childSessions,
          });
          return children;
        }, []);
      },
    );
    return reply.send(ParentOverviewSchema.parse({ children: overview }));
  });
}
