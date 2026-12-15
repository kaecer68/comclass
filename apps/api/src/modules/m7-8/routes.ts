import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateCalendarEventSchema,
  CreateCourseScheduleSchema,
  CourseScheduleSchema,
  DEFAULT_MODULE_FLAGS,
  PublicLessonSchema,
  ModuleFlagsPatchSchema,
  ModuleFlagsResponseSchema,
  ModuleFlagsSchema,
  PublicCalendarEventSchema,
  RecommendedLessonQuerySchema,
  RecommendedLessonsResponseSchema,
  SchoolCalendarEventSchema,
  TodayScheduleResponseSchema,
  UpcomingScheduleResponseSchema,
  UpdateCourseModuleFlagsSchema,
  UpdateOrgModuleFlagsSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateCalendarEventInput,
  CreateCourseScheduleInput,
  UpdateCourseModuleFlagsInput,
  UpdateOrgModuleFlagsInput,
} from '@comclass/contracts';
import {
  auditLogs,
  courseEnrollments,
  courseSchedules,
  courses,
  lessons,
  moduleFlags,
  organizations,
  schoolCalendarEvents,
  sessionParticipants,
  sessions,
  withTenantContext,
} from '@comclass/db';
import type { Database, TenantTransaction } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireOrgAdmin, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';

const ParamsSchema = z.object({ id: z.string().uuid() });
const CalendarQuerySchema = z.object({
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
const EffectiveFlagsQuerySchema = z.object({ courseId: z.string().uuid().optional() });

function taipeiDateInfo(now = new Date()): { date: string; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const weekdayMap: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    weekday: weekdayMap[get('weekday')] ?? 1,
  };
}

function addDaysInTaipei(date: string, days: number): { date: string; weekday: number } {
  const base = new Date(`${date}T12:00:00+08:00`);
  base.setUTCDate(base.getUTCDate() + days);
  return taipeiDateInfo(base);
}

function normalizedTime(value: string): string {
  return value.slice(0, 5);
}

function scheduleDto(row: typeof courseSchedules.$inferSelect) {
  return CourseScheduleSchema.parse({
    id: row.id,
    orgId: row.orgId,
    courseId: row.courseId,
    defaultLessonId: row.defaultLessonId,
    weekday: row.weekday,
    periodNo: row.periodNo,
    startTime: normalizedTime(row.startTime),
    endTime: normalizedTime(row.endTime),
    roomLabel: row.roomLabel,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function calendarDto(row: typeof schoolCalendarEvents.$inferSelect) {
  return SchoolCalendarEventSchema.parse({
    id: row.id,
    orgId: row.orgId,
    title: row.title,
    category: row.category,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    visibility: row.visibility,
    location: row.location,
  });
}

async function canManageCourse(
  tx: TenantTransaction,
  auth: AuthClaims,
  course: typeof courses.$inferSelect,
): Promise<boolean> {
  if (auth.role === 'org_admin' || auth.role === 'super_admin') return true;
  if (course.createdBy === auth.sub) return true;
  const rows = await tx
    .select({ role: courseEnrollments.courseRole })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, course.id),
        eq(courseEnrollments.userId, auth.sub),
      ),
    );
  return rows[0]?.role === 'teacher' || rows[0]?.role === 'co_teacher';
}

async function canViewCourse(
  tx: TenantTransaction,
  auth: AuthClaims,
  course: typeof courses.$inferSelect,
): Promise<boolean> {
  if (await canManageCourse(tx, auth, course)) return true;
  if (auth.role !== 'student') return false;
  const rows = await tx
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, course.id),
        eq(courseEnrollments.userId, auth.sub),
        eq(courseEnrollments.courseRole, 'student'),
      ),
    );
  return Boolean(rows[0]);
}

async function readOrgDefaultFlags(tx: TenantTransaction, orgId: string) {
  const rows = await tx
    .select({ flags: moduleFlags.flags })
    .from(moduleFlags)
    .where(and(eq(moduleFlags.orgId, orgId), eq(moduleFlags.scope, 'org')));
  const patch = ModuleFlagsPatchSchema.parse(rows[0]?.flags ?? {});
  return ModuleFlagsSchema.parse({ ...DEFAULT_MODULE_FLAGS, ...patch });
}

async function readCourseFlags(
  tx: TenantTransaction,
  orgId: string,
  courseId: string,
) {
  const rows = await tx
    .select({ flags: moduleFlags.flags })
    .from(moduleFlags)
    .where(
      and(
        eq(moduleFlags.orgId, orgId),
        eq(moduleFlags.scope, 'course'),
        eq(moduleFlags.courseId, courseId),
      ),
    );
  return rows[0] ? ModuleFlagsPatchSchema.parse(rows[0].flags) : null;
}

async function writeSettingsAudit(
  tx: TenantTransaction,
  auth: AuthClaims,
  action: string,
  targetType: string,
  targetId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await tx.insert(auditLogs).values({
    orgId: auth.orgId,
    actorUserId: auth.sub,
    action,
    targetType,
    targetId,
    metaJson: meta,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

function resolveCalendarRange(query: unknown, requestId: string, reply: { status: (code: number) => { send: (body: unknown) => unknown } }) {
  const parsed = CalendarQuerySchema.safeParse(query);
  if (!parsed.success) {
    reply.status(400).send(createApiError('VALIDATION_ERROR', '行事曆日期格式錯誤', requestId));
    return null;
  }
  const from = parsed.data.from ? new Date(parsed.data.from) : new Date();
  const to = parsed.data.to
    ? new Date(parsed.data.to)
    : new Date(from.getTime() + 90 * 24 * 60 * 60 * 1000);
  if (to.getTime() < from.getTime()) {
    reply.status(400).send(createApiError('VALIDATION_ERROR', '行事曆結束時間不可早於開始時間', requestId));
    return null;
  }
  return { from, to };
}

export function registerM78Routes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  // 免登入公開教案櫥窗：只回傳公開且不含作者個資的卡片欄位。
  app.get('/api/v1/public/lessons', async (request, reply) => {
    const query = request.query as { q?: string; limit?: string };
    const term = (query.q ?? '').trim();
    const limit = Math.min(Math.max(Number(query.limit ?? 12) || 12, 1), 50);
    const where = term
      ? and(
          eq(lessons.visibility, 'public'),
          or(ilike(lessons.title, `%${term}%`), ilike(lessons.subject, `%${term}%`)),
        )
      : eq(lessons.visibility, 'public');
    const rows = await deps.db
      .select({
        id: lessons.id,
        title: lessons.title,
        subject: lessons.subject,
        gradeBand: lessons.gradeBand,
        contentLicense: lessons.contentLicense,
        forkedFromId: lessons.forkedFromId,
        version: lessons.version,
        updatedAt: lessons.updatedAt,
      })
      .from(lessons)
      .where(where)
      .orderBy(desc(lessons.updatedAt))
      .limit(limit);
    return reply.send(
      PublicLessonSchema.array().parse(
        rows.map((row) => ({
          id: row.id,
          title: row.title,
          subject: row.subject,
          gradeBand: row.gradeBand,
          contentLicense: row.contentLicense,
          forkedFromId: row.forkedFromId,
          version: row.version,
          updatedAt: row.updatedAt.toISOString(),
        })),
      ),
    );
  });

  app.get('/api/v1/me/recommended-lessons', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const parsed = RecommendedLessonQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '推薦查詢參數錯誤', request.id));
    }
    const limit = parsed.data.limit;
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const orgFlags = await readOrgDefaultFlags(tx, auth.orgId);
        if (!orgFlags.ai_tutor) return { items: [] };

        const activeEnrolled = await tx
          .select({ subject: courses.subject, gradeBand: courses.gradeBand })
          .from(courseEnrollments)
          .innerJoin(courses, eq(courses.id, courseEnrollments.courseId))
          .where(and(eq(courseEnrollments.userId, auth.sub), isNull(courses.archivedAt)));

        const history = await tx
          .select({ lessonId: sessions.lessonId, subject: lessons.subject })
          .from(sessionParticipants)
          .innerJoin(sessions, eq(sessions.id, sessionParticipants.sessionId))
          .innerJoin(lessons, eq(lessons.id, sessions.lessonId))
          .where(eq(sessionParticipants.userId, auth.sub))
          .limit(100);

        const subjects = new Set([
          ...activeEnrolled.map((row) => row.subject),
          ...history.map((row) => row.subject),
        ]);
        const gradeBands = new Set(activeEnrolled.map((row) => row.gradeBand));
        const pastLessonIds = [...new Set(history.map((row) => row.lessonId))];

        const pastIdsParam =
          pastLessonIds.length > 0
            ? sql`ARRAY[${sql.join(pastLessonIds.map((id) => sql`${id}::uuid`), sql`, `)}]::uuid[]`
            : sql`'{}'::uuid[]`;
        const candidateResult = await tx.execute<{
          lesson_id: string;
          title: string;
          subject: string;
          grade_band: string;
          content_license: 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved';
          updated_at: string;
          teacher_display_name: string;
          org_name: string;
        }>(
          sql`SELECT lesson_id, title, subject, grade_band, content_license, updated_at, teacher_display_name, org_name FROM list_public_lesson_candidates(${auth.sub}::uuid, ${pastIdsParam}, 80)`,
        );
        const candidates = candidateResult.rows.map((row) => ({
          id: row.lesson_id,
          title: row.title,
          subject: row.subject,
          gradeBand: row.grade_band,
          contentLicense: row.content_license,
          updatedAt: new Date(row.updated_at),
          teacherDisplayName: row.teacher_display_name,
          orgName: row.org_name,
        }));

        if (candidates.length === 0) return { items: [] };
        const lessonIdsParam = sql`ARRAY[${sql.join(candidates.map((row) => sql`${row.id}::uuid`), sql`, `)}]::uuid[]`;
        const liveResult = await tx.execute<{
          session_id: string;
          lesson_id: string;
          status: 'pre_class' | 'live' | 'paused';
          delivery_mode: 'online';
          audit_policy: 'public' | 'code_required';
          started_at: string | null;
        }>(
          sql`SELECT session_id, lesson_id, status, delivery_mode, audit_policy, started_at FROM list_public_live_sessions_for_lessons(${lessonIdsParam})`,
        );
        const liveRows = liveResult.rows.map((row) => ({
          id: row.session_id,
          lessonId: row.lesson_id,
          status: row.status,
          deliveryMode: row.delivery_mode,
          auditPolicy: row.audit_policy,
          startedAt: row.started_at ? new Date(row.started_at) : null,
        }));

        const statusRank: Record<string, number> = { live: 0, paused: 1, pre_class: 2 };
        const liveByLesson = new Map<string, (typeof liveRows)[number]>();
        for (const row of liveRows) {
          const current = liveByLesson.get(row.lessonId);
          if (!current || (statusRank[row.status] ?? 9) < (statusRank[current.status] ?? 9)) {
            liveByLesson.set(row.lessonId, row);
          }
        }

        const ranked = candidates
          .map((row) => {
            const subjectMatch = subjects.has(row.subject);
            const gradeMatch = gradeBands.has(row.gradeBand);
            const live = liveByLesson.get(row.id) ?? null;
            const score =
              (subjectMatch ? 3 : 0) + (gradeMatch ? 2 : 0) + (live ? 1 : 0);
            const matchReason = subjectMatch
              ? ('same_subject' as const)
              : gradeMatch
                ? ('same_grade' as const)
                : ('public_featured' as const);
            const matchLabel = subjectMatch
              ? `同學科推薦・${row.subject}`
              : gradeMatch
                ? `同年級推薦・${row.gradeBand}`
                : '公開精選';
            return {
              row,
              live,
              score,
              matchReason,
              matchLabel,
            };
          })
          .sort(
            (a, b) =>
              b.score - a.score || b.row.updatedAt.getTime() - a.row.updatedAt.getTime(),
          )
          .slice(0, limit);

        return {
          items: ranked.map(({ row, live, matchReason, matchLabel }) => ({
            lessonId: row.id,
            title: row.title,
            subject: row.subject,
            gradeBand: row.gradeBand,
            contentLicense: row.contentLicense,
            teacherDisplayName: row.teacherDisplayName,
            orgName: row.orgName,
            matchReason,
            matchLabel,
            updatedAt: row.updatedAt.toISOString(),
            liveSession:
              live && (live.status === 'pre_class' || live.status === 'live' || live.status === 'paused')
                ? {
                    sessionId: live.id,
                    status: live.status,
                    deliveryMode: live.deliveryMode,
                    auditPolicy: live.auditPolicy as 'public' | 'code_required',
                    auditRequired: live.auditPolicy === 'code_required',
                  }
                : null,
          })),
        };
      },
    );
    return reply.send(RecommendedLessonsResponseSchema.parse(result));
  });

  app.get('/api/v1/me/module-flags', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const parsed = EffectiveFlagsQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '模組開關查詢參數錯誤', request.id));
    }
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const defaultModuleFlags = await readOrgDefaultFlags(tx, auth.orgId);
      if (!parsed.data.courseId) {
        return { defaultModuleFlags, courseModuleFlags: null, effectiveModuleFlags: defaultModuleFlags };
      }
      const course = (await tx.select().from(courses).where(eq(courses.id, parsed.data.courseId)))[0];
      if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
      if (!(await canViewCourse(tx, auth, course))) throw new AppError('FORBIDDEN', '您不是這個班級的成員', 403);
      const courseModuleFlags = await readCourseFlags(tx, auth.orgId, course.id);
      return {
        defaultModuleFlags,
        courseModuleFlags,
        effectiveModuleFlags: ModuleFlagsSchema.parse({ ...defaultModuleFlags, ...(courseModuleFlags ?? {}) }),
      };
    });
    return reply.send(ModuleFlagsResponseSchema.parse(result));
  });

  app.get('/api/v1/schedules/today', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const info = taipeiDateInfo();
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const scheduleRows = await tx
          .select()
          .from(courseSchedules)
          .where(eq(courseSchedules.weekday, info.weekday))
          .orderBy(asc(courseSchedules.startTime));
        const courseRows = await tx.select().from(courses);
        const courseMap = new Map(courseRows.map((row) => [row.id, row]));
        const enrollmentRows = await tx
          .select({ courseId: courseEnrollments.courseId, courseRole: courseEnrollments.courseRole })
          .from(courseEnrollments)
          .where(eq(courseEnrollments.userId, auth.sub));
        const teacherIds = new Set(
          enrollmentRows
            .filter((row) => row.courseRole !== 'student')
            .map((row) => row.courseId),
        );
        const studentIds = new Set(
          enrollmentRows
            .filter((row) => row.courseRole === 'student')
            .map((row) => row.courseId),
        );
        const visible = (courseId: string) => {
          const course = courseMap.get(courseId);
          if (!course || course.archivedAt) return false;
          if (auth.role === 'org_admin' || auth.role === 'super_admin') return true;
          if (auth.role === 'teacher') return course.createdBy === auth.sub || teacherIds.has(courseId);
          if (auth.role === 'student') return studentIds.has(courseId);
          return false;
        };
        const lessonIds = scheduleRows
          .map((row) => row.defaultLessonId)
          .filter((id): id is string => Boolean(id));
        const lessonRows = lessonIds.length
          ? await tx.select({ id: lessons.id, title: lessons.title }).from(lessons).where(inArray(lessons.id, lessonIds))
          : [];
        const lessonMap = new Map(lessonRows.map((row) => [row.id, row.title]));
        const liveRows = await tx
          .select({ id: sessions.id, courseId: sessions.courseId, status: sessions.status })
          .from(sessions)
          .where(eq(sessions.status, 'live'));
        const liveByCourse = new Map<string, { id: string; status: string }>();
        for (const row of liveRows) {
          if (row.courseId && !liveByCourse.has(row.courseId)) {
            liveByCourse.set(row.courseId, { id: row.id, status: row.status });
          }
        }
        const items = scheduleRows
          .filter((row) => visible(row.courseId))
          .map((row) => {
            const course = courseMap.get(row.courseId)!;
            return {
              ...scheduleDto(row),
              courseName: course.name,
              subject: course.subject,
              lessonTitle: row.defaultLessonId ? lessonMap.get(row.defaultLessonId) ?? null : null,
              sessionId: liveByCourse.get(row.courseId)?.id ?? null,
              status: liveByCourse.get(row.courseId)?.status ?? null,
              activeSessionId: liveByCourse.get(row.courseId)?.id ?? null,
            };
          });
        return { date: info.date, weekday: info.weekday, items };
      },
    );
    return reply.send(TodayScheduleResponseSchema.parse(result));
  });

  app.get('/api/v1/schedules/upcoming', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const parsedQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) }).safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '課表查詢天數錯誤', request.id));
    }
    const startInfo = taipeiDateInfo();
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const scheduleRows = await tx.select().from(courseSchedules).orderBy(asc(courseSchedules.startTime));
        const courseRows = await tx.select().from(courses);
        const courseMap = new Map(courseRows.map((row) => [row.id, row]));
        const enrollmentRows = await tx
          .select({ courseId: courseEnrollments.courseId, courseRole: courseEnrollments.courseRole })
          .from(courseEnrollments)
          .where(eq(courseEnrollments.userId, auth.sub));
        const teacherIds = new Set(enrollmentRows.filter((row) => row.courseRole !== 'student').map((row) => row.courseId));
        const studentIds = new Set(enrollmentRows.filter((row) => row.courseRole === 'student').map((row) => row.courseId));
        const visible = (courseId: string) => {
          const course = courseMap.get(courseId);
          if (!course || course.archivedAt) return false;
          if (auth.role === 'org_admin' || auth.role === 'super_admin') return true;
          if (auth.role === 'teacher') return course.createdBy === auth.sub || teacherIds.has(courseId);
          if (auth.role === 'student') return studentIds.has(courseId);
          return false;
        };
        const lessonIds = [...new Set(scheduleRows.map((row) => row.defaultLessonId).filter((id): id is string => Boolean(id)))];
        const lessonRows = lessonIds.length
          ? await tx.select({ id: lessons.id, title: lessons.title }).from(lessons).where(inArray(lessons.id, lessonIds))
          : [];
        const lessonMap = new Map(lessonRows.map((row) => [row.id, row.title]));
        const items = [];
        let endDate = startInfo.date;
        for (let offset = 0; offset < parsedQuery.data.days; offset += 1) {
          const info = addDaysInTaipei(startInfo.date, offset);
          endDate = info.date;
          for (const row of scheduleRows) {
            if (row.weekday !== info.weekday || !visible(row.courseId)) continue;
            const course = courseMap.get(row.courseId)!;
            items.push({
              ...scheduleDto(row),
              date: info.date,
              courseName: course.name,
              subject: course.subject,
              lessonTitle: row.defaultLessonId ? lessonMap.get(row.defaultLessonId) ?? null : null,
              sessionId: null,
              status: null,
              activeSessionId: null,
            });
          }
        }
        items.sort((left, right) => `${left.date} ${left.startTime}`.localeCompare(`${right.date} ${right.startTime}`));
        return { from: startInfo.date, to: endDate, items };
      },
    );
    return reply.send(UpcomingScheduleResponseSchema.parse(result));
  });

  app.get('/api/v1/courses/:id/schedules', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
    const rows = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const course = (await tx.select().from(courses).where(eq(courses.id, params.data.id)))[0];
      if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
      if (!(await canViewCourse(tx, auth, course))) throw new AppError('FORBIDDEN', '您不是這個班級的成員', 403);
      return tx
        .select()
        .from(courseSchedules)
        .where(eq(courseSchedules.courseId, course.id))
        .orderBy(asc(courseSchedules.weekday), asc(courseSchedules.periodNo));
    });
    return reply.send(CourseScheduleSchema.array().parse(rows.map(scheduleDto)));
  });

  app.post('/api/v1/courses/:id/schedules', { schema: { body: CreateCourseScheduleSchema } }, async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
    const body = request.body as CreateCourseScheduleInput;
    try {
      const created = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
        const course = (await tx.select().from(courses).where(eq(courses.id, params.data.id)))[0];
        if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
        if (!(await canManageCourse(tx, auth, course))) throw new AppError('FORBIDDEN', '僅班級教師或機構管理員可安排課表', 403);
        if (body.defaultLessonId) {
          const lesson = (await tx.select().from(lessons).where(eq(lessons.id, body.defaultLessonId)))[0];
          if (!lesson) throw new AppError('NOT_FOUND', '找不到預設教案', 404);
        }
        const inserted = await tx
          .insert(courseSchedules)
          .values({
            orgId: auth.orgId,
            courseId: course.id,
            defaultLessonId: body.defaultLessonId ?? null,
            weekday: body.weekday,
            periodNo: body.periodNo,
            startTime: body.startTime,
            endTime: body.endTime,
            roomLabel: body.roomLabel || null,
            createdBy: auth.sub,
          })
          .returning();
        return inserted[0]!;
      });
      return reply.status(201).send(scheduleDto(created));
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError('CONFLICT', '這個時段已有課表', 409);
      throw error;
    }
  });

  app.get('/api/v1/public/calendar', async (request, reply) => {
    const range = resolveCalendarRange(request.query, request.id, reply);
    if (!range) return reply;
    const rows = await deps.db
      .select({
        id: schoolCalendarEvents.id,
        title: schoolCalendarEvents.title,
        category: schoolCalendarEvents.category,
        startAt: schoolCalendarEvents.startAt,
        endAt: schoolCalendarEvents.endAt,
        visibility: schoolCalendarEvents.visibility,
        location: schoolCalendarEvents.location,
        orgName: organizations.name,
      })
      .from(schoolCalendarEvents)
      .innerJoin(organizations, eq(organizations.id, schoolCalendarEvents.orgId))
      .where(
        and(
          eq(schoolCalendarEvents.visibility, 'public'),
          gte(schoolCalendarEvents.endAt, range.from),
          lte(schoolCalendarEvents.startAt, range.to),
        ),
      )
      .orderBy(asc(schoolCalendarEvents.startAt));
    return reply.send(
      PublicCalendarEventSchema.array().parse(
        rows.map((row) => ({
          id: row.id,
          orgName: row.orgName,
          title: row.title,
          category: row.category,
          startAt: row.startAt.toISOString(),
          endAt: row.endAt.toISOString(),
          visibility: row.visibility,
          location: row.location,
        })),
      ),
    );
  });

  app.get('/api/v1/calendar/events', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const range = resolveCalendarRange(request.query, request.id, reply);
    if (!range) return reply;
    const rows = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, (tx) =>
      tx
        .select()
        .from(schoolCalendarEvents)
        .where(
          and(
            eq(schoolCalendarEvents.orgId, auth.orgId),
            gte(schoolCalendarEvents.endAt, range.from),
            lte(schoolCalendarEvents.startAt, range.to),
          ),
        )
        .orderBy(asc(schoolCalendarEvents.startAt)),
    );
    return reply.send(SchoolCalendarEventSchema.array().parse(rows.map(calendarDto)));
  });

  app.post('/api/v1/calendar/events', { schema: { body: CreateCalendarEventSchema } }, async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireOrgAdmin(auth);
    const body = request.body as CreateCalendarEventInput;
    const created = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const inserted = await tx
        .insert(schoolCalendarEvents)
        .values({
          orgId: auth.orgId,
          title: body.title,
          category: body.category,
          startAt: new Date(body.startAt),
          endAt: new Date(body.endAt),
          visibility: body.visibility,
          location: body.location || null,
          createdBy: auth.sub,
        })
        .returning();
      await writeSettingsAudit(tx, auth, 'calendar.event.created', 'school_calendar_event', inserted[0]!.id, {
        visibility: body.visibility,
      });
      return inserted[0]!;
    });
    return reply.status(201).send(calendarDto(created));
  });

  app.get('/api/v1/admin/module-flags', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireOrgAdmin(auth);
    const defaultModuleFlags = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, (tx) =>
      readOrgDefaultFlags(tx, auth.orgId),
    );
    return reply.send({ defaultModuleFlags });
  });

  app.patch('/api/v1/admin/module-flags', { schema: { body: UpdateOrgModuleFlagsSchema } }, async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireOrgAdmin(auth);
    const body = request.body as UpdateOrgModuleFlagsInput;
    const defaultModuleFlags = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const current = await readOrgDefaultFlags(tx, auth.orgId);
      const next = ModuleFlagsSchema.parse({ ...current, ...body.defaultModuleFlags });
      const existing = await tx
        .select({ id: moduleFlags.id })
        .from(moduleFlags)
        .where(and(eq(moduleFlags.orgId, auth.orgId), eq(moduleFlags.scope, 'org')));
      if (existing[0]) {
        await tx
          .update(moduleFlags)
          .set({ flags: next, updatedBy: auth.sub, updatedAt: new Date() })
          .where(eq(moduleFlags.id, existing[0].id));
      } else {
        await tx.insert(moduleFlags).values({
          orgId: auth.orgId,
          scope: 'org',
          flags: next,
          updatedBy: auth.sub,
        });
      }
      await writeSettingsAudit(tx, auth, 'module_flags.org.updated', 'module_flags', auth.orgId, { flags: next });
      return next;
    });
    return reply.send({ defaultModuleFlags });
  });

  app.get('/api/v1/module-flags/effective', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const parsed = EffectiveFlagsQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send(createApiError('VALIDATION_ERROR', '模組開關查詢參數錯誤', request.id));
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const defaultModuleFlags = await readOrgDefaultFlags(tx, auth.orgId);
      if (!parsed.data.courseId) {
        return {
          defaultModuleFlags,
          courseModuleFlags: null,
          effectiveModuleFlags: defaultModuleFlags,
        };
      }
      const course = (await tx.select().from(courses).where(eq(courses.id, parsed.data.courseId)))[0];
      if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
      if (!(await canViewCourse(tx, auth, course))) throw new AppError('FORBIDDEN', '您不是這個班級的成員', 403);
      const courseModuleFlags = await readCourseFlags(tx, auth.orgId, course.id);
      const effectiveModuleFlags = ModuleFlagsSchema.parse({
        ...defaultModuleFlags,
        ...(courseModuleFlags ?? {}),
      });
      return { defaultModuleFlags, courseModuleFlags, effectiveModuleFlags };
    });
    return reply.send(ModuleFlagsResponseSchema.parse(result));
  });

  app.get('/api/v1/courses/:id/module-flags', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const course = (await tx.select().from(courses).where(eq(courses.id, params.data.id)))[0];
      if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
      if (!(await canViewCourse(tx, auth, course))) throw new AppError('FORBIDDEN', '您不是這個班級的成員', 403);
      const defaultModuleFlags = await readOrgDefaultFlags(tx, auth.orgId);
      const courseModuleFlags = await readCourseFlags(tx, auth.orgId, course.id);
      const effectiveModuleFlags = ModuleFlagsSchema.parse({
        ...defaultModuleFlags,
        ...(courseModuleFlags ?? {}),
      });
      return { defaultModuleFlags, courseModuleFlags, effectiveModuleFlags };
    });
    return reply.send(ModuleFlagsResponseSchema.parse(result));
  });

  app.patch('/api/v1/courses/:id/module-flags', { schema: { body: UpdateCourseModuleFlagsSchema } }, async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
    const body = request.body as UpdateCourseModuleFlagsInput;
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const course = (await tx.select().from(courses).where(eq(courses.id, params.data.id)))[0];
      if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
      if (!(await canManageCourse(tx, auth, course))) throw new AppError('FORBIDDEN', '僅班級教師或機構管理員可調整模組', 403);
      const defaultModuleFlags = await readOrgDefaultFlags(tx, auth.orgId);
      const currentPatch = (await readCourseFlags(tx, auth.orgId, course.id)) ?? {};
      const nextPatch = ModuleFlagsPatchSchema.parse({ ...currentPatch, ...body.moduleFlags });
      const existing = await tx
        .select({ id: moduleFlags.id })
        .from(moduleFlags)
        .where(
          and(
            eq(moduleFlags.orgId, auth.orgId),
            eq(moduleFlags.scope, 'course'),
            eq(moduleFlags.courseId, course.id),
          ),
        );
      if (existing[0]) {
        await tx
          .update(moduleFlags)
          .set({ flags: nextPatch, updatedBy: auth.sub, updatedAt: new Date() })
          .where(eq(moduleFlags.id, existing[0].id));
      } else {
        await tx.insert(moduleFlags).values({
          orgId: auth.orgId,
          scope: 'course',
          courseId: course.id,
          flags: nextPatch,
          updatedBy: auth.sub,
        });
      }
      await writeSettingsAudit(tx, auth, 'module_flags.course.updated', 'course', course.id, { flags: nextPatch });
      const courseModuleFlags = nextPatch;
      const effectiveModuleFlags = ModuleFlagsSchema.parse({
        ...defaultModuleFlags,
        ...nextPatch,
      });
      return { defaultModuleFlags, courseModuleFlags, effectiveModuleFlags };
    });
    return reply.send(ModuleFlagsResponseSchema.parse(result));
  });
}
