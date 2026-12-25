import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '680', width: 680, height: 900 },
  { name: '820', width: 820, height: 1000 },
  { name: '1180', width: 1180, height: 900 },
  { name: '1440', width: 1440, height: 900 },
];

const S3_ENDPOINT = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:3900';
const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/r2-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function registerTeacher(page: Page, prefix: string) {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  await page.goto('/login');
  await page.getByLabel('學校名稱').fill(`E2E R2 ${prefix}`);
  await page.getByLabel('學校代號').fill(`e2e-r2-${prefix}-${stamp}`.slice(0, 40));
  await page.getByLabel('教師姓名').fill('R2 教師');
  await page.getByLabel('電子郵件').fill(`e2e-r2-${prefix}-${stamp}@edu.tw`);
  await page.getByLabel('密碼').fill('Password123!');
  await page.getByRole('button', { name: '註冊並開始備課' }).click();
  await expect(page).toHaveURL(/\/school$/);
  const token = await page.evaluate(() => sessionStorage.getItem('comclass.token'));
  expect(token).toBeTruthy();
  return token!;
}

async function createLesson(page: Page, token: string, title: string, visibility: 'private' | 'public' = 'private') {
  const response = await page.request.post('/api/v1/lessons', {
    headers: { authorization: `Bearer ${token}` },
    data: {
      title,
      subject: '自然科學',
      gradeBand: '高一',
      visibility,
      contentLicense: 'cc_by',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: 'b1',
            type: 'presentation',
            phase: 'in_class',
            order: 0,
            title: '板書導入',
            curriculumCodes: [],
            payload: {
              slides: [{ id: 'sl1', title: '觀察與提問', markdown: '今天我們一起把想法寫上共用白板。' }],
            },
          },
          {
            id: 'b2',
            type: 'quiz',
            phase: 'in_class',
            order: 1,
            title: '隨堂檢核',
            curriculumCodes: [],
            payload: {
              showResultAfterSubmit: true,
              questions: [
                {
                  id: 'q1',
                  kind: 'single_choice',
                  prompt: '水在標準大氣壓下幾度沸騰？',
                  options: ['50°C', '100°C'],
                  correctIndex: 1,
                },
              ],
            },
          },
        ],
      },
    },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as { id: string };
}

const createdSessions: Array<{ sessionId: string; token: string }> = [];

async function startClassViaDialog(
  page: Page,
  lessonTitle: string,
  mode: 'general' | 'online',
  auditLabel?: '僅已修課學生' | '公開旁聽' | '需旁聽碼',
) {
  await page.goto('/teacher');
  await page.getByRole('button', { name: '立即開課（教師主要入口）' }).click();
  await page.getByText(mode === 'general' ? '一般教室（軟體廣播＋LMS）' : '線上教室（多方視訊會議）').click();
  await page.getByLabel('選擇教案').selectOption({ label: lessonTitle });
  if (mode === 'online' && auditLabel) {
    await page.getByText(auditLabel, { exact: true }).click();
  }
  await page.getByRole('button', { name: '建立並進入教室' }).click();
  await expect(page).toHaveURL(/\/sessions\/[^/]+\/lead$/);
  await expect(page.getByText(/投影配對碼/)).toBeVisible();
  const sessionId = page.url().split('/sessions/')[1]?.split('/')[0];
  const token = await page.evaluate(() => sessionStorage.getItem('comclass.token'));
  if (sessionId && token) createdSessions.push({ sessionId, token });
}

async function ensureLive(page: Page) {
  const startBtn = page.getByRole('button', { name: '開始上課' });
  if (await startBtn.isVisible().catch(() => false)) {
    await startBtn.click();
  }
  await expect(page.getByText('上課中').first()).toBeVisible();
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  if (metrics.scrollWidth > metrics.clientWidth + 1) {
    const culprits = await overflowCulprits(page);
    throw new Error(
      `${label} 水平溢位 scrollWidth(${metrics.scrollWidth}) > clientWidth(${metrics.clientWidth})：${culprits.join(' | ')}`,
    );
  }
  expect(
    metrics.bodyScrollWidth,
    `${label} body.scrollWidth(${metrics.bodyScrollWidth}) 不得大於 clientWidth(${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

async function overflowCulprits(page: Page) {
  return page.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const rows: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect();
      if (r.right > cw + 1 && r.width > 0) {
        rows.push(
          `${el.tagName.toLowerCase()} class="${(el.getAttribute('class') ?? '').slice(0, 70)}" w=${Math.round(r.width)} left=${Math.round(r.left)} right=${Math.round(r.right)} text="${(el.textContent ?? '').trim().slice(0, 24)}"`,
        );
      }
    }
    return rows.slice(0, 10);
  });
}

/**
 * 在瀏覽器內實算可見文字的 WCAG 2.1 對比度（文字 >= 4.5:1；大字 >= 3:1）。
 * 忽略 disabled 與 aria-hidden 裝飾節點；回傳違規清單供報告如實記錄。
 */
async function collectContrastViolations(page: Page) {
  return page.evaluate(() => {
    function parseColor(value: string): [number, number, number, number] | null {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1]!.split(/[,\s/]+/).filter(Boolean).map(Number);
      if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
      return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
    }
    function luminance([r, g, b]: [number, number, number]) {
      const lin = [r, g, b].map((c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
    }
    function blend(fg: [number, number, number, number], bg: [number, number, number]): [number, number, number] {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
      ];
    }
    function effectiveBackground(el: Element): [number, number, number] {
      let node: Element | null = el;
      let acc: [number, number, number] = [255, 255, 255];
      const layers: [number, number, number, number][] = [];
      while (node) {
        const bg = parseColor(getComputedStyle(node).backgroundColor);
        if (bg && bg[3] > 0) layers.push(bg);
        node = node.parentElement;
      }
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        acc = blend(layers[i]!, acc);
      }
      return acc;
    }

    const violations: Array<{ text: string; ratio: number; required: number; tag: string }> = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    const seen = new Set<Element>();
    while (current) {
      const text = (current.textContent ?? '').trim();
      const parent = current.parentElement;
      current = walker.nextNode();
      if (!text || !parent || seen.has(parent)) continue;
      if (parent.closest('[aria-hidden="true"], .sr-only, .visually-hidden, [hidden], [disabled], script, style, svg, canvas')) continue;
      const rect = parent.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const style = getComputedStyle(parent);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.5) continue;
      const fg = parseColor(style.color);
      if (!fg) continue;
      seen.add(parent);
      const bg = effectiveBackground(parent);
      const l1 = luminance(blend(fg, bg));
      const l2 = luminance(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const fontSize = Number.parseFloat(style.fontSize);
      const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
      const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const required = isLarge ? 3 : 4.5;
      if (ratio + 0.05 < required) {
        violations.push({
          text: text.slice(0, 30),
          ratio: Math.round(ratio * 100) / 100,
          required,
          tag: parent.tagName.toLowerCase(),
        });
      }
    }
    return violations;
  });
}

test.describe('M7.8 R2 雙教室、共用白板與旁聽閉環', () => {
  let s3Available = false;

  test.beforeAll(async () => {
    try {
      await fetch(`${S3_ENDPOINT}/`, { signal: AbortSignal.timeout(1000) });
      s3Available = true;
    } catch {
      s3Available = false;
    }
  });

  test.afterAll(async ({ request }) => {
    // 主動結束測試建立的公開／一般課堂，杜絕殘留於公開課櫥窗
    while (createdSessions.length > 0) {
      const entry = createdSessions.pop()!;
      await request
        .post(`/api/v1/sessions/${entry.sessionId}/end`, {
          headers: { authorization: `Bearer ${entry.token}` },
        })
        .catch(() => undefined);
    }
  });

  async function stubS3PutIfUnavailable(page: Page) {
    if (s3Available) return;
    await page.route(`${S3_ENDPOINT}/**`, (route) =>
      route.fulfill({ status: 200, body: '' }),
    );
  }

  test('一般教室：deliveryMode 串接、唯一班班相聯、共用多頁白板與 PNG 匯出歸檔', async ({ page }) => {
    await stubS3PutIfUnavailable(page);
    const token = await registerTeacher(page, 'general');
    const lesson = await createLesson(page, token, 'R2 一般教室板書課');
    expect(lesson.id).toBeTruthy();
    await startClassViaDialog(page, 'R2 一般教室板書課', 'general');

    await expect(page.locator('[data-theme="online"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /班班相聯/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /遠距 0 人/ })).toBeVisible();

    await page.getByRole('button', { name: /班班相聯/ }).click();
    const linkDialog = page.getByRole('dialog', { name: '班班相聯' });
    await expect(linkDialog.getByText('跨校即時橋接即將推出')).toBeVisible();
    await expect(linkDialog.getByText(/尚未建立跨校橋接連線/)).toBeVisible();
    await linkDialog.getByRole('button', { name: '關閉' }).click();

    await page.getByRole('button', { name: '開白板' }).click();
    const wbDialog = page.getByRole('dialog', { name: '共用電子白板' });
    await expect(wbDialog).toBeVisible();
    await expect(wbDialog.getByTestId('whiteboard-panel')).toBeVisible({ timeout: 20_000 });
    await expect(wbDialog.getByRole('tab', { name: '第 1 頁' })).toHaveAttribute('aria-selected', 'true');

    await wbDialog.getByRole('button', { name: '新增空白頁' }).click();
    await expect(wbDialog.getByRole('tab', { name: '第 2 頁' })).toHaveAttribute('aria-selected', 'true');
    await wbDialog.getByRole('tab', { name: '第 1 頁' }).click();
    await expect(wbDialog.getByRole('tab', { name: '第 1 頁' })).toHaveAttribute('aria-selected', 'true');

    await wbDialog.getByRole('button', { name: '紅色畫筆' }).click();
    await wbDialog.getByRole('button', { name: '雷射筆（講解高亮，數秒自動淡出）' }).click();
    await expect(wbDialog.getByRole('button', { name: /雷射筆/ })).toHaveAttribute('aria-pressed', 'true');
    await wbDialog.getByRole('button', { name: '畫筆', exact: true }).click();

    // 在 Excalidraw 畫布上手繪一筆
    const canvas = wbDialog.locator('.excalidraw canvas').last();
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.4);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.6, { steps: 8 });
      await page.mouse.up();
    }
    await expect(wbDialog.getByTestId('whiteboard-element-count')).not.toHaveText('0');

    const uploadResponse = page.waitForResponse(
      (res) => res.url().includes('/api/v1/media/uploads') && res.request().method() === 'POST',
    );
    await wbDialog.getByRole('button', { name: '匯出 PNG' }).click();
    expect((await uploadResponse).ok()).toBeTruthy();
    await expect(wbDialog.getByText('已匯出 PNG 並掛入本堂紀錄')).toBeVisible();
    await wbDialog.getByRole('button', { name: '收合白板' }).click();
    await expect(wbDialog).toHaveCount(0);
  });

  test('線上教室：深色 Dark Focus、Meet Dock、右側單一抽屜與公開旁聽直入', async ({ browser, page }) => {
    const token = await registerTeacher(page, 'online');
    const onlineTitle = `R2 線上公開課 ${Date.now()}`;
    await createLesson(page, token, onlineTitle, 'public');
    await startClassViaDialog(page, onlineTitle, 'online', '公開旁聽');

    await expect(page.locator('[data-theme="online"]')).toBeVisible();
    await expect(page.getByRole('button', { name: /班班相聯/ })).toHaveCount(1);
    await expect(page.getByRole('toolbar', { name: '線上教室控制列' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: '線上教室側邊抽屜' })).toBeVisible();

    // 頂部列右側【班班相聯】位置在「下課」左側
    const classLinkBox = await page.getByRole('button', { name: /班班相聯/ }).boundingBox();
    const leaveBox = await page.getByRole('button', { name: '下課' }).boundingBox();
    expect(classLinkBox && leaveBox && classLinkBox.x < leaveBox.x).toBeTruthy();

    await ensureLive(page);

    const guestCtx = await browser.newContext();
    const guest = await guestCtx.newPage();
    await guest.goto('/');
    await expect(guest.getByText(onlineTitle).first()).toBeVisible();
    await guest.getByRole('button', { name: '直接進入' }).first().click();
    await expect(guest).toHaveURL(/\/sessions\/[^/]+\/audit$/);
    await expect(guest.getByText(/旁聽・/)).toBeVisible();
    await expect(guest.getByRole('button', { name: '看白板' })).toBeVisible();
    await expect(guest.getByRole('button', { name: /鎖定學生畫面/ })).toHaveCount(0);
    await expect(guest.getByRole('button', { name: /舉手求助/ })).toHaveCount(0);
    expect(await guest.evaluate(() => sessionStorage.getItem('comclass.token'))).toBeNull();

    await guest.getByRole('button', { name: '看白板' }).click();
    await expect(guest.getByRole('dialog', { name: '共用電子白板（唯讀）' })).toBeVisible();
    await guestCtx.close();
  });

  test('學生推薦公開課：auditRequired 決定是否彈 6 碼框，公開課直接進旁聽', async ({ page }) => {
    const token = await registerTeacher(page, 'rec');
    const uniqueTitle = `R2 推薦公開物理課 ${Date.now()}`;
    await createLesson(page, token, uniqueTitle, 'public');
    await startClassViaDialog(page, uniqueTitle, 'online', '公開旁聽');
    await ensureLive(page);

    const stamp = Date.now();
    const studentEmail = `e2e-r2-stu-${stamp}@edu.tw`;
    const created = await page.request.post('/api/v1/admin/users', {
      headers: { authorization: `Bearer ${token}` },
      data: { email: studentEmail, displayName: 'R2 學生', role: 'student', password: 'Password123!' },
    });
    expect(created.ok()).toBeTruthy();

    const studentCtx = await page.context().browser()!.newContext();
    const student = await studentCtx.newPage();
    await student.goto('/login?role=student');
    await student.getByLabel('電子郵件').fill(studentEmail);
    await student.getByLabel('密碼').fill('Password123!');
    await student.getByRole('button', { name: '登入', exact: true }).click();
    await expect(student).toHaveURL(/\/student$/);
    await student.getByRole('tab', { name: 'AI 自適應推薦公開課' }).click();
    await expect(student.getByText(uniqueTitle).first()).toBeVisible();
    await student.getByRole('listitem').filter({ hasText: uniqueTitle }).getByRole('button', { name: '直接旁聽' }).click();
    await expect(student).toHaveURL(/\/sessions\/[^/]+\/audit$/);
    await expect(student.getByRole('dialog')).toHaveCount(0);
    await studentCtx.close();
  });

  test('五載具實拍：一般教室、線上教室、白板覆蓋層、旁聽教室與推薦公開課零溢位＋WCAG AA', async ({ browser, page }) => {
    const token = await registerTeacher(page, 'shots');
    const shotsTitle = `R2 五載具驗收課 ${Date.now()}`;
    await createLesson(page, token, shotsTitle, 'public');
    await startClassViaDialog(page, shotsTitle, 'online', '需旁聽碼');
    const onlineUrl = page.url();
    const sessionId = onlineUrl.split('/sessions/')[1]!.split('/')[0]!;
    await ensureLive(page);
    // 從頂部班班相聯取出旁聽碼
    await page.getByRole('button', { name: /班班相聯/ }).click();
    const auditDialog = page.getByRole('dialog', { name: '班班相聯' });
    const auditCode = (await auditDialog.locator('dd').last().innerText()).trim();
    await auditDialog.getByRole('button', { name: '關閉' }).click();

    await startClassViaDialog(page, shotsTitle, 'general');
    const generalUrl = page.url();

    const stamp = Date.now();
    const studentEmail = `e2e-r2-shots-stu-${stamp}@edu.tw`;
    const createdStu = await page.request.post('/api/v1/admin/users', {
      headers: { authorization: `Bearer ${token}` },
      data: { email: studentEmail, displayName: 'R2 實拍學生', role: 'student', password: 'Password123!' },
    });
    expect(createdStu.ok()).toBeTruthy();
    const studentCtx = await browser.newContext();
    const studentPage = await studentCtx.newPage();
    await studentPage.goto('/login?role=student');
    await studentPage.getByLabel('電子郵件').fill(studentEmail);
    await studentPage.getByLabel('密碼').fill('Password123!');
    await studentPage.getByRole('button', { name: '登入', exact: true }).click();
    await expect(studentPage).toHaveURL(/\/student$/);

    const auditCtx = await browser.newContext();
    const auditPage = await auditCtx.newPage();
    await auditPage.goto('/');
    await auditPage.getByRole('button', { name: '申請旁聽' }).first().click();
    await auditPage.getByRole('dialog', { name: '輸入旁聽碼' }).getByRole('textbox').first().fill(auditCode);
    await auditPage.getByRole('button', { name: '驗證並進入旁聽' }).click();
    await expect(auditPage).toHaveURL(/\/sessions\/[^/]+\/audit$/);

    const report: Array<{ scene: string; width: number; scrollWidth: number; clientWidth: number; contrastViolations: unknown[] }> = [];

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 1. 一般教室
      await page.goto(generalUrl);
      await expect(page.getByRole('button', { name: '開白板' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `一般教室 ${vp.name}`);
      const generalContrast = await collectContrastViolations(page);
      report.push({ scene: 'general', width: vp.width, scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth), clientWidth: vp.width, contrastViolations: generalContrast });
      await page.screenshot({ path: join(SCREENSHOT_DIR, `general-${vp.name}.png`), fullPage: false });

      // 2. 線上教室
      await page.goto(onlineUrl);
      await expect(page.getByRole('toolbar', { name: '線上教室控制列' })).toBeVisible();
      await expectNoHorizontalOverflow(page, `線上教室 ${vp.name}`);
      const onlineContrast = await collectContrastViolations(page);
      report.push({ scene: 'online', width: vp.width, scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth), clientWidth: vp.width, contrastViolations: onlineContrast });
      await page.screenshot({ path: join(SCREENSHOT_DIR, `online-${vp.name}.png`), fullPage: false });

      // 3. 共用白板覆蓋層（在線上教室開啟）
      await page.getByRole('button', { name: '開啟共用電子白板' }).click();
      await expect(page.getByRole('dialog', { name: '共用電子白板' }).getByTestId('whiteboard-panel')).toBeVisible({ timeout: 20_000 });
      await expectNoHorizontalOverflow(page, `白板覆蓋層 ${vp.name}`);
      const wbContrast = await collectContrastViolations(page);
      report.push({ scene: 'whiteboard', width: vp.width, scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth), clientWidth: vp.width, contrastViolations: wbContrast });
      await page.screenshot({ path: join(SCREENSHOT_DIR, `whiteboard-${vp.name}.png`), fullPage: false });
      await page.getByRole('button', { name: '收合白板' }).click();

      // 4. 旁聽教室
      await auditPage.setViewportSize({ width: vp.width, height: vp.height });
      await auditPage.goto(onlineUrl.replace('/lead', '/audit'));
      await expect(auditPage.getByRole('button', { name: '看白板' })).toBeVisible();
      await expectNoHorizontalOverflow(auditPage, `旁聽教室 ${vp.name}`);
      const auditContrast = await collectContrastViolations(auditPage);
      report.push({ scene: 'audit', width: vp.width, scrollWidth: await auditPage.evaluate(() => document.documentElement.scrollWidth), clientWidth: vp.width, contrastViolations: auditContrast });
      await auditPage.screenshot({ path: join(SCREENSHOT_DIR, `audit-${vp.name}.png`), fullPage: false });

      // 5. 學生推薦公開課
      await studentPage.setViewportSize({ width: vp.width, height: vp.height });
      await studentPage.goto('/student');
      await studentPage.getByRole('tab', { name: 'AI 自適應推薦公開課' }).click();
      await expect(studentPage.getByText(shotsTitle).first()).toBeVisible();
      await expectNoHorizontalOverflow(studentPage, `學生推薦公開課 ${vp.name}`);
      const recContrast = await collectContrastViolations(studentPage);
      report.push({ scene: 'recommended', width: vp.width, scrollWidth: await studentPage.evaluate(() => document.documentElement.scrollWidth), clientWidth: vp.width, contrastViolations: recContrast });
      await studentPage.screenshot({ path: join(SCREENSHOT_DIR, `recommended-${vp.name}.png`), fullPage: false });
      expect(sessionId).toBeTruthy();
    }

    await auditCtx.close();
    await studentCtx.close();
    console.log('R2_VISUAL_METRICS ' + JSON.stringify(report));
    const overflowFailures = report.filter((r) => r.scrollWidth > r.clientWidth + 1);
    expect(overflowFailures).toEqual([]);
    const contrastFailures = report.filter((r) => r.contrastViolations.length > 0);
    expect(contrastFailures).toEqual([]);
  });
});
