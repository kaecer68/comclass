import { expect, test } from '@playwright/test';

// M4 殘項：四角色同場閉環
// 學校管理建帳 → 學生進班（6 碼）→ 外景節點收任務卡 → 家長申請綁定 → 管理員核准 → 家長看到孩子
test('M4 four-role closed loop', async ({ browser, request }) => {
  const stamp = Date.now();
  const base = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });

  // 1) 創始人（org_admin，兼教師）
  const reg = await request.post(`${base}/api/v1/auth/register`, {
    data: {
      orgName: '四角色學校',
      orgSlug: `roles-${stamp}`,
      email: `roles-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '校務老師',
    },
  });
  const founder = await reg.json();
  const founderToken = founder.token as string;

  // 2) 學校管理建立班級與師生帳密
  const course = await (
    await request.post(`${base}/api/v1/courses`, {
      headers: auth(founderToken),
      data: { name: '三年二班', subject: '自然', gradeBand: '國小', academicTerm: '115上' },
    })
  ).json();
  const _student = await (
    await request.post(`${base}/api/v1/admin/users`, {
      headers: auth(founderToken),
      data: {
        email: `stu-${stamp}@edu.tw`,
        displayName: '陳小光',
        role: 'student',
        password: 'Student123!',
      },
    })
  ).json();
  const _parent = await (
    await request.post(`${base}/api/v1/admin/users`, {
      headers: auth(founderToken),
      data: {
        email: `par-${stamp}@edu.tw`,
        displayName: '陳媽媽',
        role: 'parent',
        password: 'Parent123!',
      },
    })
  ).json();

  // 3) 學生以 6 碼進班
  const stuLogin = await (
    await request.post(`${base}/api/v1/auth/login`, {
      data: { email: `stu-${stamp}@edu.tw`, password: 'Student123!' },
    })
  ).json();
  const stuToken = stuLogin.token as string;
  const enroll = await request.post(`${base}/api/v1/courses/enroll-by-code`, {
    headers: auth(stuToken),
    data: { enrollCode: course.enrollCode },
  });
  expect(enroll.status()).toBe(200);

  // 4) 教師開課（綁班級）
  const lesson = await (
    await request.post(`${base}/api/v1/lessons`, {
      headers: auth(founderToken),
      data: {
        title: '校園水生探索',
        subject: '自然',
        gradeBand: '國小',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-0000000000e4',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '尋找水生植物',
              curriculumCodes: [],
              payload: { slides: [{ title: '出發', markdown: '觀察' }] },
            },
          ],
        },
      },
    })
  ).json();
  const session = await (
    await request.post(`${base}/api/v1/sessions`, {
      headers: auth(founderToken),
      data: { lessonId: lesson.id, courseId: course.id, startMode: 'live' },
    })
  ).json();
  const sessionId = session.sessionId as string;
  const leadEnter = await (
    await request.post(`${base}/api/v1/sessions/${sessionId}/enter`, {
      headers: auth(founderToken),
    })
  ).json();

  // 5) 教師授課畫面指派外景任務
  const leadCtx = await browser.newContext();
  const lead = await leadCtx.newPage();
  await lead.addInitScript(
    ([id, ws, t]) => {
      sessionStorage.setItem('comclass.token', t);
      sessionStorage.setItem(`comclass.lead.${id}`, JSON.stringify({ sessionId: id, token: ws }));
    },
    [sessionId, leadEnter.wsToken, founderToken],
  );
  await lead.goto(`/sessions/${sessionId}/lead`);
  await lead.getByRole('tab', { name: /外景/ }).click();
  await expect(lead.getByText('外景指揮')).toBeVisible();
  await lead.getByPlaceholder('指派外景任務（例如：拍下水生植物與棲地）').fill('拍下萍蓬草的葉形');
  await lead.getByRole('button', { name: '指派任務' }).click();

  // 6) 學生外景端收到任務卡
  const stuCtx = await browser.newContext();
  const stu = await stuCtx.newPage();
  await stu.addInitScript((t) => {
    sessionStorage.setItem('comclass.token', t);
  }, stuToken);
  await stu.goto(`/field/${sessionId}`);
  await expect(stu.getByText('拍下萍蓬草的葉形')).toBeVisible({ timeout: 20_000 });
  await expect(stu.getByText(/線上同步中|離線暫存中/)).toBeVisible();

  // 7) 家長申請親子綁定
  const parLogin = await (
    await request.post(`${base}/api/v1/auth/login`, {
      data: { email: `par-${stamp}@edu.tw`, password: 'Parent123!' },
    })
  ).json();
  const parToken = parLogin.token as string;
  const link = await request.post(`${base}/api/v1/parent-links`, {
    headers: auth(parToken),
    data: { studentEmail: `stu-${stamp}@edu.tw` },
  });
  expect(link.status()).toBe(201);

  // 8) 學校管理核准 → 家長看到孩子
  const links = await (
    await request.get(`${base}/api/v1/parent-links`, { headers: auth(founderToken) })
  ).json();
  await request.patch(`${base}/api/v1/parent-links/${links[0].id}`, {
    headers: auth(founderToken),
    data: { status: 'approved' },
  });
  const overview = await (
    await request.get(`${base}/api/v1/parent/overview`, { headers: auth(parToken) })
  ).json();
  expect(overview.children).toHaveLength(1);
  expect(overview.children[0].displayName).toBe('陳小光');

  await leadCtx.close();
  await stuCtx.close();
});
