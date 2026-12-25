import { expect, test } from '@playwright/test';

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

test('M9A-1 學校外部系統整合：OIDC 狀態、名冊預覽套用、xAPI 與 BYOS 端點建立', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}`;
  const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `M9A1 E2E 學校 ${stamp}`,
      orgSlug: `m9a1-e2e-${stamp}`.slice(0, 40),
      email: `m9a1-e2e-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: 'M9A1 管理員',
    },
  });
  expect(register.ok()).toBeTruthy();
  const admin = (await register.json()) as { token: string };

  const teacherEmail = `m9a1-e2e-teacher-${stamp}@edu.tw`;
  const createdTeacher = await request.post(`${API_BASE}/api/v1/admin/users`, {
    headers: auth(admin.token),
    data: { email: teacherEmail, displayName: 'M9A1 教師', role: 'teacher', password: 'Teacher123!' },
  });
  expect(createdTeacher.ok()).toBeTruthy();
  const teacherLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
    data: { email: teacherEmail, password: 'Teacher123!' },
  });
  const teacher = (await teacherLogin.json()) as { token: string };
  const forbidden = await request.get(`${API_BASE}/api/v1/integrations/endpoints`, {
    headers: auth(teacher.token),
  });
  expect(forbidden.status()).toBe(403);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript((token) => {
    sessionStorage.setItem('comclass.token', token);
  }, admin.token);
  await page.goto('/school/integrations');
  await expect(page.getByRole('heading', { name: '外部系統整合' })).toBeVisible();
  await expect(page.getByRole('link', { name: '外部系統整合' })).toBeVisible();
  await expect(page.getByText('教育部教育雲').first()).toBeVisible();
  await expect(page.getByText(/目前未設定教育雲 Client ID／Secret/)).toBeVisible();

  await page.getByRole('tab', { name: '校務名冊與成績' }).click();
  await page
    .getByLabel(/或貼上名冊/)
    .fill(
      [
        '班級\t座號\t學號\t姓名\t帳號/Email\t角色',
        `E2E 班\t1\tS${stamp}\tE2E 學生\tm9a1-e2e-student-${stamp}@edu.tw\t學生`,
      ].join('\n'),
    );
  const previewResponsePromise = page.waitForResponse(
    (response) => response.url().includes('/api/v1/integrations/roster/preview') && response.status() === 200,
  );
  await page.getByRole('button', { name: '預覽名冊' }).click();
  await previewResponsePromise;
  await expect(page.getByText('預覽結果')).toBeVisible();
  await expect(page.getByText(/有效 1／1 筆/)).toBeVisible();
  const applyResponsePromise = page.waitForResponse(
    (response) => response.url().includes('/api/v1/integrations/roster/apply') && response.status() === 200,
  );
  await page.getByRole('button', { name: '確認套用' }).click();
  await applyResponsePromise;
  const coursesResponse = await request.get(`${API_BASE}/api/v1/courses`, {
    headers: auth(admin.token),
  });
  const courses = (await coursesResponse.json()) as Array<{ id: string; name: string }>;
  expect(courses.some((course) => course.name === 'E2E 班')).toBe(true);

  await page.getByRole('tab', { name: '學習紀錄（xAPI／PADS）' }).click();
  await page.getByLabel('端點名稱').fill('E2E LRS');
  await page.getByLabel('LRS URL').fill('https://lrs.example.edu/xapi');
  await page.getByLabel(/Bearer Token/).fill('e2e-lrs-token');
  const xapiCreatePromise = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/integrations/endpoints') && response.status() === 201,
  );
  await page.getByRole('button', { name: '建立 LRS 端點' }).click();
  await xapiCreatePromise;
  await expect(page.getByText('E2E LRS').first()).toBeVisible();

  await page.getByRole('tab', { name: '校本儲存歸檔（BYOS）' }).click();
  await expect(page.getByText(/Google Drive（限 drive.file/)).toBeVisible();
  await page.getByLabel('端點名稱').fill('E2E NAS');
  await page.getByLabel('S3 Endpoint URL').fill('http://nas.local:9000');
  await page.getByLabel('Bucket').fill('archive');
  await page.getByLabel(/Access Key ID/).fill('AKIA-E2E');
  await page.getByLabel(/Secret Access Key/).fill('E2E-SECRET');
  const byosCreatePromise = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/integrations/endpoints') && response.status() === 201,
  );
  await page.getByRole('button', { name: '建立 BYOS 端點' }).click();
  await byosCreatePromise;
  await expect(page.getByText('E2E NAS').first()).toBeVisible();
  await expect(page.getByText(/S3 相容/).first()).toBeVisible();
  await context.close();
});
