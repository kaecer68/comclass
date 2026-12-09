import { describe, expect, it, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb, users, withTenantContext } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M3.5-fix course enrollment and parent-link security boundaries', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('locks enroll-by-code to students, masks enroll codes, and closes parent-link enumeration', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '示範中學',
        orgSlug: `demo-m35f-${stamp}`,
        email: `admin-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '教務主任',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token: teacherToken, user: teacherUser } = reg.json();

    const seeded = await withTenantContext(
      db,
      { orgId: teacherUser.orgId, userId: teacherUser.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: teacherUser.orgId,
              email: `stu-${stamp}@edu.tw`,
              displayName: '林同學',
              role: 'student',
            },
            {
              orgId: teacherUser.orgId,
              email: `stu2-${stamp}@edu.tw`,
              displayName: '陳同學',
              role: 'student',
            },
            {
              orgId: teacherUser.orgId,
              email: `par-${stamp}@edu.tw`,
              displayName: '林媽媽',
              role: 'parent',
            },
          ])
          .returning(),
    );
    const [stu, stu2, par] = seeded;
    // 真正的教師（非管理員）帳號，用於驗證教師邊界
    const [plainTeacher] = await withTenantContext(
      db,
      { orgId: teacherUser.orgId, userId: teacherUser.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: teacherUser.orgId,
              email: `plain-t-${stamp}@edu.tw`,
              displayName: '授課老師',
              role: 'teacher',
            },
          ])
          .returning(),
    );
    const plainTeacherToken = await signToken(
      { sub: plainTeacher!.id, orgId: teacherUser.orgId, role: 'teacher' },
      SECRET,
    );
    const stuToken = await signToken(
      { sub: stu!.id, orgId: teacherUser.orgId, role: 'student' },
      SECRET,
    );
    const stu2Token = await signToken(
      { sub: stu2!.id, orgId: teacherUser.orgId, role: 'student' },
      SECRET,
    );
    const parToken = await signToken(
      { sub: par!.id, orgId: teacherUser.orgId, role: 'parent' },
      SECRET,
    );

    const stuCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: { name: '非法班', subject: '數學', gradeBand: '國中', academicTerm: '115上' },
    });
    expect(stuCreate.statusCode).toBe(403);

    const cRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { name: '八年二班', subject: '自然', gradeBand: '國中', academicTerm: '115上' },
    });
    expect(cRes.statusCode).toBe(201);
    const { id: courseId, enrollCode } = cRes.json();

    // 教師輸入班級代碼不再自動成為 co_teacher
    const teacherEnroll = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: { authorization: `Bearer ${plainTeacherToken}` },
      payload: { enrollCode },
    });
    expect(teacherEnroll.statusCode).toBe(403);

    // 學生可用代碼加入；回應不得包含班級代碼
    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: { authorization: `Bearer ${stuToken}` },
      payload: { enrollCode },
    });
    expect(enrollRes.statusCode).toBe(200);
    expect(enrollRes.json().id).toBe(courseId);
    expect(enrollRes.json().enrollCode).toBeNull();

    // 學生列表不得看到班級代碼
    const stuList = await app.inject({
      method: 'GET',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(stuList.statusCode).toBe(200);
    expect(stuList.json()[0].enrollCode).toBeNull();

    // 教師（管理者）列表看得到代碼
    const teacherList = await app.inject({
      method: 'GET',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(teacherList.json()[0].enrollCode).toBe(enrollCode);

    // 第二名學生加入後，學生視角的名冊必須遮蔽其他同學的 Email
    await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: { authorization: `Bearer ${stu2Token}` },
      payload: { enrollCode },
    });
    const stuDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/courses/${courseId}`,
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(stuDetail.statusCode).toBe(200);
    const members = stuDetail.json().members as Array<{
      userId: string;
      email: string | null;
    }>;
    expect(members.find((m) => m.userId === stu!.id)?.email).toBe(`stu-${stamp}@edu.tw`);
    expect(members.find((m) => m.userId === stu2!.id)?.email).toBeNull();

    // 教師／學生不可建立或讀取親子綁定
    const teacherLink = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${plainTeacherToken}` },
      payload: { parentUserId: par!.id, studentUserId: stu!.id },
    });
    expect(teacherLink.statusCode).toBe(403);
    const stuLinks = await app.inject({
      method: 'GET',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${stuToken}` },
    });
    expect(stuLinks.statusCode).toBe(403);

    // 家長自行申請：201 但 pending 時不得回傳學生真實姓名與 Email
    const linkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${parToken}` },
      payload: { studentEmail: `stu-${stamp}@edu.tw` },
    });
    expect(linkRes.statusCode).toBe(201);
    expect(linkRes.json().status).toBe('pending');
    expect(linkRes.json().studentDisplayName).toBeNull();
    expect(linkRes.json().studentEmail).toBeNull();

    // 家長查自己的綁定：同樣遮蔽 pending 的學生資料
    const parLinks = await app.inject({
      method: 'GET',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${parToken}` },
    });
    expect(parLinks.statusCode).toBe(200);
    expect(parLinks.json()).toHaveLength(1);
    expect(parLinks.json()[0].studentDisplayName).toBeNull();

    // 枚舉預言機關閉：不存在的 email 與角色不符回同一個 404 訊息
    const enumProbe = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${parToken}` },
      payload: { studentEmail: `nobody-${stamp}@edu.tw` },
    });
    expect(enumProbe.statusCode).toBe(404);
    expect(enumProbe.json().error.message).toBe('找不到對應的家長或學生，請確認電子郵件');

    const roleProbe = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${parToken}` },
      payload: { studentEmail: `par-${stamp}@edu.tw` },
    });
    expect(roleProbe.statusCode).toBe(404);
    expect(roleProbe.json().error.message).toBe('找不到對應的家長或學生，請確認電子郵件');

    // 教師非 admin -> 403（名冊與綁定的管理權限分離）
    const teacherLinks = await app.inject({
      method: 'GET',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${plainTeacherToken}` },
    });
    expect(teacherLinks.statusCode).toBe(403);

    const beforeApprove = await app.inject({
      method: 'GET',
      url: '/api/v1/parent/overview',
      headers: { authorization: `Bearer ${parToken}` },
    });
    expect(beforeApprove.statusCode).toBe(200);
    expect(beforeApprove.json().children).toHaveLength(0);

    // 機構管理員可見全校綁定（含姓名），核准後家長才看得到孩子
    const [orgAdmin] = await withTenantContext(
      db,
      { orgId: teacherUser.orgId, userId: teacherUser.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: teacherUser.orgId,
              email: `orgadm-${stamp}@edu.tw`,
              displayName: '王主任',
              role: 'org_admin',
            },
          ])
          .returning(),
    );
    const orgAdminToken = await signToken(
      { sub: orgAdmin!.id, orgId: teacherUser.orgId, role: 'org_admin' },
      SECRET,
    );
    const adminLinks = await app.inject({
      method: 'GET',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${orgAdminToken}` },
    });
    expect(adminLinks.statusCode).toBe(200);
    expect(adminLinks.json()[0].studentDisplayName).toBe('林同學');

    const linkId = adminLinks.json()[0].id as string;
    const approve = await app.inject({
      method: 'PATCH',
      url: `/api/v1/parent-links/${linkId}`,
      headers: { authorization: `Bearer ${orgAdminToken}` },
      payload: { status: 'approved' },
    });
    expect(approve.statusCode).toBe(200);

    const afterApprove = await app.inject({
      method: 'GET',
      url: '/api/v1/parent/overview',
      headers: { authorization: `Bearer ${parToken}` },
    });
    expect(afterApprove.statusCode).toBe(200);
    expect(afterApprove.json().children).toHaveLength(1);
    expect(afterApprove.json().children[0].displayName).toBe('林同學');

    // 撤銷後家長再次申請：revoked 應重新進入 pending
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/parent-links/${linkId}`,
      headers: { authorization: `Bearer ${orgAdminToken}` },
      payload: { status: 'revoked' },
    });
    const relink = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: { authorization: `Bearer ${parToken}` },
      payload: { studentEmail: `STU-${stamp}@edu.tw` },
    });
    expect(relink.statusCode).toBe(201);
    expect(relink.json().status).toBe('pending');
  });
});
