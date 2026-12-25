import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

const HUB_API_BASE = process.env.E2E_HUB_API_BASE ?? 'http://127.0.0.1:3005';
const SCHOOL_API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const HUB_DATABASE_URL =
  process.env.HUB_TEST_DATABASE_URL ??
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const FORBIDDEN = /YouTube IFrame|youtube-nocookie|台灣法遵閘門|百寶箱・輔導團・治理|OER/;

async function registerHub(
  request: APIRequestContext,
  email: string,
  displayName: string,
): Promise<{ token: string; user: { id: string; role: string } }> {
  const response = await request.post(`${HUB_API_BASE}/hub-api/v1/auth/register`, {
    data: { email, password: 'Password123!', displayName },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { token: string; user: { id: string; role: string } };
}

async function loginHub(
  request: APIRequestContext,
  email: string,
): Promise<{ token: string; user: { id: string; role: string } }> {
  const response = await request.post(`${HUB_API_BASE}/hub-api/v1/auth/login`, {
    data: { email, password: 'Password123!' },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { token: string; user: { id: string; role: string } };
}

async function setSessionTokens(page: import('@playwright/test').Page, hubToken?: string, schoolToken?: string) {
  await page.goto('/hub');
  await page.evaluate(
    ({ hubToken: nextHub, schoolToken: nextSchool }) => {
      sessionStorage.clear();
      if (nextHub) sessionStorage.setItem('comclass.hub.token', nextHub);
      if (nextSchool) sessionStorage.setItem('comclass.token', nextSchool);
    },
    { hubToken: hubToken ?? null, schoolToken: schoolToken ?? null },
  );
}

test('Hub-Free 切片 2 公開前台完整閉環：訪客搜尋預覽→私人存班→公開分享→校內 Fork→聯盟申請→管理員取下 410', async ({
  page,
  request,
}) => {
  test.setTimeout(240_000);
  const stamp = `${Date.now()}`;

  execFileSync(
    process.execPath,
    [resolve(process.cwd(), 'packages/hub-db/scripts/seed-demo.mjs')],
    { cwd: process.cwd(), env: { ...process.env, HUB_DATABASE_URL } },
  );

  // 1) 訪客免登入搜尋「牛頓」並預覽，檢核題在播放器旁、無禁用工程字眼
  await page.goto('/hub');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('找下週要上的活教案');
  await expect(page.getByRole('link', { name: '找現成教案' })).toBeVisible();
  await expect(page.getByRole('link', { name: '把影片／簡報變互動課' })).toBeVisible();
  await expect(page.getByRole('link', { name: '我的備課袋' })).toBeVisible();
  await expect(page.getByRole('link', { name: '加入共創聯盟' })).toBeVisible();
  await expect(page.getByText('平台內容把關後台')).toHaveCount(0);
  await page.getByLabel('關鍵字搜尋').fill('牛頓');
  const seedTitle = 'LIS 國中理化：牛頓第一運動定律與慣性';
  await expect(page.getByText(seedTitle)).toBeVisible();
  await page.getByRole('link', { name: '試看這堂課' }).first().click();
  await expect(page).toHaveURL(/\/hub\/resources\//);
  await expect(page.getByRole('link', { name: '← 返回找現成教案' })).toBeVisible();
  await expect(page.locator('iframe[title="課程影片或簡報"]')).toBeVisible();
  await expect(page.getByText(/公車突然煞車時，乘客身體會往哪裡傾？/)).toBeVisible();
  await expect(page.getByText(/請用慣性解釋為什麼安全帶很重要/)).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(FORBIDDEN);

  // 2) 教師產生器：私人存班零攔截
  const teacherEmail = `hub-teacher-${stamp}@edu.tw`;
  const teacher = await registerHub(request, teacherEmail, 'Hub 測試教師');
  await setSessionTokens(page, teacher.token);
  await page.goto('/hub/create');
  await page.getByLabel('資源標題').fill(`私人牛頓微課 ${stamp}`);
  await page.getByLabel('一句話摘要').fill('先存到班級，不打斷備課節奏');
  await page.getByLabel('學段').selectOption('國中');
  await page.getByLabel('學科').selectOption('自然科學');
  await page.getByLabel('外部影片或簡報網址').fill('https://www.youtube.com/watch?v=aircAruvnKk');
  await page.getByLabel('題目').fill('煞車時乘客往哪傾？');
  await page.getByLabel('選項（選填，以逗號分隔；兩個以上會變成選擇題）').fill('往前, 往後');
  const privateNav = page.waitForURL(/\/hub\/resources\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: '存到我的班級直接上課' }).click();
  await expect(page.getByRole('dialog', { name: '公開分享前快速確認' })).toHaveCount(0);
  await privateNav;
  const privateId = page.url().split('/').pop()!;
  await expect(page.getByRole('heading', { name: `私人牛頓微課 ${stamp}` })).toBeVisible();
  const privateDetail = await request.get(`${HUB_API_BASE}/hub-api/v1/resources/${privateId}`, {
    headers: { authorization: `Bearer ${teacher.token}` },
  });
  expect(privateDetail.ok()).toBeTruthy();
  const privateBody = (await privateDetail.json()) as { resource: { visibility: string } };
  expect(privateBody.resource.visibility).toBe('private');

  // 3) 公開分享需溫和確認、風險檢出阻擋、勾滿 4 項才可送出，確認後公開並獲得備課額度
  const declarationLabels = [
    '內容為本人原創，或已取得公開分享與改作授權。',
    '已移除出版社課本、習作或題庫掃描圖片與文字。',
    '不包含學生影像、聲音、姓名、座號或可辨識個資。',
    '外部來源為原權利人公開分享，且保留原授權標示。',
  ];
  await page.goto('/hub/create');
  await page.getByLabel('資源標題').fill(`康軒課本截圖分享 ${stamp}`);
  await page.getByRole('button', { name: '同時分享給全台老師（獲贈 +10 AI 備課額度）' }).click();
  const riskyDialog = page.getByRole('dialog', { name: '公開分享前快速確認' });
  await expect(riskyDialog).toBeVisible();
  await expect(riskyDialog.getByRole('alert')).toContainText('請先移除或替換疑慮內容後再試');
  for (const label of declarationLabels) {
    await riskyDialog.getByLabel(label).check();
  }
  await expect(riskyDialog.getByRole('button', { name: '確認公開發佈' })).toBeDisabled();
  await riskyDialog.getByRole('button', { name: '先不公開' }).click();

  const publicTitle = `牛頓慣性互動課 ${stamp}`;
  await page.getByLabel('資源標題').fill(publicTitle);
  await page.getByLabel('一句話摘要').fill('用影片與檢核題帶學生理解慣性');
  await page.getByLabel('學段').selectOption('國中');
  await page.getByLabel('學科').selectOption('自然科學');
  await page.getByLabel('外部影片或簡報網址').fill('https://www.youtube.com/watch?v=aircAruvnKk');
  await page.getByLabel('題目').fill('煞車時乘客往哪傾？');
  await page.getByLabel('選項（選填，以逗號分隔；兩個以上會變成選擇題）').fill('往前, 往後');
  await page.getByRole('button', { name: '同時分享給全台老師（獲贈 +10 AI 備課額度）' }).click();
  const confirmDialog = page.getByRole('dialog', { name: '公開分享前快速確認' });
  await expect(confirmDialog).toBeVisible();
  const confirmButton = confirmDialog.getByRole('button', { name: '確認公開發佈' });
  await expect(confirmButton).toBeDisabled();
  for (const label of declarationLabels.slice(0, 3)) {
    await confirmDialog.getByLabel(label).check();
  }
  await expect(confirmButton).toBeDisabled();
  await confirmDialog.getByLabel(declarationLabels[3]!).check();
  await expect(confirmButton).toBeEnabled();
  await confirmDialog.getByRole('button', { name: '為什麼需要確認？' }).click();
  await expect(confirmDialog.getByText(/先確認沒有未授權素材或學生個資/)).toBeVisible();
  const publicNav = page.waitForURL(/\/hub\/resources\/[0-9a-f-]+$/);
  await confirmButton.click();
  await publicNav;
  const publicId = page.url().split('/').pop()!;
  await expect(page.getByRole('heading', { name: publicTitle })).toBeVisible();
  const creditsResponse = await request.get(`${HUB_API_BASE}/hub-api/v1/creators/me/credits`, {
    headers: { authorization: `Bearer ${teacher.token}` },
  });
  expect(creditsResponse.ok()).toBeTruthy();
  const credits = (await creditsResponse.json()) as { total: number };
  expect(credits.total).toBeGreaterThanOrEqual(12);

  // 4) 校內教師在詳情頁一鍵複製到班級（Fork 寫回校內教案）
  const schoolReg = await request.post(`${SCHOOL_API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `Hub 測試學校 ${stamp}`,
      orgSlug: `hub-school-${stamp}`.slice(0, 40),
      email: `hub-school-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '校內測試教師',
    },
  });
  expect(schoolReg.ok()).toBeTruthy();
  const school = (await schoolReg.json()) as { token: string };
  await setSessionTokens(page, teacher.token, school.token);
  await page.goto(`/hub/resources/${publicId}`);
  await expect(page.getByRole('heading', { name: publicTitle })).toBeVisible();
  const forkResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/hub-bridge/fork') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: '複製到我的班級使用' }).click();
  const forkResponse = await forkResponsePromise;
  expect(forkResponse.status()).toBe(201);
  const forked = (await forkResponse.json()) as { lessonId: string; title: string; forkedFromHubVersionId: string };
  expect(forked.title).toBe(publicTitle);
  expect(forked.forkedFromHubVersionId).toBeTruthy();
  await expect(page.getByText('可到教師工作台的教案草稿繼續編輯。', { exact: true })).toBeVisible();
  const forkedLessonResponse = await request.get(`${SCHOOL_API_BASE}/api/v1/lessons/${forked.lessonId}`, {
    headers: { authorization: `Bearer ${school.token}` },
  });
  expect(forkedLessonResponse.ok()).toBeTruthy();
  const forkedLesson = (await forkedLessonResponse.json()) as { id: string; title: string };
  expect(forkedLesson.id).toBe(forked.lessonId);
  expect(forkedLesson.title).toBe(publicTitle);

  // 5) 共創聯盟申請
  await page.goto('/hub/alliance');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('共創聯盟');
  await page.getByRole('button', { name: '填寫共創聯盟申請' }).click();
  const allianceDialog = page.getByRole('dialog', { name: '共創聯盟申請' });
  await allianceDialog.getByLabel('學校／單位／社群名稱').fill(`臺北市教網中心 ${stamp}`);
  await allianceDialog.getByLabel('聯絡人姓名').fill('林主任');
  await allianceDialog.getByLabel('聯絡電子郵件').fill(`alliance-${stamp}@edu.tw`);
  await allianceDialog.getByLabel('主要關注科目').fill('自然科學與探究實作');
  const alliancePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/hub-api/v1/partner-applications') &&
      response.request().method() === 'POST',
  );
  await allianceDialog.getByRole('button', { name: '送出申請' }).click();
  expect((await alliancePromise).status()).toBe(201);
  await expect(page.getByText(/申請已送出/)).toBeVisible();

  // 6) 回報內容問題 → 管理員後台立即取下 → 詳情 410 友善下架 → 搜尋消失
  await setSessionTokens(page, teacher.token, school.token);
  await page.goto(`/hub/resources/${publicId}`);
  await expect(page.getByRole('heading', { name: publicTitle })).toBeVisible();
  const reportButton = page.getByRole('button', { name: '回報內容問題' });
  await reportButton.focus();
  await page.keyboard.press('Enter');
  const reportDialog = page.getByRole('dialog', { name: '回報內容問題' });
  await reportDialog.getByLabel('你的姓名').fill('測試檢舉人');
  await reportDialog.getByLabel('聯絡電子郵件').fill(`reporter-${stamp}@edu.tw`);
  await reportDialog.getByLabel('問題說明').fill('測試內容授權疑慮');
  const reportPromise = page.waitForResponse(
    (response) =>
      response.url().includes('/hub-api/v1/takedown-notices') &&
      response.request().method() === 'POST',
  );
  await reportDialog.getByRole('button', { name: '送出回報' }).click();
  expect((await reportPromise).status()).toBe(201);

  const adminEmail = `hub-admin-${stamp}@edu.tw`;
  await registerHub(request, adminEmail, 'Hub 測試管理員');
  const hubDb = new Client({ connectionString: HUB_DATABASE_URL });
  await hubDb.connect();
  try {
    await hubDb.query("UPDATE hub_users SET role = 'admin' WHERE email = $1", [adminEmail]);
  } finally {
    await hubDb.end();
  }
  const admin = await loginHub(request, adminEmail);
  expect(admin.user.role).toBe('admin');
  await setSessionTokens(page, admin.token);
  await page.goto('/hub/admin');
  await expect(page.getByRole('heading', { name: '平台內容把關後台' })).toBeVisible();
  const caseRow = page.locator('div.rounded-xl').filter({ hasText: publicId.slice(0, 8) }).first();
  await expect(caseRow).toBeVisible();
  const takedownPromise = page.waitForResponse(
    (response) =>
      response.url().includes('/hub-api/v1/admin/takedown-cases/') &&
      response.url().endsWith('/take-down') &&
      response.request().method() === 'POST',
  );
  await caseRow.getByRole('button', { name: '立即取下' }).click();
  expect((await takedownPromise).status()).toBe(200);
  await expect(page.getByRole('status')).toContainText('已取下');

  await setSessionTokens(page);
  await page.goto(`/hub/resources/${publicId}`);
  await expect(page.getByRole('heading', { name: '這份資源已下架' })).toBeVisible();
  await expect(page.getByText(/目前無法查看/)).toBeVisible();
  await page.goto('/hub');
  await page.getByLabel('關鍵字搜尋').fill(publicTitle);
  await expect(page.getByText(publicTitle)).toHaveCount(0);
  await expect(page.getByText('目前沒有符合條件的資源')).toBeVisible();
});
