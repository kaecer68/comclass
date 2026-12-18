import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * M7.8-A（R1）資訊架構驗收：五載具零水平溢位（視覺規格 §2.6、§7.1）。
 *
 * 驗收用 document.documentElement.scrollWidth <= clientWidth，
 * 不得靠 overflow-x: hidden 掩蓋溢位。
 */
const VIEWPORTS = [
  { name: '手機 390', width: 390, height: 844 },
  { name: '摺疊機 680', width: 680, height: 900 },
  { name: '平板直向 820', width: 820, height: 1000 },
  { name: '平板橫向 1180', width: 1180, height: 900 },
  { name: '桌機 1440', width: 1440, height: 900 },
];

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label} 的 scrollWidth(${metrics.scrollWidth}) 不得大於 clientWidth(${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(
    metrics.bodyScrollWidth,
    `${label} 的 body.scrollWidth(${metrics.bodyScrollWidth}) 不得大於 clientWidth(${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

test.describe('M7.8-A R1 資訊架構與零溢位', () => {
  test('公開首頁在五個載具寬度都沒有水平溢位', async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: 'One World, One Classroom' }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: '免登入進班（課堂代碼）' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `公開首頁 ${viewport.name}`);
    }
  });

  test('登入頁在五個載具寬度都沒有水平溢位', async ({ page }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/login');
      await expect(page.getByRole('button', { name: '註冊並開始備課' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `登入頁 ${viewport.name}`);
    }
  });

  test('教師工作台在五個載具寬度都沒有水平溢位', async ({ page }) => {
    const stamp = Date.now();
    await page.goto('/login');
    await page.getByLabel('學校名稱').fill('E2E R1 學校');
    await page.getByLabel('學校代號').fill(`e2e-r1-${stamp}`);
    await page.getByLabel('教師姓名').fill('R1 老師');
    await page.getByLabel('電子郵件').fill(`e2e-r1-${stamp}@edu.tw`);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '註冊並開始備課' }).click();
    await expect(page).toHaveURL(/\/school$/);

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/teacher');
      await expect(page.getByText('教師工作台', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '立即開課（教師主要入口）' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `教師工作台 ${viewport.name}`);
    }
  });

  test('教師的新增頁面與既有頁面在五個載具寬度都沒有水平溢位', async ({ page }) => {
    const stamp = Date.now();
    await page.goto('/login');
    await page.getByLabel('學校名稱').fill('E2E R1 教師頁');
    await page.getByLabel('學校代號').fill(`e2e-r1-t-${stamp}`);
    await page.getByLabel('教師姓名').fill('R1 教師');
    await page.getByLabel('電子郵件').fill(`e2e-r1-t-${stamp}@edu.tw`);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '註冊並開始備課' }).click();
    await expect(page).toHaveURL(/\/school$/);

    const paths = [
      '/teacher/community',
      '/teacher/lessons',
      '/teacher/lessons?tab=share',
      '/teacher/lessons?tab=market',
      '/teacher/courses',
      '/teacher/sessions',
      '/teacher/students',
      '/teacher/impact',
    ];
    for (const path of paths) {
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(path);
        await expectNoHorizontalOverflow(page, `${path} ${viewport.name}`);
      }
    }
  });

  test('學生的新增頁面與既有頁面在五個載具寬度都沒有水平溢位', async ({ page }) => {
    const stamp = Date.now();
    await page.goto('/login');
    await page.getByLabel('學校名稱').fill('E2E R1 學生頁');
    await page.getByLabel('學校代號').fill(`e2e-r1-sp-${stamp}`);
    await page.getByLabel('教師姓名').fill('R1 教師');
    await page.getByLabel('電子郵件').fill(`e2e-r1-sp-${stamp}@edu.tw`);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '註冊並開始備課' }).click();
    await expect(page).toHaveURL(/\/school$/);

    const token = await page.evaluate(() => sessionStorage.getItem('comclass.token'));
    const studentEmail = `e2e-r1-sp-student-${stamp}@edu.tw`;
    const created = await page.request.post('/api/v1/admin/users', {
      headers: { authorization: `Bearer ${token}` },
      data: {
        email: studentEmail,
        displayName: 'R1 學生',
        role: 'student',
        password: 'Password123!',
      },
    });
    expect(created.ok()).toBeTruthy();

    await page.goto('/login?role=student');
    await page.getByLabel('電子郵件').fill(studentEmail);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '登入' }).click();
    await expect(page).toHaveURL(/\/student$/);

    const paths = [
      '/student/community',
      '/student/content',
      '/student/history',
      '/student/calendar',
      '/student/review',
      '/student/pre-class',
      '/student/courses',
      '/student/portfolio',
    ];
    for (const path of paths) {
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto(path);
        await expectNoHorizontalOverflow(page, `${path} ${viewport.name}`);
      }
    }
  });

  test('學生工作台在五個載具寬度都沒有水平溢位', async ({ page }) => {
    const stamp = Date.now();
    await page.goto('/login');
    await page.getByLabel('學校名稱').fill('E2E R1 學生學校');
    await page.getByLabel('學校代號').fill(`e2e-r1-s-${stamp}`);
    await page.getByLabel('教師姓名').fill('R1 教師');
    await page.getByLabel('電子郵件').fill(`e2e-r1-s-${stamp}@edu.tw`);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '註冊並開始備課' }).click();
    await expect(page).toHaveURL(/\/school$/);

    const token = await page.evaluate(() => sessionStorage.getItem('comclass.token'));
    expect(token).toBeTruthy();
    const studentEmail = `e2e-r1-student-${stamp}@edu.tw`;
    const created = await page.request.post('/api/v1/admin/users', {
      headers: { authorization: `Bearer ${token}` },
      data: {
        email: studentEmail,
        displayName: 'R1 學生',
        role: 'student',
        password: 'Password123!',
      },
    });
    expect(created.ok()).toBeTruthy();

    await page.goto('/login?role=student');
    await page.getByLabel('電子郵件').fill(studentEmail);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '登入' }).click();
    await expect(page).toHaveURL(/\/student$/);

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/student');
      await expect(page.getByText('學生工作台', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '進入課堂（已修課直接進班）' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `學生工作台 ${viewport.name}`);
    }
  });
});
