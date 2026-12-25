import { expect, test } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

test.use({
  viewport: { width: 1440, height: 900 },
  video: { mode: 'on', size: { width: 1440, height: 900 } },
});

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const WEB_BASE = process.env.E2E_WEB_BASE ?? 'http://127.0.0.1:5173';
const desktopVideo = { mode: 'on' as const, size: { width: 1440, height: 900 } };
const artifactDir = path.resolve('test-results/p0-p1-walkthrough');
const rawVideoDir = path.resolve('test-results/p0-p1-raw-videos');

const createdSessionIds: string[] = [];
const createdSessionTitles: string[] = [];
let cleanupTeacherToken: string | null = null;
const timingSteps: Array<{ name: string; durationMs: number }> = [];

interface ManagedPage {
  label: string;
  context: BrowserContext;
  page: Page;
  videoName: string;
  closed: boolean;
}

async function monitorPage(
  context: BrowserContext,
  label: string,
  pageErrors: string[],
): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    pageErrors.push(`${label}: ${error.message}`);
  });
  return page;
}

async function closeAndSaveVideo(entry: ManagedPage): Promise<void> {
  if (entry.closed) return;
  entry.closed = true;
  const video = entry.page.video();
  await entry.context.close();
  if (video) {
    const target = path.join(artifactDir, entry.videoName);
    await video.saveAs(target);
    const stat = await fs.stat(target);
    expect(stat.size, `${entry.videoName} should not be empty`).toBeGreaterThan(0);
  }
}

async function screenshot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(artifactDir, name) });
  const stat = await fs.stat(path.join(artifactDir, name));
  expect(stat.size, `${name} should not be empty`).toBeGreaterThan(0);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    documentScrollWidth: document.documentElement.scrollWidth,
    documentClientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    bodyClientWidth: document.body.clientWidth,
  }));
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.documentClientWidth);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.bodyClientWidth);
}

async function measureStep<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    return await fn();
  } finally {
    timingSteps.push({ name, durationMs: Date.now() - started });
  }
}

test.afterAll(async () => {
  if (cleanupTeacherToken) {
    for (const sessionId of createdSessionIds) {
      await fetch(`${API_BASE}/api/v1/sessions/${sessionId}/end`, {
        method: 'POST',
        headers: { authorization: `Bearer ${cleanupTeacherToken}` },
      }).catch(() => undefined);
    }
  }
  let offending = false;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const response = await fetch(`${API_BASE}/api/v1/public/live-sessions`).catch(
      () => null,
    );
    if (response?.ok) {
      const live = (await response.json()) as Array<{ sessionId: string; lessonTitle?: string }>;
      offending = live.some(
        (item) =>
          createdSessionIds.includes(item.sessionId) ||
          (item.lessonTitle ? createdSessionTitles.includes(item.lessonTitle) : false),
      );
      if (!offending) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  expect(offending).toBe(false);
});

test('P0/P1 真實帳號錄製走查：教師／學生／大屏／行動外景訪客', async ({ browser }) => {
  await fs.mkdir(artifactDir, { recursive: true });
  await fs.mkdir(rawVideoDir, { recursive: true });
  const pageErrors: string[] = [];
  const managed: ManagedPage[] = [];
  const stamp = Date.now();
  const teacherEmail = `e2e-walkthrough-teacher-${stamp}@edu.tw`;
  const lessonTitle = `E2E 夜間共備教案 ${stamp}`;
  const studentDisplayName = '林小明';
  const fieldGuestLabel = '科博館解說員';

  async function createManagedPage(
    label: string,
    videoName: string,
    options: {
      viewport: { width: number; height: number };
      video: { mode: 'on'; size: { width: number; height: number } };
    } = { viewport: { width: 1440, height: 900 }, video: desktopVideo },
  ): Promise<ManagedPage> {
    const context = await browser.newContext({
      viewport: options.viewport,
      recordVideo: { dir: rawVideoDir, size: options.video.size },
      baseURL: WEB_BASE,
    });
    const page = await monitorPage(context, label, pageErrors);
    const entry: ManagedPage = { label, context, page, videoName, closed: false };
    managed.push(entry);
    return entry;
  }

  const teacherEntry = await createManagedPage(
    'teacher',
    'walkthrough-01-04-teacher-main.webm',
  );
  const teacher = teacherEntry.page;
  let studentSessionEntry: ManagedPage | null = null;
  let projectorEntry: ManagedPage | null = null;
  let fieldEntry: ManagedPage | null = null;
  let studentDashboardEntry: ManagedPage | null = null;

  try {
    // ── 動線 1：教師工作台＋學習版 LINE＋課後居家遠距共備室 ──
    await measureStep('動線 1 教師工作台＋共備室', async () => {
      await teacher.goto('/login');
      await teacher.getByLabel('學校名稱').fill('E2E 走查學校');
      await teacher.getByLabel('學校代號').fill(`e2e-walk-${stamp}`);
      await teacher.getByLabel('教師姓名').fill('走查林老師');
      await teacher.getByLabel('電子郵件').fill(teacherEmail);
      await teacher.getByLabel('密碼').fill('Password123!');
      await teacher.getByRole('button', { name: '註冊並開始備課' }).click();
      await expect(teacher).toHaveURL(/\/school$/);
      cleanupTeacherToken = await teacher.evaluate(() => sessionStorage.getItem('comclass.token'));
      expect(cleanupTeacherToken).toBeTruthy();

      await teacher.goto('/teacher');
      await expect(teacher.getByText('教師工作台', { exact: true })).toBeVisible();
      await expect(
        teacher.getByRole('heading', { name: '學習交流社群（學習版 LINE）' }),
      ).toBeVisible();
      await expect(teacher.getByRole('link', { name: '進入課後遠距共備室' })).toBeVisible();
      await screenshot(teacher, '01-teacher-dashboard.png');

      await teacher.getByRole('button', { name: '立即開課（教師主要入口）' }).click();
      const startDialog = teacher.getByRole('dialog');
      await expect(startDialog.getByText('快速無線投影（極簡簡報）')).toBeVisible();
      await expect(startDialog.getByText('課後遠距共備室')).toBeVisible();
      await expect(startDialog.getByText('一般教室（軟體廣播＋LMS）')).toBeVisible();
      await expect(startDialog.getByText('制定教課計畫・選教案')).toBeVisible();
      await startDialog.getByRole('button', { name: '關閉' }).click();

      await teacher.goto('/teacher/co-prep');
      await expect(teacher.getByRole('heading', { name: '課後居家遠距共備室' })).toBeVisible();
      await teacher.getByRole('button', { name: '切換深色主題' }).click();
      await expect(teacher.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectNoHorizontalOverflow(teacher);

      await teacher.getByLabel('教案標題').fill(lessonTitle);
      await teacher.getByRole('button', { name: '講述投影', exact: true }).click();
      await teacher.getByRole('button', { name: '即時測驗', exact: true }).click();
      const coPrepBlocks = teacher.getByTestId('co-prep-blocks').locator('li');
      await expect(coPrepBlocks).toHaveCount(2);
      await coPrepBlocks.nth(0).getByRole('button', { name: '下移' }).click();
      await coPrepBlocks.nth(1).getByRole('button', { name: '上移' }).click();
      await coPrepBlocks.nth(0).getByLabel('投影片正文').fill('夜間共備投影片內容');
      await coPrepBlocks.nth(1).getByLabel('第一題題目').fill('夜間共備檢核題');

      const saveResponsePromise = teacher.waitForResponse(
        (response) =>
          response.url().includes('/api/v1/lessons') &&
          response.request().method() === 'POST',
      );
      await teacher.getByRole('button', { name: '儲存共備教案' }).click();
      const saveResponse = await saveResponsePromise;
      expect(saveResponse.status()).toBe(201);

      await expect(teacher.getByTestId('coprep-video-strip')).toBeVisible();
      await teacher.getByRole('button', { name: '收折視訊條' }).click();
      await expect(teacher.getByTestId('coprep-video-strip')).toHaveCount(0);
      await teacher.getByRole('button', { name: '展開共備視訊條' }).click();
      await expect(teacher.getByTestId('coprep-video-strip')).toBeVisible();
      await screenshot(teacher, '02-co-prep-dark.png');

      await teacher.getByRole('button', { name: '切換淺色主題' }).click();
      await expect(teacher.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    });

    // ── 動線 2：快速無線投影開課與雙向切換 ──
    let sessionId = '';
    let joinCode = '';
    let pairingCode = '';
    await measureStep('動線 2 快速投影與雙向切換', async () => {
      await teacher.goto('/teacher');
      await teacher.getByRole('button', { name: '立即開課（教師主要入口）' }).click();
      const dialog = teacher.getByRole('dialog');
      await dialog.getByRole('button', { name: /快速無線投影（極簡簡報）/ }).click();
      const lessonSelect = dialog.getByLabel('選擇教案');
      await expect(lessonSelect).not.toHaveValue('');
      await lessonSelect.selectOption({ label: lessonTitle });
      await dialog.getByRole('button', { name: '開始快速無線投影' }).click();
      await expect(teacher).toHaveURL(/\/sessions\/[^/]+\/lead$/);
      sessionId = teacher.url().split('/sessions/')[1]!.split('/')[0]!;
      createdSessionIds.push(sessionId);
      createdSessionTitles.push(lessonTitle);

      await expect(teacher.getByRole('button', { name: '上一單元' })).toBeVisible();
      await expect(teacher.getByRole('button', { name: '下一單元' })).toBeVisible();
      await expect(teacher.getByRole('button', { name: '開啟共用白板' })).toBeVisible();
      await expect(teacher.getByRole('button', { name: '展開完整翻轉控台' })).toBeVisible();
      await expect(teacher.getByText('本班小組九宮格')).toHaveCount(0);
      await screenshot(teacher, '03-quick-present.png');

      await teacher.getByRole('button', { name: '展開完整翻轉控台' }).click();
      await expect(teacher.getByRole('heading', { name: '授課主舞台' })).toBeVisible();
      await expect(teacher.getByText('本班小組九宮格')).toBeVisible();
      await expect(teacher.getByRole('button', { name: '翻轉交接' })).toBeVisible();
      await expect(teacher.getByRole('button', { name: '極簡投影模式' })).toBeVisible();
      const leadText = await teacher.locator('body').innerText();
      joinCode = leadText.match(/課堂代碼 ([A-Z0-9]{6})/)?.[1] ?? '';
      pairingCode = leadText.match(/投影配對碼 (\d{6})/)?.[1] ?? '';
      expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);
      expect(pairingCode).toMatch(/^\d{6}$/);
      await screenshot(teacher, '04-full-console.png');

      await teacher.getByRole('button', { name: '極簡投影模式' }).click();
      await expect(teacher.getByRole('button', { name: '展開完整翻轉控台' })).toBeVisible();
      await expect(teacher.getByText('本班小組九宮格')).toHaveCount(0);
      await teacher.getByRole('button', { name: '展開完整翻轉控台' }).click();
      await expect(teacher.getByRole('button', { name: '翻轉交接' })).toBeVisible();
    });

    // ── 動線 3：教師＋學生＋大屏三端即時互動 ──
    await measureStep('動線 3 三端翻轉雙視窗與交接', async () => {
      studentSessionEntry = await createManagedPage(
        'student-session',
        'walkthrough-03-student-session.webm',
      );
      const student = studentSessionEntry.page;
      await student.goto('/join');
      await student.getByLabel('課堂代碼').fill(joinCode);
      await student.getByLabel('姓名或暱稱').fill(studentDisplayName);
      await student.getByRole('button', { name: '進班' }).click();
      await expect(student).toHaveURL(new RegExp(`/sessions/${sessionId}/student$`));
      await expect(student.getByText('夜間共備投影片內容')).toBeVisible();

      projectorEntry = await createManagedPage(
        'projector',
        'walkthrough-03-projector.webm',
      );
      const projector = projectorEntry.page;
      await projector.goto('/projector');
      await projector.getByLabel('投影配對碼').fill(pairingCode);
      await projector.getByRole('button', { name: '連線投影畫面' }).click();
      await expect(projector).toHaveURL(new RegExp(`/sessions/${sessionId}/projector$`));
      await expect(projector.locator('[data-theme="projector"]')).toBeVisible();
      await expect(projector.getByText('夜間共備投影片內容')).toBeVisible();

      await teacher.getByRole('button', { name: '翻轉交接' }).click();
      const flipDialog = teacher.getByRole('dialog', { name: '翻轉組長與小老師展示' });
      await expect(flipDialog).toBeVisible();
      await expect(flipDialog.getByRole('button', { name: '交接投影權（雙視窗）' })).toBeVisible();
      await flipDialog.getByRole('button', { name: '交接投影權（雙視窗）' }).click();
      await flipDialog.getByRole('button', { name: '關閉' }).click();

      const mentorBanner = teacher.getByTestId('mentor-view-banner');
      await expect(mentorBanner).toBeVisible();
      await expect(mentorBanner).toContainText('巡堂導師模式');
      await expect(mentorBanner).toContainText(studentDisplayName);

      await expect(projector.getByTestId('projector-flipped-dual')).toBeVisible();
      await expect(projector.locator('[data-theme="projector"] h1').first()).toHaveClass(
        /text-\[48px\]/,
      );
      await expect(projector.getByTestId('projector-flipped-presenter')).toHaveText(
        /上台發表：S-\d+/,
      );
      await expect(projector.locator('body')).not.toContainText(studentDisplayName);
      await expect(projector.locator('button')).toHaveCount(0);

      const presenterBar = student.getByTestId('student-flipped-presenter-bar');
      await expect(presenterBar).toBeVisible();
      await expect(presenterBar).toContainText('你目前擁有上台投影主控權');
      await student.getByRole('button', { name: '下一單元' }).click();

      await expect(teacher.getByText('夜間共備檢核題').first()).toBeVisible();
      await expect(projector.getByText('夜間共備檢核題').first()).toBeVisible();
      await mentorBanner.scrollIntoViewIfNeeded();
      await screenshot(teacher, '05-mentor-view.png');
      await screenshot(projector, '06-projector-flipped-dual.png');
      await screenshot(student, '07-student-presenter.png');

      await teacher.getByRole('button', { name: '立即收回主控權' }).click();
      await expect(teacher.getByTestId('mentor-view-banner')).toHaveCount(0);
      await expect(student.getByTestId('student-flipped-presenter-bar')).toHaveCount(0);
      await expect(projector.getByTestId('projector-flipped-dual')).toHaveCount(0);
    });

    // ── 動線 4：外景訪客候診審核＋學生端權限隔離 ──
    await measureStep('動線 4 外景訪客與學生端隔離', async () => {
      const projector = projectorEntry!.page;
      await teacher.getByRole('tab', { name: /^外景/ }).click();
      await expect(teacher.getByRole('heading', { name: '外景指揮' })).toBeVisible();
      await teacher.getByRole('button', { name: '產生 6 碼邀請' }).click();
      const codeLocator = teacher.getByTestId('field-guest-code');
      await expect(codeLocator).toHaveText(/^\d{6}$/);
      const fieldCode = (await codeLocator.innerText()).trim();

      fieldEntry = await createManagedPage(
        'field-guest-mobile',
        'walkthrough-04-field-guest-mobile.webm',
        {
          viewport: { width: 390, height: 844 },
          video: { mode: 'on', size: { width: 1440, height: 900 } },
        },
      );
      const fieldPage = fieldEntry.page;
      await fieldPage.goto('/field-guest');
      await fieldPage.getByLabel('6 碼邀請碼').fill(fieldCode);
      await fieldPage.getByLabel('暱稱或單位').fill(fieldGuestLabel);
      await fieldPage.getByRole('button', { name: '加入直播' }).click();
      await expect(fieldPage.getByTestId('field-guest-status')).toHaveText('等待主講老師核准');
      await expect(fieldPage.getByTestId('field-guest-degrade')).toBeVisible();

      await expect(projector.locator('body')).not.toContainText(fieldGuestLabel);
      await expect(projector.getByTestId('projector-field-live')).toHaveCount(0);

      const approveButton = teacher.getByRole('button', { name: '核准投放大屏' });
      await expect(approveButton).toBeVisible();
      await approveButton.click();
      await expect(fieldPage.getByTestId('field-guest-status')).toHaveText('已投放大屏直播中');
      await expect(projector.getByTestId('projector-field-live')).toBeVisible();
      await screenshot(fieldPage, '08-field-guest-mobile.png');

      await teacher.getByRole('button', { name: '結束大屏投影' }).click();
      await expect(projector.getByTestId('projector-field-live')).toHaveCount(0);
      await fieldPage.waitForTimeout(400);
      await expect(fieldPage.getByTestId('field-guest-status')).toHaveText('已投放大屏直播中');
      await expect(teacher.getByRole('button', { name: '投放大屏' })).toBeVisible();

      await teacher.getByRole('button', { name: '移除此連線' }).click();
      await expect(fieldPage.getByTestId('field-guest-status')).toHaveText('連線已切斷');
      await expect(fieldPage.getByRole('alert')).toContainText('連線已切斷');
      await expect(projector.getByTestId('projector-field-live')).toHaveCount(0);

      const teacherToken = await teacher.evaluate(() => sessionStorage.getItem('comclass.token'));
      expect(teacherToken).toBeTruthy();
      const createStudentResponse = await teacher.request.post('/api/v1/admin/users', {
        headers: { authorization: `Bearer ${teacherToken}` },
        data: {
          email: `e2e-walkthrough-student-${stamp}@edu.tw`,
          displayName: '林大同',
          role: 'student',
          password: 'Password123!',
        },
      });
      expect(createStudentResponse.status()).toBe(201);

      studentDashboardEntry = await createManagedPage(
        'student-dashboard',
        'walkthrough-04-student-dashboard.webm',
      );
      const studentDash = studentDashboardEntry.page;
      await studentDash.goto('/login?role=student');
      await studentDash.getByLabel('電子郵件').fill(`e2e-walkthrough-student-${stamp}@edu.tw`);
      await studentDash.getByLabel('密碼').fill('Password123!');
      await studentDash.getByRole('button', { name: '登入' }).click();
      await expect(studentDash).toHaveURL(/\/student$/);
      await expect(studentDash.getByText('學生工作台')).toBeVisible();
      await expect(
        studentDash.getByRole('heading', { name: '學習交流社群（學習版 LINE）' }),
      ).toBeVisible();
      await screenshot(studentDash, '09-student-dashboard.png');

      await studentDash.getByRole('button', { name: '立即開課（翻轉小老師）' }).click();
      const studentDialog = studentDash.getByRole('dialog');
      await expect(studentDialog.getByText('小組教室投影展示')).toBeVisible();
      await expect(studentDialog.getByText('發起同學線上討論室')).toBeVisible();
      await expect(studentDialog.getByText('課後遠距共備室')).toHaveCount(0);
      await expect(studentDialog.getByText('制定教課計畫・選教案')).toHaveCount(0);
      await expect(studentDialog.getByText('一般教室（軟體廣播＋LMS）')).toHaveCount(0);
      await expect(studentDialog.getByText('快速無線投影（極簡簡報）')).toHaveCount(0);
    });

    for (const entry of managed) {
      await closeAndSaveVideo(entry);
    }
    expect(pageErrors).toEqual([]);
  } finally {
    for (const entry of managed) {
      await closeAndSaveVideo(entry).catch(() => undefined);
    }
    await fs
      .writeFile(
        path.join(artifactDir, 'timings.json'),
        JSON.stringify({ timingSteps, pageErrors }, null, 2),
      )
      .catch(() => undefined);
    await fs.rm(rawVideoDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
