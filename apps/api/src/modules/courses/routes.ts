import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AddCourseMemberSchema,
  CourseDetailSchema,
  CourseMemberSchema,
  CourseSchema,
  CreateCourseSchema,
  EnrollByCodeSchema,
  EnrollCourseResponseSchema,
  UpdateCourseSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  AddCourseMemberInput,
  CourseMember,
  CreateCourseInput,
  EnrollByCodeInput,
  UpdateCourseInput,
} from '@comclass/contracts';
import {
  courseEnrollments,
  courses,
  ensureCourseCommunityGroup,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';

const CourseParamsSchema = z.object({ id: z.string().uuid() });
const MemberParamsSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});
const ENROLL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type CourseRow = typeof courses.$inferSelect;
type MemberRow = typeof courseEnrollments.$inferSelect;

function generateEnrollCode(): string {
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code += ENROLL_ALPHABET[randomInt(0, ENROLL_ALPHABET.length)];
  }
  return code;
}

function courseDto(row: CourseRow, memberCount: number, canManage: boolean) {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    subject: row.subject,
    gradeBand: row.gradeBand,
    academicTerm: row.academicTerm,
    // 班級代碼僅管理者可見，避免名冊內學生直接讀取代碼後散佈
    enrollCode: canManage ? row.enrollCode : null,
    createdBy: row.createdBy,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    memberCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function canManageCourse(auth: AuthClaims, course: CourseRow, member: MemberRow | undefined): boolean {
  if (auth.role === 'org_admin' || auth.role === 'super_admin') return true;
  if (course.createdBy === auth.sub) return true;
  return member?.courseRole === 'teacher' || member?.courseRole === 'co_teacher';
}

function canViewCourse(auth: AuthClaims, course: CourseRow, member: MemberRow | undefined): boolean {
  return canManageCourse(auth, course, member) || auth.role === 'student' && member?.courseRole === 'student';
}

export function registerCourseRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.post(
    '/api/v1/courses',
    { schema: { body: CreateCourseSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const body = request.body as CreateCourseInput;

      for (let attempt = 0; attempt < 6; attempt += 1) {
        try {
          const created = await withTenantContext(
            deps.db,
            { orgId: auth.orgId, userId: auth.sub },
            async (tx) => {
              const courseId = randomUUID();
              const rows = await tx
                .insert(courses)
                .values({
                  id: courseId,
                  orgId: auth.orgId,
                  name: body.name,
                  subject: body.subject,
                  gradeBand: body.gradeBand,
                  academicTerm: body.academicTerm,
                  enrollCode: generateEnrollCode(),
                  createdBy: auth.sub,
                })
                .returning();
              const row = rows[0];
              if (!row) throw new AppError('INTERNAL_ERROR', '建立班級失敗', 500);
              await tx.insert(courseEnrollments).values({
                orgId: auth.orgId,
                courseId: row.id,
                userId: auth.sub,
                courseRole: 'teacher',
              });
              await ensureCourseCommunityGroup(tx, {
                orgId: auth.orgId,
                courseId: row.id,
                courseName: row.name,
                createdBy: auth.sub,
              });
              return courseDto(row, 1, true);
            },
          );
          return reply.status(201).send(CourseSchema.parse(created));
        } catch (error) {
          if (isUniqueViolation(error) && attempt < 5) continue;
          throw error;
        }
      }
      throw new AppError('INTERNAL_ERROR', '無法產生唯一班級加入碼', 500);
    },
  );

  app.get('/api/v1/courses', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const courseRows = await tx.select().from(courses).orderBy(courses.createdAt);
        const enrollmentRows = await tx
          .select({
            courseId: courseEnrollments.courseId,
            userId: courseEnrollments.userId,
            courseRole: courseEnrollments.courseRole,
          })
          .from(courseEnrollments);
        const mine = new Map(
          enrollmentRows
            .filter((entry) => entry.userId === auth.sub)
            .map((entry) => [entry.courseId, entry.courseRole]),
        );
        const counts = new Map<string, number>();
        for (const entry of enrollmentRows) {
          counts.set(entry.courseId, (counts.get(entry.courseId) ?? 0) + 1);
        }

        let visible = courseRows;
        if (auth.role === 'teacher') {
          visible = courseRows.filter(
            (course) => course.createdBy === auth.sub || mine.has(course.id),
          );
        } else if (auth.role === 'student') {
          visible = courseRows.filter((course) => mine.get(course.id) === 'student');
        } else if (auth.role === 'parent') {
          visible = [];
        }
        const admin = auth.role === 'org_admin' || auth.role === 'super_admin';
        return visible.map((course) =>
          courseDto(
            course,
            counts.get(course.id) ?? 0,
            admin ||
              course.createdBy === auth.sub ||
              ['teacher', 'co_teacher'].includes(mine.get(course.id) ?? ''),
          ),
        );
      },
    );
    return reply.send(CourseSchema.array().parse(result));
  });

  app.get('/api/v1/courses/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = CourseParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const courseRows = await tx
          .select()
          .from(courses)
          .where(eq(courses.id, params.data.id));
        const course = courseRows[0];
        if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
        const memberRows = await tx
          .select({
            enrollment: courseEnrollments,
            displayName: users.displayName,
            email: users.email,
          })
          .from(courseEnrollments)
          .innerJoin(users, eq(users.id, courseEnrollments.userId))
          .where(eq(courseEnrollments.courseId, course.id));
        const mine = memberRows.find((entry) => entry.enrollment.userId === auth.sub)?.enrollment;
        if (!canViewCourse(auth, course, mine)) {
          throw new AppError('FORBIDDEN', '您不是這個班級的成員', 403);
        }
        const manage = canManageCourse(auth, course, mine);
        const isStudentViewer = auth.role === 'student';
        return {
          ...courseDto(course, memberRows.length, manage),
          members: memberRows.map((entry) =>
            toMemberDto(
              entry.enrollment,
              entry.displayName,
              // 學生看得到自己的 Email，同學的 Email 一律遮蔽
              isStudentViewer && entry.enrollment.userId !== auth.sub ? null : entry.email,
            ),
          ),
        };
      },
    );
    return reply.send(CourseDetailSchema.parse(detail));
  });

  app.patch(
    '/api/v1/courses/:id',
    { schema: { body: UpdateCourseSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = CourseParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
      }
      const body = request.body as UpdateCourseInput;
      const updated = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const courseRows = await tx.select().from(courses).where(eq(courses.id, params.data.id));
          const course = courseRows[0];
          if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
          const memberRows = await tx
            .select()
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, course.id),
                eq(courseEnrollments.userId, auth.sub),
              ),
            );
          if (!canManageCourse(auth, course, memberRows[0])) {
            throw new AppError('FORBIDDEN', '僅班級教師或機構管理員可修改班級', 403);
          }
          const updatedRows = await tx
            .update(courses)
            .set({
              ...(body.name === undefined ? {} : { name: body.name }),
              ...(body.subject === undefined ? {} : { subject: body.subject }),
              ...(body.gradeBand === undefined ? {} : { gradeBand: body.gradeBand }),
              ...(body.academicTerm === undefined ? {} : { academicTerm: body.academicTerm }),
              updatedAt: new Date(),
            })
            .where(eq(courses.id, course.id))
            .returning();
          const updated = updatedRows[0];
          if (!updated) throw new AppError('INTERNAL_ERROR', '更新班級失敗', 500);
          const members = await tx
            .select({ id: courseEnrollments.id })
            .from(courseEnrollments)
            .where(eq(courseEnrollments.courseId, course.id));
          return courseDto(updated, members.length, true);
        },
      );
      return reply.send(CourseSchema.parse(updated));
    },
  );

  app.post(
    '/api/v1/courses/enroll-by-code',
    {
      schema: { body: EnrollByCodeSchema },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      // 班級代碼僅供學生自行加入；協同教師一律由班級教師或管理員透過名冊指派，
      // 避免任意教師輸入代碼即取得 co_teacher 管理權限
      if (auth.role !== 'student') {
        throw new AppError(
          'FORBIDDEN',
          '僅學生可使用班級加入碼加入；協同教師請由班級教師指派',
          403,
        );
      }
      const body = request.body as EnrollByCodeInput;
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const courseRows = await tx
            .select()
            .from(courses)
            .where(eq(courses.enrollCode, body.enrollCode));
          const course = courseRows[0];
          if (!course) throw new AppError('NOT_FOUND', '班級加入碼無效', 404);
          if (course.archivedAt) throw new AppError('CONFLICT', '班級已封存', 410);

          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${course.id}, 0))`,
          );
          const existingRows = await tx
            .select()
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, course.id),
                eq(courseEnrollments.userId, auth.sub),
              ),
            );
          let courseRole = existingRows[0]?.courseRole;
          if (!courseRole) {
            courseRole = 'student';
            // 冪等：併發重送命中 partial unique 時靜默改取既有名冊
            await tx
              .insert(courseEnrollments)
              .values({
                orgId: auth.orgId,
                courseId: course.id,
                userId: auth.sub,
                courseRole,
              })
              .onConflictDoNothing();
          }
          await ensureCourseCommunityGroup(tx, {
            orgId: auth.orgId,
            courseId: course.id,
            courseName: course.name,
            createdBy: course.createdBy,
          });
          const members = await tx
            .select({ id: courseEnrollments.id })
            .from(courseEnrollments)
            .where(eq(courseEnrollments.courseId, course.id));
          return { ...courseDto(course, members.length, false), courseRole };
        },
      );
      return reply.send(EnrollCourseResponseSchema.parse(result));
    },
  );

  app.get('/api/v1/courses/:id/member-lookup', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = CourseParamsSchema.safeParse(request.params);
    const query = z
      .object({ email: z.string().trim().toLowerCase().email() })
      .safeParse(request.query);
    if (!params.success || !query.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '查詢條件格式錯誤', request.id));
    }
    const found = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const courseRows = await tx
          .select()
          .from(courses)
          .where(eq(courses.id, params.data.id));
        const course = courseRows[0];
        if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
        const mineRows = await tx
          .select()
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.courseId, course.id),
              eq(courseEnrollments.userId, auth.sub),
            ),
          );
        if (!canManageCourse(auth, course, mineRows[0])) {
          throw new AppError('FORBIDDEN', '僅班級教師或機構管理員可管理名冊', 403);
        }
        const userRows = await tx
          .select({ id: users.id, displayName: users.displayName, role: users.role })
          .from(users)
          // 統一錯誤訊息，避免以 lookup 枚舉機構內任意 email
          .where(and(eq(users.orgId, auth.orgId), eq(users.email, query.data.email)));
        return userRows[0] ?? null;
      },
    );
    if (!found) {
      throw new AppError('NOT_FOUND', '找不到可加入的使用者', 404);
    }
    if (found.role !== 'teacher' && found.role !== 'student') {
      throw new AppError('VALIDATION_ERROR', '僅可加入教師或學生角色', 400);
    }
    return reply.send(found);
  });

  app.post(
    '/api/v1/courses/:id/members',
    { schema: { body: AddCourseMemberSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = CourseParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
      }
      const body = request.body as AddCourseMemberInput;
      const member = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const courseRows = await tx.select().from(courses).where(eq(courses.id, params.data.id));
          const course = courseRows[0];
          if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
          const mineRows = await tx
            .select()
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, course.id),
                eq(courseEnrollments.userId, auth.sub),
              ),
            );
          if (!canManageCourse(auth, course, mineRows[0])) {
            throw new AppError('FORBIDDEN', '僅班級教師或機構管理員可管理名冊', 403);
          }
          const userRows = await tx
            .select()
            .from(users)
            .where(eq(users.id, body.userId));
          const user = userRows[0];
          if (!user) throw new AppError('NOT_FOUND', '找不到使用者', 404);
          const existingRows = await tx
            .select()
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, course.id),
                eq(courseEnrollments.userId, user.id),
              ),
            );
          let enrollment = existingRows[0];
          if (enrollment) {
            const updatedRows = await tx
              .update(courseEnrollments)
              .set({ courseRole: body.courseRole })
              .where(eq(courseEnrollments.id, enrollment.id))
              .returning();
            enrollment = updatedRows[0];
          } else {
            const insertedRows = await tx
              .insert(courseEnrollments)
              .values({
                orgId: auth.orgId,
                courseId: course.id,
                userId: user.id,
                courseRole: body.courseRole,
              })
              .returning();
            enrollment = insertedRows[0];
          }
          if (!enrollment) throw new AppError('INTERNAL_ERROR', '更新名冊失敗', 500);
          await ensureCourseCommunityGroup(tx, {
            orgId: auth.orgId,
            courseId: course.id,
            courseName: course.name,
            createdBy: course.createdBy,
          });
          return toMemberDto(enrollment, user.displayName, user.email);
        },
      );
      return reply.status(201).send(CourseMemberSchema.parse(member));
    },
  );

  app.delete('/api/v1/courses/:id/members/:userId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = MemberParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '名冊參數格式錯誤', request.id));
    }
    await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const courseRows = await tx
          .select()
          .from(courses)
          .where(eq(courses.id, params.data.id));
        const course = courseRows[0];
        if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
        const mineRows = await tx
          .select()
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.courseId, course.id),
              eq(courseEnrollments.userId, auth.sub),
            ),
          );
        if (!canManageCourse(auth, course, mineRows[0])) {
          throw new AppError('FORBIDDEN', '僅班級教師或機構管理員可管理名冊', 403);
        }
        if (course.createdBy === params.data.userId) {
          throw new AppError('VALIDATION_ERROR', '不可移除班級建立教師', 400);
        }
        await tx
          .delete(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.courseId, course.id),
              eq(courseEnrollments.userId, params.data.userId),
            ),
          );
      },
    );
    return reply.status(204).send();
  });
}

function toMemberDto(enrollment: MemberRow, displayName: string, email: string | null): CourseMember {
  return {
    userId: enrollment.userId,
    displayName,
    email,
    courseRole: enrollment.courseRole,
    enrolledAt: enrollment.enrolledAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}
