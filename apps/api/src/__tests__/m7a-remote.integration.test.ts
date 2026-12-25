import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  courseEnrollments,
  createDb,
  sessionAttendance,
  sessionAttendanceIntervals,
  sessionParticipants,
  sessionRemoteInvites,
  sessionWaitingRoom,
  users,
  withTenantContext,
} from '@comclass/db';
import { signToken, verifyToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

interface Fixture {
  teacherToken: string;
  teacher: { id: string; orgId: string };
  orgId: string;
  sessionId: string;
  courseId: string;
  students: Array<{ id: string; token: string }>;
  outsider: { id: string; token: string };
}

describe('M7A 遠距參與後端', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const signals: Array<Record<string, unknown>> = [];
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    publishExternalSignal: async (signal) => {
      signals.push(signal);
    },
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function createFixture(): Promise<Fixture> {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '遠距高中',
        orgSlug: `remote-${stamp}`,
        email: `teacher-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '林老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token: teacherToken, user: teacher } = reg.json();

    const inserted = await withTenantContext(
      db,
      { orgId: teacher.orgId, userId: teacher.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: teacher.orgId,
              email: `s1-${stamp}@edu.tw`,
              displayName: '甲生',
              role: 'student',
            },
            {
              orgId: teacher.orgId,
              email: `s2-${stamp}@edu.tw`,
              displayName: '乙生',
              role: 'student',
            },
            {
              orgId: teacher.orgId,
              email: `out-${stamp}@edu.tw`,
              displayName: '班外生',
              role: 'student',
            },
          ])
          .returning(),
    );
    const [s1, s2, outsider] = inserted;
    if (!s1 || !s2 || !outsider) throw new Error('建立學生失敗');

    const courseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { name: '高一甲', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseRes.statusCode).toBe(201);
    const course = courseRes.json();

    await withTenantContext(
      db,
      { orgId: teacher.orgId, userId: teacher.id },
      (tx) =>
        tx.insert(courseEnrollments).values([
          { orgId: teacher.orgId, courseId: course.id, userId: s1.id, courseRole: 'student' },
          { orgId: teacher.orgId, courseId: course.id, userId: s2.id, courseRole: 'student' },
        ]),
    );

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: {
        title: '遠距課',
        subject: '物理',
        gradeBand: '高中',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000041',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '開場',
              curriculumCodes: [],
              payload: { slides: [{ title: '開始', markdown: '內容' }] },
            },
          ],
        },
      },
    });
    expect(lessonRes.statusCode).toBe(201);

    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { lessonId: lessonRes.json().id, courseId: course.id, startMode: 'pre_class' },
    });
    expect(sessionRes.statusCode, sessionRes.body).toBe(201);

    const tokenFor = (id: string) =>
      signToken({ sub: id, orgId: teacher.orgId, role: 'student' }, SECRET);
    return {
      teacherToken,
      teacher,
      orgId: teacher.orgId,
      sessionId: sessionRes.json().sessionId,
      courseId: course.id,
      students: [
        { id: s1.id, token: await tokenFor(s1.id) },
        { id: s2.id, token: await tokenFor(s2.id) },
      ],
      outsider: { id: outsider.id, token: await tokenFor(outsider.id) },
    };
  }

  function invite(
    fixture: Fixture,
    userIds: string[],
  ): Promise<{ statusCode: number; invites: Array<{ userId: string; inviteId: string; token: string; expiresAt: string }> }> {
    return app
      .inject({
        method: 'POST',
        url: `/api/v1/sessions/${fixture.sessionId}/remote-invites`,
        headers: { authorization: `Bearer ${fixture.teacherToken}` },
        payload: { userIds },
      })
      .then((response) => ({ statusCode: response.statusCode, invites: response.json().invites ?? [] }));
  }

  async function join(token: string, studentToken: string) {
    return app.inject({
      method: 'POST',
      url: '/api/v1/remote/join',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { token },
    });
  }

  async function admit(fixture: Fixture, waitingId: string) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/remote/waiting/${waitingId}/admit`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
  }

  async function inviteAndJoin(fixture: Fixture, studentIndex: number) {
    const student = fixture.students[studentIndex];
    if (!student) throw new Error('缺少學生');
    const created = await invite(fixture, [student.id]);
    expect(created.statusCode).toBe(201);
    const inviteRow = created.invites[0];
    if (!inviteRow) throw new Error('缺少邀請');
    const joined = await join(inviteRow.token, student.token);
    expect(joined.statusCode).toBe(200);
    return { student, invite: inviteRow, joinBody: joined.json() };
  }

  it('名冊綁定：非本班／跨機構整批失敗且零部分成功', async () => {
    const fixture = await createFixture();

    const notEnrolled = await invite(fixture, [fixture.students[0]!.id, fixture.outsider.id]);
    expect(notEnrolled.statusCode).toBe(403);

    const otherOrgReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '他校',
        orgSlug: `other-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        email: `other-${Date.now()}@edu.tw`,
        password: 'Password123!',
        displayName: '他校老師',
      },
    });
    const otherOrg = otherOrgReg.json();
    const otherStudents = await withTenantContext(
      db,
      { orgId: otherOrg.user.orgId, userId: otherOrg.user.id },
      (tx) =>
        tx
          .insert(users)
          .values({
            orgId: otherOrg.user.orgId,
            email: `x-${Date.now()}@edu.tw`,
            displayName: '他校生',
            role: 'student',
          })
          .returning(),
    );
    const crossOrg = await invite(fixture, [otherStudents[0]!.id]);
    expect(crossOrg.statusCode).toBe(404);

    const rows = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .select({ id: sessionRemoteInvites.id })
          .from(sessionRemoteInvites)
          .where(sql`${sessionRemoteInvites.sessionId} = ${fixture.sessionId}`),
    );
    expect(rows).toHaveLength(0);

    const ok = await invite(fixture, [fixture.students[0]!.id]);
    expect(ok.statusCode).toBe(201);
    const row = ok.invites[0]!;
    expect(row.token.length).toBeGreaterThan(20);
    const stored = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .select({ tokenHash: sessionRemoteInvites.tokenHash })
          .from(sessionRemoteInvites)
          .where(sql`${sessionRemoteInvites.id} = ${row.inviteId}`),
    );
    expect(stored[0]!.tokenHash).not.toBe(row.token);
    expect(stored[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('邀請重發撤舊、重放、過期、他人 token 均被拒絕且不建立等候', async () => {
    const fixture = await createFixture();
    const [s1, s2] = fixture.students;

    const first = (await invite(fixture, [s1!.id])).invites[0]!;
    const second = (await invite(fixture, [s1!.id])).invites[0]!;
    expect(second.inviteId).not.toBe(first.inviteId);

    const oldToken = await join(first.token, s1!.token);
    expect(oldToken.statusCode).toBe(409);

    const joined = await join(second.token, s1!.token);
    expect(joined.statusCode).toBe(200);
    const waitingId = joined.json().waitingId as string;
    expect(joined.json().status).toBe('waiting');

    const idempotent = await join(second.token, s1!.token);
    expect(idempotent.statusCode).toBe(200);
    expect(idempotent.json().waitingId).toBe(waitingId);

    const otherUser = await join(second.token, s2!.token);
    expect(otherUser.statusCode).toBe(404);
    const otherWaiting = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .select({ id: sessionWaitingRoom.id })
          .from(sessionWaitingRoom)
          .where(sql`${sessionWaitingRoom.userId} = ${s2!.id}`),
    );
    expect(otherWaiting).toHaveLength(0);

    const third = (await invite(fixture, [s2!.id])).invites[0]!;
    await withTenantContext(db, { orgId: fixture.orgId, userId: fixture.teacher.id }, (tx) =>
      tx.execute(
        sql`UPDATE session_remote_invites SET expires_at = now() - interval '1 minute' WHERE id = ${third.inviteId}`,
      ),
    );
    const expired = await join(third.token, s2!.token);
    expect(expired.statusCode).toBe(401);

    const admitted = await admit(fixture, waitingId);
    expect(admitted.statusCode).toBe(200);
    const replay = await join(second.token, s1!.token);
    expect(replay.statusCode).toBe(409);
  });

  it('核准建立參與者與 wsToken、重複核准 idempotent、拒絕不可進場', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);

    const waitingList = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/remote/waiting`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(waitingList.statusCode).toBe(200);
    expect(waitingList.json().waiting[0].waitingId).toBe(joinBody.waitingId);

    const firstAdmit = await admit(fixture, joinBody.waitingId);
    expect(firstAdmit.statusCode).toBe(200);
    const firstBody = firstAdmit.json();
    expect(firstBody.status).toBe('admitted');
    expect(firstBody.wsToken).toBeUndefined();

    const studentDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/remote/waiting/${joinBody.waitingId}`,
      headers: { authorization: `Bearer ${student.token}` },
    });
    expect(studentDetail.statusCode).toBe(200);
    expect(studentDetail.json().status).toBe('admitted');
    const claims = await verifyToken(studentDetail.json().wsToken, SECRET);
    expect(claims.role).toBe('student');
    expect(claims.sub).toBe(student.id);
    expect(claims.nodeRole).toBe('student');
    expect(claims.sessionId).toBe(fixture.sessionId);
    expect(claims.participantId).toBe(firstBody.participantId);
    expect(claims.inPhysicalRoom).toBe(false);

    const secondAdmit = await admit(fixture, joinBody.waitingId);
    expect(secondAdmit.statusCode).toBe(200);
    expect(secondAdmit.json().participantId).toBe(firstBody.participantId);

    const counts = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      async (tx) => {
        const participants = await tx
          .select({ id: sessionParticipants.id })
          .from(sessionParticipants)
          .where(sql`${sessionParticipants.sessionId} = ${fixture.sessionId} AND ${sessionParticipants.userId} = ${student.id}`);
        const attendance = await tx
          .select({ id: sessionAttendance.id })
          .from(sessionAttendance)
          .where(sql`${sessionAttendance.sessionId} = ${fixture.sessionId} AND ${sessionAttendance.userId} = ${student.id}`);
        const openIntervals = await tx
          .select({ id: sessionAttendanceIntervals.id })
          .from(sessionAttendanceIntervals)
          .where(sql`${sessionAttendanceIntervals.sessionId} = ${fixture.sessionId} AND ${sessionAttendanceIntervals.userId} = ${student.id} AND ${sessionAttendanceIntervals.leftAt} IS NULL`);
        return { participants, attendance, openIntervals };
      },
    );
    expect(counts.participants).toHaveLength(1);
    expect(counts.attendance).toHaveLength(1);
    expect(counts.openIntervals).toHaveLength(1);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/remote/waiting/${joinBody.waitingId}`,
      headers: { authorization: `Bearer ${student.token}` },
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().status).toBe('admitted');
    expect(detail.json().participantId).toBe(firstBody.participantId);
    expect(typeof detail.json().wsToken).toBe('string');

    const other = await inviteAndJoin(fixture, 1);
    const rejected = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/remote/waiting/${other.joinBody.waitingId}/reject`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json().status).toBe('rejected');

    const rejectedDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/remote/waiting/${other.joinBody.waitingId}`,
      headers: { authorization: `Bearer ${other.student.token}` },
    });
    expect(rejectedDetail.json().status).toBe('rejected');
    expect(rejectedDetail.json().wsToken).toBeUndefined();

    const rejectThenAdmit = await admit(fixture, other.joinBody.waitingId);
    expect(rejectThenAdmit.statusCode).toBe(409);
  });

  it('重發邀請撤銷舊邀請後，舊等候不可再核准', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);

    const resent = await invite(fixture, [student.id]);
    expect(resent.statusCode).toBe(201);
    const denied = await admit(fixture, joinBody.waitingId);
    expect(denied.statusCode).toBe(409);
  });

  it('課堂結束後不可再核准遠距等候', async () => {
    const fixture = await createFixture();
    const { joinBody } = await inviteAndJoin(fixture, 0);

    const ended = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/end`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(ended.statusCode).toBe(200);
    expect(ended.json().status).toBe('ended');

    const denied = await admit(fixture, joinBody.waitingId);
    expect(denied.statusCode).toBe(409);
  });

  it('邀請後被移出名冊，核准時拒絕', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);

    await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx.execute(
          sql`DELETE FROM course_enrollments WHERE course_id = ${fixture.courseId} AND user_id = ${student.id}`,
        ),
    );
    const denied = await admit(fixture, joinBody.waitingId);
    expect(denied.statusCode).toBe(403);
  });

  it('出席區間分鐘、離場結算與教師覆核', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);
    const admitted = await admit(fixture, joinBody.waitingId);
    expect(admitted.statusCode).toBe(200);

    await withTenantContext(db, { orgId: fixture.orgId, userId: fixture.teacher.id }, (tx) =>
      tx.execute(
        sql`UPDATE session_attendance_intervals SET joined_at = now() - interval '10 minutes'
            WHERE session_id = ${fixture.sessionId} AND user_id = ${student.id}`,
      ),
    );

    const leave = await app.inject({
      method: 'POST',
      url: '/api/v1/remote/leave',
      headers: { authorization: `Bearer ${student.token}` },
      payload: { sessionId: fixture.sessionId },
    });
    expect(leave.statusCode).toBe(200);
    expect(leave.json().closed).toBe(true);
    expect(leave.json().minutes).toBeGreaterThanOrEqual(9);
    expect(leave.json().minutes).toBeLessThanOrEqual(11);

    const leaveAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/remote/leave',
      headers: { authorization: `Bearer ${student.token}` },
      payload: { sessionId: fixture.sessionId },
    });
    expect(leaveAgain.statusCode).toBe(200);
    expect(leaveAgain.json().closed).toBe(false);

    const attendance = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/attendance`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(attendance.statusCode).toBe(200);
    const record = attendance
      .json()
      .attendance.find((row: { userId: string | null }) => row.userId === student.id);
    expect(record.mode).toBe('remote');
    expect(record.source).toBe('auto');
    expect(record.reviewStatus).toBe('pending');
    expect(record.minutes).toBeGreaterThanOrEqual(9);
    expect(record.firstJoinedAt).not.toBeNull();

    const reviewed = await app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${fixture.sessionId}/attendance/${student.id}`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
      payload: { mode: 'excused', reason: '病假' },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().mode).toBe('excused');
    expect(reviewed.json().source).toBe('teacher');
    expect(reviewed.json().reviewStatus).toBe('approved');

    const after = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/attendance`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    const updated = after
      .json()
      .attendance.find((row: { userId: string | null }) => row.userId === student.id);
    expect(updated.mode).toBe('excused');
    expect(updated.reason).toBe('病假');
    expect(updated.reviewStatus).toBe('approved');
  });

  it('發言請求、授權、撤銷與權限邊界', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);
    const admitted = await admit(fixture, joinBody.waitingId);
    const participantId = admitted.json().participantId as string;

    const request = await app.inject({
      method: 'POST',
      url: '/api/v1/remote/speaking/request',
      headers: { authorization: `Bearer ${student.token}` },
      payload: { sessionId: fixture.sessionId },
    });
    expect(request.statusCode).toBe(200);
    expect(request.json().requested).toBe(true);

    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/speaking`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().pending.map((row: { participantId: string }) => row.participantId)).toContain(
      participantId,
    );

    const grant = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/speaking/${participantId}`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
      payload: { allowed: true },
    });
    expect(grant.statusCode).toBe(200);
    expect(signals.at(-1)).toMatchObject({
      sessionId: fixture.sessionId,
      speaking: { participantId, allowed: true },
    });

    const afterGrant = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/speaking`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(afterGrant.json().pending).toHaveLength(0);
    expect(afterGrant.json().allowed).toHaveLength(1);

    const revoke = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/speaking/${participantId}`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
      payload: { allowed: false },
    });
    expect(revoke.statusCode).toBe(200);
    expect(signals.at(-1)).toMatchObject({
      sessionId: fixture.sessionId,
      speaking: { participantId, allowed: false },
    });
    const afterRevoke = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/speaking`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(afterRevoke.json().allowed).toHaveLength(0);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/sessions/${fixture.sessionId}/remote-invites`,
          headers: { authorization: `Bearer ${student.token}` },
          payload: { userIds: [student.id] },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/sessions/${fixture.sessionId}/speaking`,
          headers: { authorization: `Bearer ${student.token}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (await app.inject({ method: 'POST', url: '/api/v1/remote/join', payload: { token: 'x'.repeat(32) } }))
        .statusCode,
    ).toBe(401);
  });

  it('遠距名冊只回本班學生：教師本人與非名冊者不列入', async () => {
    const fixture = await createFixture();
    const stamp = Date.now();

    const coTeacher = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .insert(users)
          .values({
            orgId: fixture.orgId,
            email: `co-${stamp}@edu.tw`,
            displayName: '王副導',
            role: 'teacher',
          })
          .returning(),
    );
    await withTenantContext(db, { orgId: fixture.orgId, userId: fixture.teacher.id }, (tx) =>
      tx.insert(courseEnrollments).values({
        orgId: fixture.orgId,
        courseId: fixture.courseId,
        userId: coTeacher[0]!.id,
        courseRole: 'co_teacher',
      }),
    );

    const roster = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/remote-roster`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(roster.statusCode).toBe(200);
    const students = roster.json().students as Array<{ userId: string; displayName: string }>;
    expect(students.map((row) => row.userId).sort()).toEqual(
      [fixture.students[0]!.id, fixture.students[1]!.id].sort(),
    );
    expect(students.map((row) => row.displayName).sort()).toEqual(['乙生', '甲生']);
    expect(students.some((row) => row.userId === coTeacher[0]!.id)).toBe(false);
    expect(students.some((row) => row.userId === fixture.teacher.id)).toBe(false);
    expect(students.some((row) => row.userId === fixture.outsider.id)).toBe(false);
  });

  it('遠距名冊權限：跨班 404、學生 403、未登入 401', async () => {
    const fixture = await createFixture();
    const stamp = Date.now();

    const sameOrgTeachers = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .insert(users)
          .values({
            orgId: fixture.orgId,
            email: `roster-t2-${stamp}@edu.tw`,
            displayName: '陳老師',
            role: 'teacher',
          })
          .returning(),
    );
    const sameOrgToken = await signToken(
      { sub: sameOrgTeachers[0]!.id, orgId: fixture.orgId, role: 'teacher' },
      SECRET,
    );
    const crossClass = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/remote-roster`,
      headers: { authorization: `Bearer ${sameOrgToken}` },
    });
    expect(crossClass.statusCode).toBe(404);

    const asStudent = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/remote-roster`,
      headers: { authorization: `Bearer ${fixture.students[0]!.token}` },
    });
    expect(asStudent.statusCode).toBe(403);

    const anonymous = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/remote-roster`,
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('跨班與跨機構課堂一律 404', async () => {
    const fixture = await createFixture();
    const { joinBody } = await inviteAndJoin(fixture, 0);
    await admit(fixture, joinBody.waitingId);

    const stamp = Date.now();
    const sameOrgTeachers = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .insert(users)
          .values({
            orgId: fixture.orgId,
            email: `t2-${stamp}@edu.tw`,
            displayName: '陳老師',
            role: 'teacher',
          })
          .returning(),
    );
    const sameOrgToken = await signToken(
      { sub: sameOrgTeachers[0]!.id, orgId: fixture.orgId, role: 'teacher' },
      SECRET,
    );
    const crossClass = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/attendance`,
      headers: { authorization: `Bearer ${sameOrgToken}` },
    });
    expect(crossClass.statusCode).toBe(404);

    const crossInvite = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/remote-invites`,
      headers: { authorization: `Bearer ${sameOrgToken}` },
      payload: { userIds: [fixture.students[0]!.id] },
    });
    expect(crossInvite.statusCode).toBe(404);

    const crossWaiting = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/remote/waiting`,
      headers: { authorization: `Bearer ${sameOrgToken}` },
    });
    expect(crossWaiting.statusCode).toBe(404);

    const otherReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '他校',
        orgSlug: `other-org-${stamp}`,
        email: `t3-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '他校老師',
      },
    });
    const other = otherReg.json();
    const crossOrgToken = await signToken(
      { sub: other.user.id, orgId: other.user.orgId, role: 'teacher' },
      SECRET,
    );
    const crossOrg = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${fixture.sessionId}/attendance`,
      headers: { authorization: `Bearer ${crossOrgToken}` },
    });
    expect(crossOrg.statusCode).toBe(404);
  });
  it('重發邀請時舊等候自動標為 rejected', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);
    const resent = await invite(fixture, [student.id]);
    expect(resent.statusCode).toBe(201);
    const waitingRows = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .select({ status: sessionWaitingRoom.status })
          .from(sessionWaitingRoom)
          .where(sql`${sessionWaitingRoom.id} = ${joinBody.waitingId}`),
    );
    expect(waitingRows[0]!.status).toBe('rejected');
  });

  it('課堂結束後等候詳情不再簽發 wsToken', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);
    await admit(fixture, joinBody.waitingId);
    const ended = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/end`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(ended.statusCode).toBe(200);
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/remote/waiting/${joinBody.waitingId}`,
      headers: { authorization: `Bearer ${student.token}` },
    });
    expect(detail.statusCode).toBe(409);
    expect(detail.json().wsToken).toBeUndefined();
  });

  it('移出名冊後等候詳情不再簽發 wsToken', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);
    await admit(fixture, joinBody.waitingId);
    await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx.execute(
          sql`DELETE FROM course_enrollments WHERE course_id = ${fixture.courseId} AND user_id = ${student.id}`,
        ),
    );
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/remote/waiting/${joinBody.waitingId}`,
      headers: { authorization: `Bearer ${student.token}` },
    });
    expect(detail.statusCode).toBe(403);
    expect(detail.json().wsToken).toBeUndefined();
  });

  it('課堂結束會關閉遠距出席區間並結算分鐘', async () => {
    const fixture = await createFixture();
    const { student, joinBody } = await inviteAndJoin(fixture, 0);
    await admit(fixture, joinBody.waitingId);
    await withTenantContext(db, { orgId: fixture.orgId, userId: fixture.teacher.id }, (tx) =>
      tx.execute(
        sql`UPDATE session_attendance_intervals SET joined_at = now() - interval '10 minutes'
            WHERE session_id = ${fixture.sessionId} AND user_id = ${student.id}`,
      ),
    );
    const ended = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${fixture.sessionId}/end`,
      headers: { authorization: `Bearer ${fixture.teacherToken}` },
    });
    expect(ended.statusCode).toBe(200);
    const intervals = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .select({ leftAt: sessionAttendanceIntervals.leftAt })
          .from(sessionAttendanceIntervals)
          .where(sql`${sessionAttendanceIntervals.sessionId} = ${fixture.sessionId}`),
    );
    expect(intervals[0]!.leftAt).not.toBeNull();
    const attendanceRows = await withTenantContext(
      db,
      { orgId: fixture.orgId, userId: fixture.teacher.id },
      (tx) =>
        tx
          .select({ minutes: sessionAttendance.minutes })
          .from(sessionAttendance)
          .where(sql`${sessionAttendance.sessionId} = ${fixture.sessionId}`),
    );
    expect(attendanceRows[0]!.minutes).toBeGreaterThanOrEqual(9);
  });

});
