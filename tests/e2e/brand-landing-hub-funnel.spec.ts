import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const SCHOOL_API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const FORBIDDEN = /YouTube IFrame|youtube-nocookie|台灣法遵閘門|百寶箱・輔導團・治理|OER/;

async function setToken(page: Page, token: string) {
  await page.goto('/login');
  await page.evaluate((value) => sessionStorage.setItem('comclass.token', value), token);
}

test('階段 C-1 品牌首頁雙軌 CTA、三大特色切換與 Learn Hub 精選直達', async ({ page }) => {
  test.setTimeout(120_000);
  const hubTitle = 'LIS 國中理化：牛頓第一運動定律與慣性';
  const hubId = '0194a000-0000-7000-8000-000000000101';
  execFileSync(
    process.execPath,
    [resolve(process.cwd(), 'packages/hub-db/scripts/seed-demo.mjs')],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        HUB_DATABASE_URL:
          process.env.HUB_TEST_DATABASE_URL ??
          'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test',
      },
    },
  );

  await page.goto('/');
  await expect(page.getByText('One World, One Classroom｜OMO 無界互動教學平台')).toBeVisible();
  await expect(page.getByRole('heading', { name: '打破教室圍牆，把世界搬進課堂' })).toBeVisible();
  await expect(
    page.getByText('線上線下、教室內外、教學生態三層融合，騰出精力讓老師成為教導師。'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: '免費逛活教案' })).toHaveAttribute('href', '/hub');
  await expect(page.getByRole('link', { name: '縣市自架共創' })).toHaveAttribute('href', '/hub/alliance');
  await expect(page.getByRole('link', { name: '探索教案' })).toHaveAttribute('href', '/hub');
  await expect(page.getByRole('link', { name: '共創聯盟', exact: true })).toHaveAttribute('href', '/hub/alliance');
  await expect(
    page.getByRole('heading', { name: 'ComClass 三大核心特色：開放・協同・AI 智學' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: '一台筆電，輕鬆串聯全世界教室' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '為 108 課綱與 AI 時代重塑教與學' })).toBeVisible();
  await expect(page.getByRole('img', { name: /暴龍化石破屏而出/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /班班相聯全景示意/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /學生手持平板站上教室講台/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /老師彎身在課桌旁引導兩位學生/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /教師夜晚在溫暖書房操作筆電/ })).toBeVisible();

  const hubCardLink = page.locator(`a[href="/hub/resources/${hubId}"]`);
  await expect(hubCardLink).toBeVisible();
  await expect(page.getByRole('link', { name: '查看全部教案' })).toHaveAttribute('href', '/hub');
  await expect(page.getByText('精選內容即將推出')).toHaveCount(0);
  await hubCardLink.click();
  await expect(page).toHaveURL(new RegExp(`/hub/resources/${hubId}$`));
  await expect(page.getByRole('heading', { name: hubTitle })).toBeVisible();
});

test('階段 C-1 TopBar、教師、學生與 HubShell 雙向導流', async ({ page, request }) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}`;
  const orgReg = await request.post(`${SCHOOL_API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `品牌導流學校 ${stamp}`,
      orgSlug: `brand-funnel-${stamp}`.slice(0, 40),
      email: `brand-org-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '品牌導流老師',
    },
  });
  expect(orgReg.ok()).toBeTruthy();
  const org = (await orgReg.json()) as { token: string; user: { orgId: string } };

  await setToken(page, org.token);
  await page.goto('/teacher');
  await expect(
    page.getByRole('link', { name: '前往班聯網 Learn Hub 探索或分享教案' }),
  ).toHaveAttribute('href', '/hub');
  await page.goto('/teacher/lessons');
  await expect(
    page.getByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' }),
  ).toHaveAttribute('href', '/hub');
  await expect(page.getByRole('link', { name: '15 秒把影片／簡報變互動課' })).toHaveAttribute('href', '/hub/create');
  await page.goto('/teacher/lessons?tab=market');
  await expect(
    page.getByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' }),
  ).toHaveAttribute('href', '/hub');
  await expect(page.getByRole('link', { name: '15 秒把影片／簡報變互動課' })).toHaveAttribute('href', '/hub/create');

  const studentEmail = `brand-student-${stamp}@edu.tw`;
  const createStudent = await request.post(`${SCHOOL_API_BASE}/api/v1/admin/users`, {
    headers: { authorization: `Bearer ${org.token}` },
    data: {
      email: studentEmail,
      displayName: '品牌導流學生',
      role: 'student',
      password: 'Student123!',
    },
  });
  expect(createStudent.ok()).toBeTruthy();
  const studentLogin = await request.post(`${SCHOOL_API_BASE}/api/v1/auth/login`, {
    data: { email: studentEmail, password: 'Student123!' },
  });
  expect(studentLogin.ok()).toBeTruthy();
  const studentToken = ((await studentLogin.json()) as { token: string }).token;
  await setToken(page, studentToken);
  await page.goto('/student/content');
  await expect(
    page.getByRole('link', { name: '前往班聯網 Learn Hub 探索公開互動課程' }),
  ).toHaveAttribute('href', '/hub');
  await expect(page.getByRole('button', { name: '建立教案' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '複製並改編教案' })).toHaveCount(0);

  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/hub');
  await expect(page.getByRole('link', { name: '進入校內教室' })).toHaveAttribute('href', '/');
  expect(await page.locator('body').innerText()).not.toMatch(FORBIDDEN);
  await page.getByRole('link', { name: '進入校內教室' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '打破教室圍牆，把世界搬進課堂' })).toBeVisible();
});
