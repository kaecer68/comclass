import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { Client } from 'pg';

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function registerOrg(
  request: import('@playwright/test').APIRequestContext,
  stamp: string,
  prefix: string,
  displayName: string,
) {
  const response = await request.post(`${API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `M85C ${prefix} 學校 ${stamp}`,
      orgSlug: `m85c-${prefix}-${stamp}`.slice(0, 40),
      email: `m85c-${prefix}-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName,
    },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as {
    token: string;
    user: { id: string; orgId: string };
  };
}

async function joinBridgeViaUi(page: Page, inviteCode: string, classLabel: string) {
  await page.goto('/bridge/join');
  await page.getByLabel('聯網邀請碼').fill(inviteCode);
  await page.getByLabel('本班名稱（選填）').fill(classLabel);
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/sessions/bridge/join') &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '加入聯網' }).click();
  const response = await responsePromise;
  expect(response.ok()).toBeTruthy();
  const joined = (await response.json()) as {
    sessionId: string;
    classGroupId: string;
    participantId: string;
    wsToken: string;
  };
  await expect(page).toHaveURL(new RegExp(`/sessions/${joined.sessionId}/lead$`));
  return joined;
}

function classCard(page: Page, label: string) {
  return page
    .locator('div.rounded-xl')
    .filter({ hasText: label })
    .filter({ has: page.getByRole('button', { name: /移交主講|准許此班發言|結束發言|收回主講/ }) })
    .first();
}

test('M8.5-C 多班聯網：N=1→N=4、主講移交收回、發言、匿名轉送、大屏匿名投射與學生白板 AI', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}`;
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();

  try {
    const leadReg = await registerOrg(request, stamp, 'lead', '林怡君');
    const tokenA = leadReg.token;
    const orgA = leadReg.user.orgId;

    const lessonResponse = await request.post(`${API_BASE}/api/v1/lessons`, {
      headers: auth(tokenA),
      data: {
        title: 'M85C 潮間帶共學',
        subject: '自然科學',
        gradeBand: '高一',
        contentLicense: 'cc_by',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-0000000000b1',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '潮間帶觀察',
              curriculumCodes: [],
              payload: {
                slides: [{ title: '溪流溶氧', markdown: '一起觀察水溫與溶氧的關係。' }],
              },
            },
            {
              id: '0193f000-0000-7000-8000-0000000000b2',
              type: 'whiteboard',
              phase: 'in_class',
              order: 1,
              title: '溪流溶氧圖',
              curriculumCodes: [],
              payload: { mode: 'class' },
            },
          ],
        },
      },
    });
    expect(lessonResponse.ok()).toBeTruthy();
    const lesson = (await lessonResponse.json()) as { id: string };

    const sessionResponse = await request.post(`${API_BASE}/api/v1/sessions`, {
      headers: auth(tokenA),
      data: { lessonId: lesson.id, startMode: 'live' },
    });
    expect(sessionResponse.ok()).toBeTruthy();
    const session = (await sessionResponse.json()) as {
      sessionId: string;
      joinCode: string;
      pairingCode: string;
      wsToken: string;
    };

    const aiSettings = await request.patch(
      `${API_BASE}/api/v1/sessions/${session.sessionId}/ai-settings`,
      { headers: auth(tokenA), data: { enabled: true, maxHintLevel: 3 } },
    );
    expect(aiSettings.ok()).toBeTruthy();

    const projectorPair = await request.post(`${API_BASE}/api/v1/sessions/pair-projector`, {
      data: { pairingCode: session.pairingCode },
    });
    expect(projectorPair.ok()).toBeTruthy();
    const projector = (await projectorPair.json()) as { wsToken: string };

    // 同校教師 B（admin 建立）
    const teacherBEmail = `m85c-same-${stamp}@edu.tw`;
    const createB = await request.post(`${API_BASE}/api/v1/admin/users`, {
      headers: auth(tokenA),
      data: {
        email: teacherBEmail,
        displayName: '王大同',
        role: 'teacher',
        password: 'Teacher123!',
      },
    });
    expect(createB.ok()).toBeTruthy();
    const loginB = await request.post(`${API_BASE}/api/v1/auth/login`, {
      data: { email: teacherBEmail, password: 'Teacher123!' },
    });
    const tokenB = ((await loginB.json()) as { token: string }).token;

    // 跨校教師 C、D
    const regC = await registerOrg(request, stamp, 'crossc', '陳志明');
    const regD = await registerOrg(request, stamp, 'crossd', '李小花');

    const leadCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const lead = await leadCtx.newPage();
    await lead.addInitScript(
      ([id, ws, token]) => {
        sessionStorage.setItem('comclass.token', token);
        sessionStorage.setItem(`comclass.lead.${id}`, JSON.stringify({ token: ws }));
      },
      [session.sessionId, session.wsToken, tokenA],
    );
    await lead.goto(`/sessions/${session.sessionId}/lead`);
    await expect(lead.getByText('潮間帶觀察').first()).toBeVisible();

    // 單班時不顯示聯網三欄，沿用既有單班介面
    await expect(lead.getByText('班級與發言')).toHaveCount(0);
    await lead.getByRole('button', { name: /班班相聯/ }).click();
    const linkDialog = lead.getByRole('dialog', { name: '班班相聯' });
    await linkDialog.getByRole('button', { name: '產生聯網邀請碼' }).click();
    await expect(linkDialog.getByText(/邀請碼：/)).toBeVisible();
    const dialogText = await linkDialog.innerText();
    const inviteCode = dialogText.match(/邀請碼：\s*([A-Z0-9]{6,12})/)?.[1];
    expect(inviteCode).toBeTruthy();
    await linkDialog.getByRole('button', { name: '關閉' }).click();

    const bCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageB = await bCtx.newPage();
    await pageB.addInitScript((token) => sessionStorage.setItem('comclass.token', token), tokenB);
    const joinedB = await joinBridgeViaUi(pageB, inviteCode!, '同校王老師班');
    await expect(pageB.getByText('本班舉手初篩（僅本班教師可見真實姓名）')).toBeVisible();
    await expect(lead.getByText('2 班同步共學中')).toBeVisible();

    const cCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageC = await cCtx.newPage();
    await pageC.addInitScript((token) => sessionStorage.setItem('comclass.token', token), regC.token);
    await joinBridgeViaUi(pageC, inviteCode!, '跨校陳老師班');
    await expect(pageC.getByText('本班舉手初篩（僅本班教師可見真實姓名）')).toBeVisible();
    await expect(lead.getByText('3 班同步共學中')).toBeVisible();

    const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageD = await dCtx.newPage();
    await pageD.addInitScript((token) => sessionStorage.setItem('comclass.token', token), regD.token);
    await joinBridgeViaUi(pageD, inviteCode!, '跨校李老師班');
    await expect(pageD.getByText('本班舉手初篩（僅本班教師可見真實姓名）')).toBeVisible();
    await expect(lead.getByText('4 班同步共學中')).toBeVisible();
    await expect(lead.getByText('跨校陳老師班').first()).toBeVisible();

    // 移交主講與一鍵收回
    const crossCard = classCard(lead, '跨校陳老師班');
    await crossCard.getByRole('button', { name: '移交主講' }).click();
    await expect(lead.getByRole('button', { name: '收回主講權' })).toBeVisible();
    await lead.getByRole('button', { name: '收回主講權' }).click();
    await expect(lead.getByRole('button', { name: '收回主講權' })).toHaveCount(0);

    // 協同兩段式申請發言
    await pageB.getByRole('button', { name: '申請本班發言' }).click();
    const sameCard = classCard(lead, '同校王老師班');
    await expect(sameCard.getByText('舉手申請發言')).toBeVisible();
    await sameCard.getByRole('button', { name: '准許此班發言' }).click();
    await expect(pageB.getByRole('button', { name: '本班發言中（點我結束發言）' })).toBeVisible();
    await pageB.getByRole('button', { name: '本班發言中（點我結束發言）' }).click();
    await expect(pageB.getByRole('button', { name: '申請本班發言' })).toBeVisible();

    // 協同二次確認緊急插話
    await pageC.getByRole('button', { name: '緊急插話' }).click();
    const confirmInterrupt = pageC.getByRole('dialog', { name: '確認要緊急插話嗎？' });
    await confirmInterrupt.getByRole('button', { name: '確認緊急插話' }).click();
    await expect(pageC.getByRole('button', { name: '本班發言中（點我結束發言）' })).toBeVisible();
    await expect(classCard(lead, '跨校陳老師班').getByText('發言中（自動靜音他班）')).toBeVisible();
    await pageC.getByRole('button', { name: '本班發言中（點我結束發言）' }).click();
    await expect(pageC.getByRole('button', { name: '申請本班發言' })).toBeVisible();

    // 學生加入同校王老師班（以已登入學生帳號加入，並歸入本班群組）
    const studentEmail = `m85c-student-${stamp}@edu.tw`;
    const studentCreate = await request.post(`${API_BASE}/api/v1/admin/users`, {
      headers: auth(tokenA),
      data: {
        email: studentEmail,
        displayName: '王小明',
        role: 'student',
        password: 'Student123!',
      },
    });
    expect(studentCreate.ok()).toBeTruthy();
    const studentLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
      data: { email: studentEmail, password: 'Student123!' },
    });
    const studentToken = ((await studentLogin.json()) as { token: string }).token;
    const joinStudent = await request.post(`${API_BASE}/api/v1/sessions/join`, {
      headers: auth(studentToken),
      data: { joinCode: session.joinCode, displayName: '王小明', inPhysicalRoom: true },
    });
    expect(joinStudent.ok()).toBeTruthy();
    const studentJoined = (await joinStudent.json()) as {
      sessionId: string;
      participantId: string;
      wsToken: string;
    };
    await db.query('BEGIN');
    await db.query("SELECT set_config('app.current_org_id', $1, true)", [orgA]);
    await db.query(
      'UPDATE session_participants SET class_group_id = $1, member_org_id = $2 WHERE id = $3',
      [joinedB.classGroupId, orgA, studentJoined.participantId],
    );
    await db.query('COMMIT');

    const studentCtx = await browser.newContext({ viewport: { width: 820, height: 1180 } });
    const student = await studentCtx.newPage();
    await student.addInitScript(
      ([id, ws, token]) => {
        sessionStorage.setItem('comclass.token', token);
        sessionStorage.setItem(
          `comclass.student.${id}`,
          JSON.stringify({ sessionId: id, token: ws }),
        );
      },
      [session.sessionId, studentJoined.wsToken, studentToken],
    );
    await student.goto(`/sessions/${session.sessionId}/student`);
    await expect(student.getByText('潮間帶觀察').first()).toBeVisible();
    await student.getByRole('button', { name: '舉手求助' }).click();
    await expect(pageB.getByText(/王小明/).first()).toBeVisible();
    const handRow = pageB
      .locator('div.rounded-xl')
      .filter({ hasText: '王小明' })
      .filter({ has: pageB.getByRole('button', { name: /匿名轉送主講/ }) })
      .first();
    await handRow.getByRole('button', { name: /匿名轉送主講/ }).click();
    await expect(lead.getByText(/匿名學生 S-01/)).toBeVisible();
    await expect(lead.locator('body')).not.toContainText('王小明');

    // 大屏：零按鈕、匿名作品投射、零實名
    const projectorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const projectorPage = await projectorCtx.newPage();
    await projectorPage.addInitScript(
      ([id, ws]) => {
        sessionStorage.setItem(`comclass.projector.${id}`, JSON.stringify({ token: ws }));
      },
      [session.sessionId, projector.wsToken],
    );
    await projectorPage.goto(`/sessions/${session.sessionId}/projector`);
    await expect(projectorPage.locator('[data-theme="projector"]')).toBeVisible();
    await expect(projectorPage.getByRole('button')).toHaveCount(0);
    await expect(projectorPage.getByText('4 班共學中')).toBeVisible();
    const anonymousCard = lead
      .locator('div.rounded-xl')
      .filter({ hasText: /匿名小組 #/ })
      .filter({ has: lead.getByRole('button', { name: '匿名投射大屏' }) })
      .first();
    await anonymousCard.getByRole('button', { name: '匿名投射大屏' }).click();
    await expect(projectorPage.getByTestId('projector-group-work')).toBeVisible();
    await expect(projectorPage.getByText(/匿名小組 #/)).toBeVisible();
    await expect(projectorPage.locator('body')).not.toContainText('王小明');

    // 學生白板內嵌（無彈窗）、題目條收折與 AI 自由提問快捷題
    await lead.getByRole('button', { name: /溪流溶氧圖/ }).click();
    await expect(student.getByRole('button', { name: '收折題目' })).toBeVisible();
    await expect(student.getByRole('dialog', { name: '共用電子白板' })).toHaveCount(0);
    await student.getByRole('button', { name: '收折題目' }).click();
    await expect(student.getByRole('button', { name: '展開題目' })).toBeVisible();
    const aiQuick = student.getByRole('button', { name: '為什麼水溫低溶氧高？' });
    await expect(aiQuick).toBeVisible();
    await aiQuick.click();
    await expect(student.getByPlaceholder('輸入你想問的問題…')).toHaveValue('為什麼水溫低溶氧高？');

    // 全場鎖定與退回單班文案同步
    await lead.getByRole('button', { name: '鎖定全部 4 班學生畫面' }).click();
    await expect(lead.getByRole('button', { name: '解除全部 4 班鎖定' })).toBeVisible();
    await expect(student.getByText('請專心看投影畫面')).toBeVisible();

    await lead.getByRole('button', { name: /班班相聯/ }).click();
    const leaveDialog = lead.getByRole('dialog', { name: '班班相聯' });
    await leaveDialog.getByRole('button', { name: '中斷全部聯網（回到單班）' }).click();
    await expect(lead.getByRole('button', { name: '解除鎖定' })).toBeVisible();
    await expect(lead.getByText('班級與發言')).toHaveCount(0);

    await leadCtx.close();
    await bCtx.close();
    await cCtx.close();
    await dCtx.close();
    await studentCtx.close();
    await projectorCtx.close();
  } finally {
    await db.end();
  }
});
