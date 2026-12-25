import { afterAll, describe, expect, it } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb, users, withTenantContext } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function astBlock(id: string) {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id,
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: 'M7.8 測試',
        curriculumCodes: [],
        payload: { slides: [{ title: '測試', markdown: 'x' }] },
      },
    ],
  };
}

function taipeiWeekday(): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei',
    weekday: 'short',
  }).formatToParts(new Date());
  const day = parts.find((part) => part.type === 'weekday')?.value ?? 'Mon';
  const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return map[day] ?? 1;
}

describe('M7.8 R1：課表、行事曆、模組開關與公開旁聽邊界', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const app = buildApiApp({ db, jwtSecret: SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('跑完 R1 後端 API 閉環與跨租戶邊界', async () => {
    const stamp = Date.now();
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'M78 甲校',
        orgSlug: `m78-a-${stamp}`,
        email: `m78-a-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '甲校管理員',
      },
    });
    expect(regA.statusCode).toBe(201);
    const a = regA.json();
    const ha = { authorization: `Bearer ${a.token}` };
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'M78 乙校',
        orgSlug: `m78-b-${stamp}`,
        email: `m78-b-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '乙校管理員',
      },
    });
    expect(regB.statusCode).toBe(201);
    const b = regB.json();
    const hb = { authorization: `Bearer ${b.token}` };

    const courseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: ha,
      payload: { name: '高一忠班', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseRes.statusCode).toBe(201);
    const course = courseRes.json();

    const insertedStudents = await withTenantContext(
      db,
      { orgId: a.user.orgId, userId: a.user.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: a.user.orgId,
              email: `m78-stu-in-${stamp}@edu.tw`,
              displayName: '班內生',
              role: 'student',
            },
            {
              orgId: a.user.orgId,
              email: `m78-stu-out-${stamp}@edu.tw`,
              displayName: '班外生',
              role: 'student',
            },
          ])
          .returning(),
    );
    const stuIn = insertedStudents[0]!;
    const stuOut = insertedStudents[1]!;
    const stuInToken = await signToken({ sub: stuIn.id, orgId: a.user.orgId, role: 'student' }, SECRET);
    const stuOutToken = await signToken({ sub: stuOut.id, orgId: a.user.orgId, role: 'student' }, SECRET);
    const enroll = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: { authorization: `Bearer ${stuInToken}` },
      payload: { enrollCode: course.enrollCode },
    });
    expect(enroll.statusCode).toBe(200);

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: ha,
      payload: {
        title: '公開即時課：波動',
        subject: '物理',
        gradeBand: '高中',
        visibility: 'public',
        contentLicense: 'cc_by_sa',
        ast: astBlock('01940000-0000-7000-8000-0000000000a1'),
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    const lesson = lessonRes.json();

    // 一般教室不可開放公開旁聽（避免把實體教室變成無邊界公開直播）
    const badSession = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: ha,
      payload: {
        lessonId: lesson.id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'general',
        auditPolicy: 'public',
      },
    });
    expect(badSession.statusCode).toBe(400);

    const liveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: ha,
      payload: {
        lessonId: lesson.id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'online',
        auditPolicy: 'code_required',
      },
    });
    expect(liveRes.statusCode).toBe(201);
    const live = liveRes.json();
    expect(live.deliveryMode).toBe('online');
    expect(live.auditPolicy).toBe('code_required');
    expect(live.auditCode).toMatch(/^[0-9]{6}$/);

    const publicLessons = await app.inject({ method: 'GET', url: '/api/v1/public/lessons' });
    expect(publicLessons.statusCode).toBe(200);
    expect(publicLessons.json().some((row: { id: string }) => row.id === lesson.id)).toBe(true);

    const publicLive = await app.inject({ method: 'GET', url: '/api/v1/public/live-sessions' });
    expect(publicLive.statusCode).toBe(200);
    const listed = publicLive.json().find((row: { sessionId: string }) => row.sessionId === live.sessionId);
    expect(listed).toBeTruthy();
    expect(listed.auditRequired).toBe(true);
    expect(listed).not.toHaveProperty('joinCode');
    expect(listed).not.toHaveProperty('auditCode');

    const noCode = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/audit`,
      payload: {},
    });
    expect(noCode.statusCode).toBe(403);
    const wrongCode = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/audit`,
      payload: { code: '000000' },
    });
    expect(wrongCode.statusCode).toBe(403);
    const guestAudit = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/audit`,
      payload: { code: live.auditCode, displayName: '外校旁聽' },
    });
    expect(guestAudit.statusCode).toBe(200);
    expect(guestAudit.json().nodeRole).toBe('observer');
    expect(guestAudit.json().anonAlias).toBe('O-01');

    // P0-1：匿名旁聽 wsToken 僅供即時連線，不可越權讀取校內 API 或課堂管理端點
    const guestWsHeaders = { authorization: `Bearer ${guestAudit.json().wsToken}` };
    const guestCal = await app.inject({
      method: 'GET',
      url: '/api/v1/calendar/events',
      headers: guestWsHeaders,
    });
    expect(guestCal.statusCode).toBe(403);
    const guestFlags = await app.inject({
      method: 'GET',
      url: '/api/v1/me/module-flags',
      headers: guestWsHeaders,
    });
    expect(guestFlags.statusCode).toBe(403);
    const guestToday = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/today',
      headers: guestWsHeaders,
    });
    expect(guestToday.statusCode).toBe(403);
    const guestGroups = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/groups`,
      headers: guestWsHeaders,
    });
    expect(guestGroups.statusCode).toBe(403);
    // R2：旁聽可讀取全班白板目錄（唯讀、不含分組名單與個人白板）
    const guestWhiteboards = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/whiteboards`,
      headers: guestWsHeaders,
    });
    expect(guestWhiteboards.statusCode).toBe(200);
    expect(guestWhiteboards.json().groups).toEqual([]);
    expect(
      guestWhiteboards.json().documents.every((doc: { scope: string; readOnly: boolean }) => doc.scope === 'class' && doc.readOnly),
    ).toBe(true);

    const enrolledAudit = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/audit`,
      headers: { authorization: `Bearer ${stuInToken}` },
      payload: { code: live.auditCode },
    });
    expect(enrolledAudit.statusCode).toBe(409);
    const directEnter = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/enter`,
      headers: { authorization: `Bearer ${stuInToken}` },
    });
    expect(directEnter.statusCode).toBe(200);
    expect(directEnter.json().nodeRole).toBe('student');
    // 正式學生 wsToken 仍可在同課堂端點使用，但不可打校內 API
    const studentGroups = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/groups`,
      headers: { authorization: `Bearer ${directEnter.json().wsToken}` },
    });
    expect(studentGroups.statusCode).toBe(200);
    const studentWsToday = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/today',
      headers: { authorization: `Bearer ${directEnter.json().wsToken}` },
    });
    expect(studentWsToday.statusCode).toBe(403);
    const leadPreClass = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/pre-class-summary`,
      headers: { authorization: `Bearer ${live.wsToken}` },
    });
    expect(leadPreClass.statusCode).toBe(200);

    // P1-6：非公開教案即使開了線上旁聽，lookup_public_live_session 也必須與公開目錄一致拒絕
    const privateLessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: ha,
      payload: {
        title: '未公開教案',
        subject: '物理',
        gradeBand: '高中',
        visibility: 'private',
        ast: astBlock('01940000-0000-7000-8000-0000000000a2'),
      },
    });
    expect(privateLessonRes.statusCode).toBe(201);
    const privateSessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: ha,
      payload: {
        lessonId: privateLessonRes.json().id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'online',
        auditPolicy: 'public',
      },
    });
    expect(privateSessionRes.statusCode).toBe(201);
    const privateAudit = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${privateSessionRes.json().sessionId}/audit`,
      payload: {},
    });
    expect(privateAudit.statusCode).toBe(404);
    const publicLiveAfterPrivate = await app.inject({ method: 'GET', url: '/api/v1/public/live-sessions' });
    expect(
      publicLiveAfterPrivate.json().some((row: { sessionId: string }) => row.sessionId === privateSessionRes.json().sessionId),
    ).toBe(false);

    const outEnter = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/enter`,
      headers: { authorization: `Bearer ${stuOutToken}` },
    });
    expect(outEnter.statusCode).toBe(403);

    // 一般教室 live 不會出現在公開即時課目錄，也不可走旁聽端點
    const generalRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: ha,
      payload: { lessonId: lesson.id, courseId: course.id, startMode: 'live' },
    });
    expect(generalRes.statusCode).toBe(201);
    const general = generalRes.json();
    const publicLive2 = await app.inject({ method: 'GET', url: '/api/v1/public/live-sessions' });
    expect(publicLive2.json().some((row: { sessionId: string }) => row.sessionId === general.sessionId)).toBe(false);
    const generalAudit = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${general.sessionId}/audit`,
      payload: {},
    });
    expect(generalAudit.statusCode).toBe(403);

    // P0-2：isTestFixture = true 的公開線上課不會出現在公開即時課目錄
    const fixtureRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: ha,
      payload: {
        lessonId: lesson.id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'online',
        auditPolicy: 'public',
        isTestFixture: true,
      },
    });
    expect(fixtureRes.statusCode).toBe(201);
    const publicLiveAfterFixture = await app.inject({ method: 'GET', url: '/api/v1/public/live-sessions' });
    expect(
      publicLiveAfterFixture.json().some((row: { sessionId: string }) => row.sessionId === fixtureRes.json().sessionId),
    ).toBe(false);

    // 今日課表：教師／班內生看得到，乙校看不到
    const weekday = taipeiWeekday();
    const scheduleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${course.id}/schedules`,
      headers: ha,
      payload: {
        defaultLessonId: lesson.id,
        weekday,
        periodNo: 3,
        startTime: '10:10',
        endTime: '11:00',
        roomLabel: '302',
      },
    });
    expect(scheduleRes.statusCode).toBe(201);
    const todayA = await app.inject({ method: 'GET', url: '/api/v1/schedules/today', headers: ha });
    expect(todayA.statusCode).toBe(200);
    expect(todayA.json().weekday).toBe(weekday);
    const item = todayA.json().items.find((row: { courseId: string }) => row.courseId === course.id);
    expect(item?.roomLabel).toBe('302');
    expect(item?.lessonTitle).toBe('公開即時課：波動');
    expect(item?.activeSessionId).toBeTruthy();
    const upcoming = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/upcoming?days=14',
      headers: { authorization: `Bearer ${stuInToken}` },
    });
    expect(upcoming.statusCode).toBe(200);
    expect(upcoming.json().items.some((row: { courseId: string; date: string }) => row.courseId === course.id && /^\d{4}-\d{2}-\d{2}$/.test(row.date))).toBe(true);

    const todayStudent = await app.inject({
      method: 'GET',
      url: '/api/v1/schedules/today',
      headers: { authorization: `Bearer ${stuInToken}` },
    });
    expect(todayStudent.json().items.some((row: { courseId: string }) => row.courseId === course.id)).toBe(true);
    const todayB = await app.inject({ method: 'GET', url: '/api/v1/schedules/today', headers: hb });
    expect(todayB.json().items.some((row: { courseId: string }) => row.courseId === course.id)).toBe(false);
    const schedulesB = await app.inject({
      method: 'GET',
      url: `/api/v1/courses/${course.id}/schedules`,
      headers: hb,
    });
    expect(schedulesB.statusCode).toBe(404);

    // P1-6：非法時間區間在 schema 層回 400，不穿透到 DB CHECK
    const badSchedule = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${course.id}/schedules`,
      headers: ha,
      payload: {
        weekday,
        periodNo: 5,
        startTime: '11:00',
        endTime: '10:00',
      },
    });
    expect(badSchedule.statusCode).toBe(400);
    const equalSchedule = await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${course.id}/schedules`,
      headers: ha,
      payload: {
        weekday,
        periodNo: 5,
        startTime: '10:00',
        endTime: '10:00',
      },
    });
    expect(equalSchedule.statusCode).toBe(400);

    // 行事曆：公開端點只露 public；校內行事曆含 org；乙校看不到甲校 org 事件
    const now = Date.now();
    const publicEventRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calendar/events',
      headers: ha,
      payload: {
        title: '甲校公開講座',
        category: 'lecture',
        startAt: new Date(now + 3600_000).toISOString(),
        endAt: new Date(now + 7200_000).toISOString(),
        visibility: 'public',
        location: '圖書館',
      },
    });
    expect(publicEventRes.statusCode).toBe(201);
    const orgEventRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calendar/events',
      headers: ha,
      payload: {
        title: '甲校校務會議',
        category: 'meeting',
        startAt: new Date(now + 8000_000).toISOString(),
        endAt: new Date(now + 9000_000).toISOString(),
        visibility: 'org',
      },
    });
    expect(orgEventRes.statusCode).toBe(201);
    const reversedEvent = await app.inject({
      method: 'POST',
      url: '/api/v1/calendar/events',
      headers: ha,
      payload: {
        title: '時間顛倒的活動',
        category: 'meeting',
        startAt: new Date(now + 9000_000).toISOString(),
        endAt: new Date(now + 8000_000).toISOString(),
        visibility: 'org',
      },
    });
    expect(reversedEvent.statusCode).toBe(400);
    const from = new Date(now - 3600_000).toISOString();
    const to = new Date(now + 10 * 86400_000).toISOString();
    const publicCal = await app.inject({
      method: 'GET',
      url: `/api/v1/public/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    });
    expect(publicCal.statusCode).toBe(200);
    expect(publicCal.json().some((row: { title: string }) => row.title === '甲校公開講座')).toBe(true);
    expect(publicCal.json().some((row: { title: string }) => row.title === '甲校校務會議')).toBe(false);
    expect(publicCal.json()[0]).not.toHaveProperty('orgId');
    const orgCalA = await app.inject({
      method: 'GET',
      url: `/api/v1/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: ha,
    });
    expect(orgCalA.json().some((row: { title: string }) => row.title === '甲校校務會議')).toBe(true);
    const orgCalB = await app.inject({
      method: 'GET',
      url: `/api/v1/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: hb,
    });
    expect(orgCalB.json().some((row: { title: string }) => row.title === '甲校校務會議')).toBe(false);

    // 模組開關：機構預設 -> 班級覆寫，學生唯讀 effective
    const orgFlags = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: ha,
      payload: { defaultModuleFlags: { ai_tutor: false } },
    });
    expect(orgFlags.statusCode).toBe(200);
    expect(orgFlags.json().defaultModuleFlags.ai_tutor).toBe(false);
    const courseFlags = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${course.id}/module-flags`,
      headers: ha,
      payload: { moduleFlags: { ai_tutor: true, field_capture: false } },
    });
    expect(courseFlags.statusCode).toBe(200);
    expect(courseFlags.json().effectiveModuleFlags.ai_tutor).toBe(true);
    expect(courseFlags.json().effectiveModuleFlags.field_capture).toBe(false);
    const studentFlags = await app.inject({
      method: 'GET',
      url: `/api/v1/module-flags/effective?courseId=${course.id}`,
      headers: { authorization: `Bearer ${stuInToken}` },
    });
    expect(studentFlags.statusCode).toBe(200);
    expect(studentFlags.json().effectiveModuleFlags.ai_tutor).toBe(true);
    expect(studentFlags.json().effectiveModuleFlags.field_capture).toBe(false);
    expect(studentFlags.json().effectiveModuleFlags.remote_video).toBe(true);
    const flagsB = await app.inject({
      method: 'GET',
      url: `/api/v1/courses/${course.id}/module-flags`,
      headers: hb,
    });
    expect(flagsB.statusCode).toBe(404);
  });
});
