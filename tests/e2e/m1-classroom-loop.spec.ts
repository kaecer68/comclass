import { expect, test } from '@playwright/test';

test('M1 四終端單教室閉環與隱私投影', async ({ browser }) => {
  const teacherCtx = await browser.newContext();
  const projectorCtx = await browser.newContext();
  const studentACtx = await browser.newContext();
  const studentBCtx = await browser.newContext();
  const teacher = await teacherCtx.newPage();
  const projector = await projectorCtx.newPage();
  const studentA = await studentACtx.newPage();
  const studentB = await studentBCtx.newPage();

  const stamp = Date.now();
  await teacher.goto('/login');
  await teacher.getByLabel('學校名稱').fill('E2E 測試學校');
  await teacher.getByLabel('學校代號').fill(`e2e-${stamp}`);
  await teacher.getByLabel('教師姓名').fill('林老師');
  await teacher.getByLabel('電子郵件').fill(`e2e-${stamp}@edu.tw`);
  await teacher.getByLabel('密碼').fill('Password123!');
  await teacher.getByRole('button', { name: '註冊並開始備課' }).click();
  // M3.5-fix 起新機構創始人為 org_admin，分流到學校工作台（同時可進 /teacher 備課）
  await expect(teacher).toHaveURL(/\/school$/);
  await teacher.goto('/teacher/lessons/new');

  await teacher.getByLabel('教案標題').fill('E2E 水循環');
  await teacher.getByRole('button', { name: '新增講述投影' }).click();
  await teacher.getByRole('button', { name: '新增即時測驗' }).click();
  await teacher.getByRole('textbox', { name: '題目 1', exact: true }).fill('水在常壓幾度沸騰？');
  await teacher.getByLabel('題目 1 選項 1').fill('50°C');
  await teacher.getByLabel('題目 1 選項 2').fill('100°C');
  await teacher.getByRole('button', { name: '新增簡答題' }).click();
  await teacher
    .getByRole('textbox', { name: '題目 2', exact: true })
    .fill('請寫下你觀察到的現象');
  await teacher.getByRole('button', { name: '新增共筆白板' }).click();
  await teacher.getByRole('button', { name: '新增分組白板' }).click();
  await teacher.getByLabel('教師備註（不傳送給投影畫面／學生）').first().fill('機密教師備註');
  await teacher.getByRole('button', { name: '儲存並開課' }).click();
  await expect(teacher).toHaveURL(/\/sessions\/[^/]+\/lead$/);
  await expect(teacher.getByText(/投影配對碼/)).toBeVisible();

  const leadText = await teacher.locator('body').innerText();
  const pairingCode = leadText.match(/投影配對碼 (\d{6})/)?.[1];
  const joinCode = leadText.match(/課堂代碼 ([A-Z0-9]{6})/)?.[1];
  expect(pairingCode).toBeTruthy();
  expect(joinCode).toBeTruthy();

  await projector.goto('/projector');
  await projector.getByLabel('投影配對碼').fill(pairingCode!);
  await projector.getByRole('button', { name: '連線投影畫面' }).click();
  await expect(projector).toHaveURL(/\/sessions\/[^/]+\/projector$/);
  await expect(projector.locator('[data-theme="projector"]')).toBeVisible();

  for (const [page, name] of [
    [studentA, '王小明'],
    [studentB, '李小華'],
  ] as const) {
    await page.goto('/join');
    await page.getByLabel('課堂代碼').fill(joinCode!);
    await page.getByLabel('姓名或暱稱').fill(name);
    await page.getByRole('button', { name: '進班' }).click();
    await expect(page).toHaveURL(/\/sessions\/[^/]+\/student$/);
  }

  await teacher.getByRole('tab', { name: /學生/ }).click();
  await expect(teacher.getByText('王小明').first()).toBeVisible();
  await expect(teacher.getByText('李小華').first()).toBeVisible();
  await expect(projector.locator('body')).not.toContainText('王小明');
  await expect(projector.locator('body')).not.toContainText('機密教師備註');

  await teacher.getByRole('tab', { name: /授課/ }).click();
  await teacher.getByRole('button', { name: /即時測驗/ }).click();
  await teacher.getByRole('button', { name: '鎖定學生畫面' }).click();
  await expect(studentA.getByText(/專心看投影畫面/)).toBeVisible();
  await expect(studentB.getByText(/專心看投影畫面/)).toBeVisible();
  await teacher.getByRole('button', { name: '解除鎖定' }).click();
  await expect(studentA.getByText(/專心看投影畫面/)).toBeHidden();

  await teacher.getByRole('button', { name: '3 共筆白板', exact: true }).click();
  await expect(teacher.getByTestId('whiteboard-panel')).toBeVisible();
  await expect(studentA.getByTestId('whiteboard-panel')).toBeVisible();
  await expect(projector.getByTestId('whiteboard-panel')).toBeVisible();

  await teacher.getByRole('button', { name: '4 分組共筆白板', exact: true }).click();
  await teacher.getByRole('button', { name: '建立 4 人分組' }).click();
  await expect(teacher.getByTestId('whiteboard-grid')).toBeVisible();
  await expect(studentA.getByTestId('whiteboard-panel')).toBeVisible();
  await teacher.getByRole('button', { name: /即時測驗/ }).click();

  await studentA.getByLabel('100°C').check();
  await studentA.getByRole('button', { name: '送出答案' }).click();
  await expect(teacher.getByText('王小明').first()).toBeVisible();

  await studentBCtx.setOffline(true);
  await studentB.getByLabel('50°C').check();
  await studentB.getByPlaceholder('請輸入答案').fill('水氣遇冷凝結成小水滴');
  await expect(studentB.getByPlaceholder('請輸入答案')).toHaveValue('水氣遇冷凝結成小水滴');
  await studentBCtx.setOffline(false);
  await studentB.waitForTimeout(4500);
  await studentB.reload();
  await expect(studentB.getByLabel('50°C')).toBeChecked();
  await expect(studentB.getByPlaceholder('請輸入答案')).toHaveValue('水氣遇冷凝結成小水滴');
  await studentB.getByRole('button', { name: '送出答案' }).click();
  await expect(teacher.getByText('李小華').first()).toBeVisible();

  await teacher.getByRole('button', { name: '匿名投影分享' }).first().click();
  await expect(projector.getByText('S-01')).toBeVisible();
  await expect(projector.locator('body')).not.toContainText('王小明');

  await teacherCtx.close();
  await projectorCtx.close();
  await studentACtx.close();
  await studentBCtx.close();
});
