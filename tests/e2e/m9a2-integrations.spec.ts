import { expect, test } from '@playwright/test';

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

test('M9A-2 外部系統整合：LTI 1.3 平台與金鑰、OneRoster 預覽匯入、Google Drive／OneDrive 選配端點', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}`;
  const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `M9A2 E2E 學校 ${stamp}`,
      orgSlug: `m9a2-e2e-${stamp}`.slice(0, 40),
      email: `m9a2-e2e-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: 'M9A2 管理員',
    },
  });
  expect(register.ok()).toBeTruthy();
  const admin = (await register.json()) as { token: string };

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript((token) => {
    sessionStorage.setItem('comclass.token', token);
  }, admin.token);
  await page.goto('/school/integrations');
  await expect(page.getByRole('heading', { name: '外部系統整合' })).toBeVisible();

  // LTI 1.3：建立平台與輪替金鑰
  await page.getByRole('tab', { name: 'LTI 1.3（Moodle／Canvas）' }).click();
  await expect(page.getByText('LTI 1.3 工具設定與金鑰輪替')).toBeVisible();
  const platformCreate = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/lti/platforms') && response.status() === 201,
  );
  await page.getByLabel('平台名稱').fill('E2E Moodle');
  await page.getByLabel('Issuer').fill(`https://moodle-${stamp}.example.edu`);
  await page.getByLabel('Client ID').fill(`client-${stamp}`);
  await page.getByLabel('Deployment ID').fill(`deployment-${stamp}`);
  await page.getByLabel('Auth Login URL').fill(`https://moodle-${stamp}.example.edu/mod/lti/auth.php`);
  await page.getByLabel('Auth Token URL').fill(`https://moodle-${stamp}.example.edu/mod/lti/token.php`);
  await page.getByLabel('Keyset URL').fill(`https://moodle-${stamp}.example.edu/jwks`);
  await page.getByRole('button', { name: '建立 LTI 平台' }).click();
  await platformCreate;
  await expect(page.getByText('E2E Moodle').first()).toBeVisible();
  const rotateResponse = page.waitForResponse(
    (response) => response.url().includes('/api/v1/lti/keys/rotate') && response.ok(),
  );
  await page.getByRole('button', { name: '新增 next 金鑰' }).click();
  await rotateResponse;
  await expect(page.getByText(/狀態：使用中（active）/).first()).toBeVisible();

  // OneRoster 1.1：預覽與冪等匯入
  await page.getByRole('tab', { name: 'OneRoster 1.1 標準' }).click();
  await expect(page.getByText('OneRoster 1.1 CSV 匯入')).toBeVisible();
  await page
    .getByLabel('users.csv')
    .fill(
      [
        'sourcedId,status,dateLastModified,enabledUser,orgSourcedIds,role,username,givenName,familyName,email',
        `s-${stamp},active,2026-01-01,true,school-1,student,stu${stamp},E2E,學生,m9a2-e2e-student-${stamp}@edu.tw`,
      ].join('\n'),
    );
  await page
    .getByLabel('classes.csv')
    .fill(
      [
        'sourcedId,status,dateLastModified,title,courseSourcedId,orgSourcedId,termSourcedIds,classCode',
        `c-${stamp},active,2026-01-01,E2E OneRoster 班,crs-1,school-1,2026-1,E2E`,
      ].join('\n'),
    );
  await page
    .getByLabel('enrollments.csv')
    .fill(
      [
        'sourcedId,status,dateLastModified,classSourcedId,schoolSourcedId,userSourcedId,role',
        `e-${stamp},active,2026-01-01,c-${stamp},school-1,s-${stamp},student`,
      ].join('\n'),
    );
  const previewResponse = page.waitForResponse(
    (response) => response.url().includes('/api/v1/integrations/oneroster/preview') && response.ok(),
  );
  await page.getByRole('button', { name: '預覽 OneRoster' }).click();
  await previewResponse;
  await expect(page.getByText('OneRoster 預覽結果')).toBeVisible();
  await expect(page.getByText(/使用者 1、班級 1、修課 1/)).toBeVisible();
  const applyResponse = page.waitForResponse(
    (response) => response.url().includes('/api/v1/integrations/oneroster/apply') && response.ok(),
  );
  await page.getByRole('button', { name: '確認套用 OneRoster' }).click();
  await applyResponse;
  const coursesResponse = await request.get(`${API_BASE}/api/v1/courses`, {
    headers: auth(admin.token),
  });
  const courses = (await coursesResponse.json()) as Array<{ name: string }>;
  expect(courses.some((course) => course.name === 'E2E OneRoster 班')).toBe(true);

  // 雲端硬碟 BYOS：Google Drive（drive.file）與 OneDrive 選配端點
  await page.getByRole('tab', { name: '校本儲存歸檔（BYOS）' }).click();
  await expect(page.getByText(/Google Drive（限 drive.file/)).toBeVisible();
  await page.getByLabel('類型').selectOption('byos_google_drive');
  await page.getByLabel('端點名稱').fill('E2E Google Drive');
  await page.getByLabel('Folder ID').fill('folder-e2e');
  await page.getByLabel('Access Token（加密儲存）').fill('e2e-google-drive-secret');
  const googleCreate = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/integrations/endpoints') && response.status() === 201,
  );
  await page.getByRole('button', { name: '建立 BYOS 端點' }).click();
  await googleCreate;
  await expect(page.getByText('E2E Google Drive').first()).toBeVisible();
  await expect(page.getByText(/Google Drive（限 drive.file/)).toBeVisible();
  await expect(page.getByText('e2e-google-drive-secret')).toHaveCount(0);
  await page.getByLabel('類型').selectOption('byos_onedrive');
  await page.getByLabel('端點名稱').fill('E2E OneDrive');
  await page.getByLabel('Drive ID（選填，預設 /me/drive）').fill('drive-e2e');
  await page.getByLabel('Access Token（加密儲存）').fill('e2e-onedrive-secret');
  const oneDriveCreate = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/integrations/endpoints') && response.status() === 201,
  );
  await page.getByRole('button', { name: '建立 BYOS 端點' }).click();
  await oneDriveCreate;
  await expect(page.getByText('E2E OneDrive').first()).toBeVisible();
  await expect(page.getByText('e2e-onedrive-secret')).toHaveCount(0);
  await context.close();
});
