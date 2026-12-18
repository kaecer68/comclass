import { expect, test } from '@playwright/test';

// M3.5 Task 9：跨角色入口、路由守衛與登入分流
test.describe('M3.5 role portals', () => {
  test('landing page renders role entries and a prominent anonymous join CTA', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'One World, One Classroom' })).toBeVisible();
    await expect(page.getByRole('link', { name: '教師登入' })).toBeVisible();
    await expect(page.getByRole('link', { name: '學生登入' })).toBeVisible();
    await expect(page.getByRole('link', { name: '家長登入' })).toBeVisible();
    await expect(page.getByRole('link', { name: '學校行政' })).toBeVisible();
    await expect(page.getByRole('link', { name: '免登入進班（課堂代碼）' })).toBeVisible();
  });

  test('unauthenticated visitors are redirected to login from role portals', async ({ page }) => {
    await page.goto('/teacher');
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/school');
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/student');
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/parent');
    await expect(page).toHaveURL(/\/login/);
  });

  test('teacher registration routes to teacher workspace; student entry promotes anonymous join', async ({
    page,
  }) => {
    const stamp = Date.now();
    await page.goto('/login');
    await page.getByLabel('學校名稱').fill('E2E 分流學校');
    await page.getByLabel('學校代號').fill(`e2e-ia-${stamp}`);
    await page.getByLabel('教師姓名').fill('分流老師');
    await page.getByLabel('電子郵件').fill(`e2e-teacher-${stamp}@edu.tw`);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '註冊並開始備課' }).click();
    // M3.5-fix 起新機構創始人為 org_admin，分流到學校工作台
    await expect(page).toHaveURL(/\/school$/);
    await expect(page.getByText('學校工作台')).toBeVisible();
    // org_admin 同時具備教師身分，可進入教師工作台
    await page.goto('/teacher');
    await expect(page.getByText('教師工作台', { exact: true })).toBeVisible();

    // 學生入口引導使用 6 碼課堂代碼免登入
    await page.goto('/login?role=student');
    await expect(page.getByRole('link', { name: '使用 6 碼課堂代碼免登入' })).toBeVisible();
  });

  test('legacy lesson route no longer exists and falls back to landing', async ({ page }) => {
    await page.goto('/lessons/new');
    // 相容轉導已移除：未知路由回到首頁（首頁未登入時顯示角色入口）
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'One World, One Classroom' })).toBeVisible();
  });
});
