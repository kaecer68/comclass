import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb, organizations, users, withTenantContext } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M7.8 R3：週課表、行事曆管理、.ics feed、個人課表偏好與 14 鍵模組開關', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const app = buildApiApp({ db, jwtSecret: SECRET });
  const createdOrgIds: string[] = [];

  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await app.close();
    await pool.end();
  });

  async function registerOrg(suffix: string) {
    const stamp = `${Date.now()}-${suffix}-${Math.random().toString(36).slice(2, 6)}`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `R3 學校 ${suffix}`,
        orgSlug: `r3-${stamp.toLowerCase()}`,
        email: `r3-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `管理員-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    createdOrgIds.push(body.user.orgId as string);
    return {
      token: body.token as string,
      orgId: body.user.orgId as string,
      userId: body.user.id as string,
      headers: { authorization: `Bearer ${body.token}` },
    };
  }

  async function createUser(orgId: string, role: 'teacher' | 'student', name: string) {
    const id = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.insert(users).values({
        id,
        orgId,
        email: `${id}@r3.test`,
        displayName: name,
        role,
      });
    });
    const token = await signToken({ sub: id, orgId, role }, SECRET);
    return { id, token, headers: { authorization: `Bearer ${token}` } };
  }

  it('週課表角色範圍、撞堂 409／allowConflict、個人偏好與跨租戶邊界', async () => {
    const orgA = await registerOrg('A');
    const orgB = await registerOrg('B');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const teacher2 = await createUser(orgA.orgId, 'teacher', '陳老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');

    const courseARes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: teacherA.headers,
      payload: { name: '高一甲', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseARes.statusCode).toBe(201);
    const courseA = courseARes.json();
    const courseBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: teacherA.headers,
      payload: { name: '高一乙', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseBRes.statusCode).toBe(201);
    const courseB = courseBRes.json();
    const courseCRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: teacher2.headers,
      payload: { name: '高一丙', subject: '化學', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseCRes.statusCode).toBe(201);
    const courseC = courseCRes.json();

    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: studentA.headers,
      payload: { enrollCode: courseA.enrollCode },
    });
    expect(enrollRes.statusCode).toBe(200);

    const scheduleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseA.id}/schedules`,
      headers: teacherA.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '專科教室A',
        sessionType: 'online',
        sessionTypeLabel: '線上課',
      },
    });
    expect(scheduleRes.statusCode).toBe(201);
    const schedule = scheduleRes.json();
    expect(schedule.sessionType).toBe('online');
    expect(schedule.sessionTypeLabel).toBe('線上課');

    // 同教師同時段撞堂 409
    const teacherConflict = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseB.id}/schedules`,
      headers: teacherA.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '一般教室B',
        sessionType: 'general',
      },
    });
    expect(teacherConflict.statusCode).toBe(409);
    // 合班 allowConflict 放行
    const allowed = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseB.id}/schedules`,
      headers: teacherA.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '一般教室B',
        sessionType: 'general',
        allowConflict: true,
      },
    });
    expect(allowed.statusCode).toBe(201);

    // 同班級同一時段即使 allowConflict 仍受唯一索引保護，回 409 而非 500
    const duplicateCourseSlot = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseB.id}/schedules`,
      headers: teacherA.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '09:00',
        endTime: '09:50',
        roomLabel: '一般教室B2',
        sessionType: 'general',
        allowConflict: true,
      },
    });
    expect(duplicateCourseSlot.statusCode).toBe(409);
    expect(duplicateCourseSlot.json().error.details?.conflictType).toBe('course');

    // 同專科教室撞堂（不同教師）409
    const roomConflict = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseC.id}/schedules`,
      headers: teacher2.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '專科教室A',
        sessionType: 'other',
      },
    });
    expect(roomConflict.statusCode).toBe(409);
    const roomAllowed = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseC.id}/schedules`,
      headers: teacher2.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '專科教室A',
        sessionType: 'other',
        allowConflict: true,
      },
    });
    expect(roomAllowed.statusCode).toBe(201);

    const patchSchedule = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${courseA.id}/schedules/${schedule.id}`,
      headers: teacherA.headers,
      payload: { sessionType: 'class_link', sessionTypeLabel: '班班相聯', roomLabel: '一般教室A', allowConflict: true },
    });
    expect(patchSchedule.statusCode).toBe(200);
    expect(patchSchedule.json().sessionType).toBe('class_link');

    // 個人課表偏好（6 色＋備忘）
    const prefRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/courses/${courseA.id}/visual-prefs`,
      headers: studentA.headers,
      payload: { colorKey: 'sky', memoLabel: '物理重點' },
    });
    expect(prefRes.statusCode).toBe(200);
    expect(prefRes.json().colorKey).toBe('sky');
    const myPrefs = await app.inject({
      method: 'GET',
      url: '/api/v1/me/course-visual-prefs',
      headers: studentA.headers,
    });
    expect(myPrefs.statusCode).toBe(200);
    expect(myPrefs.json().prefs[0].memoLabel).toBe('物理重點');

    // 週課表：教師看到自己 2 班；學生只看修課班級；org_admin 看全部
    const teacherWeek = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/week?weekday=1',
      headers: teacherA.headers,
    });
    expect(teacherWeek.statusCode).toBe(200);
    expect(teacherWeek.json().items.length).toBeGreaterThanOrEqual(2);
    expect(
      teacherWeek.json().items.every(
        (item: { courseId: string }) => item.courseId === courseA.id || item.courseId === courseB.id,
      ),
    ).toBe(true);
    const studentWeek = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/week?weekday=1',
      headers: studentA.headers,
    });
    expect(studentWeek.statusCode).toBe(200);
    expect(studentWeek.json().items).toHaveLength(1);
    expect(studentWeek.json().items[0].courseId).toBe(courseA.id);
    expect(studentWeek.json().items[0].courseColorKey).toBe('sky');
    expect(studentWeek.json().items[0].courseMemoLabel).toBe('物理重點');
    const adminWeek = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/week?weekday=1',
      headers: orgA.headers,
    });
    expect(adminWeek.statusCode).toBe(200);
    expect(adminWeek.json().items).toHaveLength(3);
    const otherOrgWeek = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/week?weekday=1',
      headers: orgB.headers,
    });
    expect(otherOrgWeek.statusCode).toBe(200);
    expect(otherOrgWeek.json().items).toHaveLength(0);
    const forbiddenCourse = await app.inject({
      method: 'GET',
      url: `/api/v1/schedules/week?courseId=${courseB.id}`,
      headers: studentA.headers,
    });
    expect(forbiddenCourse.statusCode).toBe(403);

    // 行政排課時仍以「目標班級實際授課教師」檢查同教師撞堂（非操作者本人）
    const courseDRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: teacherA.headers,
      payload: { name: '高一丁', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseDRes.statusCode).toBe(201);
    const courseD = courseDRes.json();
    const adminTeacherConflict = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseD.id}/schedules`,
      headers: orgA.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '一般教室D',
        sessionType: 'general',
      },
    });
    expect(adminTeacherConflict.statusCode).toBe(409);
    expect(adminTeacherConflict.json().error.details?.conflictType).toBe('teacher');
    const adminTeacherAllowed = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${courseD.id}/schedules`,
      headers: orgA.headers,
      payload: {
        weekday: 1,
        periodNo: 1,
        startTime: '08:00',
        endTime: '08:50',
        roomLabel: '一般教室D',
        sessionType: 'general',
        allowConflict: true,
      },
    });
    expect(adminTeacherAllowed.statusCode).toBe(201);

    const deleteSchedule = await app.inject({
      method: 'DELETE',
      url: `/api/v1/courses/${courseA.id}/schedules/${schedule.id}`,
      headers: teacherA.headers,
    });
    expect(deleteSchedule.statusCode).toBe(200);
    const afterDelete = await app.inject({
      method: 'GET',
      url: `/api/v1/courses/${courseA.id}/schedules`,
      headers: teacherA.headers,
    });
    expect(afterDelete.json()).toHaveLength(0);
  });

  it('行事曆 PATCH／DELETE、公開與校內 .ics feed、14 鍵與教師覆寫恢復繼承', async () => {
    const orgA = await registerOrg('CA');
    const orgB = await registerOrg('CB');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');

    const courseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: teacherA.headers,
      payload: { name: '高一丁', subject: '地科', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseRes.statusCode).toBe(201);
    const course = courseRes.json();

    // feed 預設區間從「現在」起算 90 天，活動日期須相對現在產生，避免跨日後落在區間外。
    const futureDay = (offsetDays: number, hour: number) => {
      const d = new Date(Date.now() + (14 + offsetDays) * 24 * 60 * 60 * 1000);
      d.setUTCHours(hour, 0, 0, 0);
      return d.toISOString();
    };
    const eventRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calendar/events',
      headers: orgA.headers,
      payload: {
        title: '運動會, 大隊接力; 決賽',
        category: 'activity',
        startAt: futureDay(0, 1),
        endAt: futureDay(0, 8),
        visibility: 'public',
        location: '操場',
      },
    });
    expect(eventRes.statusCode).toBe(201);
    const event = eventRes.json();
    const orgEventRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calendar/events',
      headers: orgA.headers,
      payload: {
        title: '校內教師會議',
        category: 'meeting',
        startAt: futureDay(1, 1),
        endAt: futureDay(1, 2),
        visibility: 'org',
      },
    });
    expect(orgEventRes.statusCode).toBe(201);

    const patchEvent = await app.inject({
      method: 'PATCH',
      url: `/api/v1/calendar/events/${event.id}`,
      headers: orgA.headers,
      payload: { title: '運動會（更新）', location: null },
    });
    expect(patchEvent.statusCode).toBe(200);
    expect(patchEvent.json().title).toBe('運動會（更新）');
    expect(patchEvent.json().location).toBeNull();
    const badPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/calendar/events/${event.id}`,
      headers: orgA.headers,
      payload: { startAt: futureDay(0, 9) },
    });
    expect(badPatch.statusCode).toBe(400);
    const crossTenantPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/calendar/events/${event.id}`,
      headers: orgB.headers,
      payload: { title: '越權' },
    });
    expect(crossTenantPatch.statusCode).toBe(404);
    const teacherPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/calendar/events/${event.id}`,
      headers: teacherA.headers,
      payload: { title: '教師不可改' },
    });
    expect(teacherPatch.statusCode).toBe(403);

    const publicFeed = await app.inject({
      method: 'GET',
      url: '/api/v1/public/calendar/feed.ics',
    });
    expect(publicFeed.statusCode).toBe(200);
    expect(publicFeed.headers['content-type']).toContain('text/calendar');
    expect(publicFeed.body).toContain('BEGIN:VCALENDAR');
    expect(publicFeed.body).toContain('SUMMARY:運動會（更新）');
    expect(publicFeed.body).not.toContain('LOCATION:操場');
    expect(publicFeed.body).not.toContain('校內教師會議');
    expect(publicFeed.body).toContain('UID:');
    const orgFeed = await app.inject({
      method: 'GET',
      url: '/api/v1/calendar/feed.ics',
      headers: orgA.headers,
    });
    expect(orgFeed.statusCode).toBe(200);
    expect(orgFeed.body).toContain('SUMMARY:校內教師會議');
    expect(orgFeed.body).not.toContain('越權');
    const otherOrgFeed = await app.inject({
      method: 'GET',
      url: '/api/v1/calendar/feed.ics',
      headers: orgB.headers,
    });
    expect(otherOrgFeed.body).not.toContain('校內教師會議');

    const delEvent = await app.inject({
      method: 'DELETE',
      url: `/api/v1/calendar/events/${event.id}`,
      headers: orgA.headers,
    });
    expect(delEvent.statusCode).toBe(200);
    const publicFeedAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/public/calendar/feed.ics',
    });
    expect(publicFeedAfter.body).not.toContain('SUMMARY:運動會（更新）');

    // 模組開關：14 鍵＋預設 false
    const flagsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/module-flags',
      headers: orgA.headers,
    });
    expect(flagsRes.statusCode).toBe(200);
    const defaultFlags = flagsRes.json().defaultModuleFlags;
    expect(Object.keys(defaultFlags)).toHaveLength(14);
    expect(defaultFlags.student_group_start).toBe(false);
    expect(defaultFlags.learning_community).toBe(true);
    const patchFlags = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: orgA.headers,
      payload: { defaultModuleFlags: { student_group_start: true, portfolio_draft: true } },
    });
    expect(patchFlags.statusCode).toBe(200);
    expect(patchFlags.json().defaultModuleFlags.student_group_start).toBe(true);
    const studentFlags = await app.inject({
      method: 'GET',
      url: `/api/v1/me/module-flags?courseId=${course.id}`,
      headers: teacherA.headers,
    });
    expect(studentFlags.statusCode).toBe(200);
    expect(studentFlags.json().effectiveModuleFlags.student_group_start).toBe(true);

    // 教師課程覆寫與恢復繼承
    const overrideRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${course.id}/module-flags`,
      headers: teacherA.headers,
      payload: { moduleFlags: { parent_digest: true } },
    });
    expect(overrideRes.statusCode).toBe(200);
    expect(overrideRes.json().courseModuleFlags).toEqual({ parent_digest: true });
    expect(overrideRes.json().effectiveModuleFlags.parent_digest).toBe(true);
    const resetRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${course.id}/module-flags`,
      headers: teacherA.headers,
      payload: { moduleFlags: {}, resetKeys: ['parent_digest'] },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().courseModuleFlags).toBeNull();
    expect(resetRes.json().effectiveModuleFlags.parent_digest).toBe(false);
  });
});
