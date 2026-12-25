import { expect, test } from '@playwright/test';

// M4：教師指派外景任務即時推播至外景端任務卡
test('M4 field task broadcast from lead console to field node', async ({ browser, request }) => {
  const stamp = Date.now();
  const base = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';

  const reg = await request.post(`${base}/api/v1/auth/register`, {
    data: {
      orgName: 'M4 E2E 學校',
      orgSlug: `m4e2e-${stamp}`,
      email: `m4-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: 'M4 老師',
    },
  });
  expect(reg.ok()).toBeTruthy();
  const { token } = await reg.json();

  const lesson = await request.post(`${base}/api/v1/lessons`, {
    headers: { authorization: `Bearer ${token}` },
    data: {
      title: 'M4 水循環',
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: '0193f000-0000-7000-8000-0000000000e2',
            type: 'presentation',
            phase: 'in_class',
            order: 0,
            title: '外景觀察',
            curriculumCodes: [],
            payload: { slides: [{ title: '出發', markdown: '觀察水循環' }] },
          },
        ],
      },
    },
  });
  expect(lesson.ok()).toBeTruthy();
  const session = await request.post(`${base}/api/v1/sessions`, {
    headers: { authorization: `Bearer ${token}` },
    data: { lessonId: (await lesson.json()).id, startMode: 'live' },
  });
  expect(session.ok()).toBeTruthy();
  const { sessionId } = await session.json();

  const enter = await request.post(`${base}/api/v1/sessions/${sessionId}/enter`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const { wsToken } = await enter.json();

  // 教師授課畫面
  const leadCtx = await browser.newContext();
  const lead = await leadCtx.newPage();
  await lead.addInitScript(
    ([id, ws, loginToken]) => {
      sessionStorage.setItem('comclass.token', loginToken);
      sessionStorage.setItem(`comclass.lead.${id}`, JSON.stringify({ sessionId: id, token: ws }));
    },
    [sessionId, wsToken, token],
  );
  await lead.goto(`/sessions/${sessionId}/lead`);
  await lead.getByRole('tab', { name: /外景/ }).click();
  await expect(lead.getByText('外景指揮')).toBeVisible();

  // 外景端（同一教師帳號以 field 身分進班）
  const fieldCtx = await browser.newContext();
  const field = await fieldCtx.newPage();
  await field.addInitScript((t) => {
    sessionStorage.setItem('comclass.token', t);
  }, token);
  await field.goto(`/field/${sessionId}`);
  await expect(field.getByText('教師尚未指派任務')).toBeVisible();

  // 指派任務 → 外景端即時出現任務卡
  await lead.getByPlaceholder('指派外景任務（例如：拍下水生植物與棲地）').fill('拍下溪流的侵蝕痕跡');
  await lead.getByRole('button', { name: '指派任務' }).click();
  await expect(field.getByText('目前任務')).toBeVisible();
  await expect(field.getByText('拍下溪流的侵蝕痕跡')).toBeVisible();

  // 清除任務 → 外景端回到未指派狀態
  await lead.getByRole('button', { name: '清除任務' }).click();
  await expect(field.getByText('教師尚未指派任務')).toBeVisible();

  await leadCtx.close();
  await fieldCtx.close();
});
