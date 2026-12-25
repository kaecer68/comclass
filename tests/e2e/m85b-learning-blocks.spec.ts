import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

const VIEWPORTS = [
  { name: '1180', width: 1180, height: 820 },
  { name: '390', width: 390, height: 844 },
  { name: '1440', width: 1440, height: 900 },
];

const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/m85b-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const S3_ENDPOINT = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:3900';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

const FORBIDDEN_UI =
  /self_directed_plan|self_assessment_errorlog|ClamAV|EXIF|RLS|Socratic|Spaced Repetition|M8\.5|M8A|Rubric|RAG|SHA-256|不可否認|peer_review/i;
const EMOJI_ICONS = /[📷✨⚡🖨↻]/u;

// 1x1 PNG（供瀏覽器預覽照片用）
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7t8AAAAASUVORK5CYII=',
  'base64',
);

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(metrics.scrollWidth, `${label} scrollWidth`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.bodyScrollWidth, `${label} bodyScrollWidth`).toBeLessThanOrEqual(
    metrics.clientWidth + 1,
  );
}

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
    function blend(fg: [number, number, number, number], bg: [number, number, number]) {
      const a = fg[3];
      return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
    }
    function effectiveBackground(el: Element) {
      let node: Element | null = el;
      let acc: [number, number, number] = [255, 255, 255];
      const layers: Array<[number, number, number, number]> = [];
      while (node) {
        const bg = parseColor(getComputedStyle(node).backgroundColor);
        if (bg && bg[3] > 0) layers.push(bg);
        node = node.parentElement;
      }
      for (let i = layers.length - 1; i >= 0; i -= 1) acc = blend(layers[i]!, acc);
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
      if (
        parent.closest(
          '[aria-hidden="true"], .sr-only, .visually-hidden, [hidden], [disabled], script, style, svg, canvas',
        )
      ) {
        continue;
      }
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
        violations.push({ text: text.slice(0, 30), ratio: Math.round(ratio * 100) / 100, required, tag: parent.tagName.toLowerCase() });
      }
    }
    return violations;
  });
}

async function collectSmallTargets(page: Page) {
  return page.evaluate(() => {
    const selector =
      'button, a[href], select, textarea, input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), [role="tab"], [role="radio"], [role="button"], label:has(> input[type="radio"]), label:has(> input[type="checkbox"])';
    const small: Array<{ tag: string; label: string; width: number; height: number }> = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      if (el.closest('.sr-only, [aria-hidden="true"], [hidden]')) continue;
      if (rect.width < 47.5 || rect.height < 47.5) {
        const label = (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40);
        small.push({
          tag: el.tagName.toLowerCase(),
          label,
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    }
    return small;
  });
}

type VisualMetric = {
  page: string;
  width: number;
  scrollWidth: number;
  clientWidth: number;
  bodyScrollWidth: number;
  contrastViolations: Array<{ text: string; ratio: number; required: number; tag: string }>;
  smallTargets: Array<{ tag: string; label: string; width: number; height: number }>;
};

async function captureViewports(
  page: Page,
  pageKey: string,
  report: VisualMetric[],
  focusRegion?: string,
) {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(250);
    if (focusRegion) {
      await page.getByRole('region', { name: focusRegion }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
    }
    await expectNoHorizontalOverflow(page, `${pageKey} ${vp.name}`);
    const contrastViolations = await collectContrastViolations(page);
    const smallTargets = await collectSmallTargets(page);
    const bodyText = await page.locator('body').innerText();
    expect(bodyText, `${pageKey} ${vp.name} 禁用工程字眼`).not.toMatch(FORBIDDEN_UI);
    expect(bodyText, `${pageKey} ${vp.name} emoji 圖示`).not.toMatch(EMOJI_ICONS);
    report.push({
      page: pageKey,
      width: vp.width,
      scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth),
      clientWidth: vp.width,
      bodyScrollWidth: await page.evaluate(() => document.body.scrollWidth),
      contrastViolations,
      smallTargets,
    });
    await page.screenshot({
      path: join(SCREENSHOT_DIR, `${pageKey}-${vp.name}.png`),
      fullPage: false,
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function newAuthedContext(browser: Browser, token: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((value) => {
    sessionStorage.setItem('comclass.token', value);
  }, token);
  const page = await context.newPage();
  return { context, page };
}

test.describe('M8.5-B 自主學習、錯題本、自我評測與家長摘要', () => {
  test('完整閉環：計畫核准、每週紀錄上傳、錯題提示、匿名熱點、家長摘要與多載具視覺量測', async ({
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const db = new Client({ connectionString: DATABASE_URL });
    await db.connect();
    const report: VisualMetric[] = [];
    let orgIdForCleanup = '';
    let teacherContext: Awaited<ReturnType<typeof newAuthedContext>> | null = null;
    let studentContext: Awaited<ReturnType<typeof newAuthedContext>> | null = null;
    let parentContext: Awaited<ReturnType<typeof newAuthedContext>> | null = null;

    async function dbWithOrg<T>(orgId: string, fn: () => Promise<T>): Promise<T> {
      await db.query('BEGIN');
      try {
        await db.query("SELECT set_config('app.current_org_id', $1, true)", [orgId]);
        const result = await fn();
        await db.query('COMMIT');
        return result;
      } catch (error) {
        await db.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    }

    try {
      // 1) 註冊學校、建立教師／5 位學生／家長
      const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
        data: {
          orgName: `M85B 學校 ${stamp}`,
          orgSlug: `e2e-m85b-${stamp}`.slice(0, 40),
          email: `m85b-admin-${stamp}@edu.tw`,
          password: 'Password123!',
          displayName: '行政組長',
        },
      });
      expect(register.ok()).toBeTruthy();
      const founder = (await register.json()) as { token: string; user: { id: string; orgId: string } };
      const adminToken = founder.token;
      const orgId = founder.user.orgId;
      orgIdForCleanup = orgId;

      const teacherEmail = `m85b-teacher-${stamp}@edu.tw`;
      const teacherCreate = await request.post(`${API_BASE}/api/v1/admin/users`, {
        headers: auth(adminToken),
        data: { email: teacherEmail, displayName: '林老師', role: 'teacher', password: 'Teacher123!' },
      });
      expect(teacherCreate.ok()).toBeTruthy();
      const teacherLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
        data: { email: teacherEmail, password: 'Teacher123!' },
      });
      const teacherToken = ((await teacherLogin.json()) as { token: string }).token;

      const studentUsers: Array<{ id: string; email: string; token: string; displayName: string }> = [];
      for (let index = 1; index <= 5; index += 1) {
        const email = `m85b-stu${index}-${stamp}@edu.tw`;
        const displayName = `學生${index}`;
        const created = await request.post(`${API_BASE}/api/v1/admin/users`, {
          headers: auth(adminToken),
          data: { email, displayName, role: 'student', password: 'Student123!' },
        });
        expect(created.ok()).toBeTruthy();
        const user = (await created.json()) as { id: string };
        const login = await request.post(`${API_BASE}/api/v1/auth/login`, {
          data: { email, password: 'Student123!' },
        });
        studentUsers.push({
          id: user.id,
          email,
          displayName,
          token: ((await login.json()) as { token: string }).token,
        });
      }
      const parentEmail = `m85b-parent-${stamp}@edu.tw`;
      const parentCreate = await request.post(`${API_BASE}/api/v1/admin/users`, {
        headers: auth(adminToken),
        data: { email: parentEmail, displayName: '學生1家長', role: 'parent', password: 'Parent123!' },
      });
      expect(parentCreate.ok()).toBeTruthy();
      const parentUser = (await parentCreate.json()) as { id: string };
      const parentLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
        data: { email: parentEmail, password: 'Parent123!' },
      });
      const parentToken = ((await parentLogin.json()) as { token: string }).token;

      const flagsRes = await request.patch(`${API_BASE}/api/v1/admin/module-flags`, {
        headers: auth(adminToken),
        data: {
          defaultModuleFlags: {
            self_directed_plan: true,
            self_assessment_errorlog: true,
            ai_tutor: true,
            portfolio_draft: true,
            parent_digest: true,
          },
        },
      });
      expect(flagsRes.ok()).toBeTruthy();

      const courseRes = await request.post(`${API_BASE}/api/v1/courses`, {
        headers: auth(teacherToken),
        data: { name: `高二乙班 ${stamp}`, subject: '數學', gradeBand: '高中', academicTerm: '115上' },
      });
      expect(courseRes.ok()).toBeTruthy();
      const course = (await courseRes.json()) as { id: string; enrollCode: string };
      for (const student of studentUsers) {
        const enroll = await request.post(`${API_BASE}/api/v1/courses/enroll-by-code`, {
          headers: auth(student.token),
          data: { enrollCode: course.enrollCode },
        });
        expect(enroll.ok()).toBeTruthy();
      }

      // 家長連結：家長申請 → 管理員核准
      const linkReq = await request.post(`${API_BASE}/api/v1/parent-links`, {
        headers: auth(parentToken),
        data: { studentEmail: studentUsers[0]!.email },
      });
      expect(linkReq.ok()).toBeTruthy();
      const linksRes = await request.get(`${API_BASE}/api/v1/parent-links`, {
        headers: auth(adminToken),
      });
      const link = ((await linksRes.json()) as Array<{ id: string; parentUserId: string; studentUserId: string }>).find(
        (item) => item.parentUserId === parentUser.id && item.studentUserId === studentUsers[0]!.id,
      );
      expect(link).toBeTruthy();
      const approveLink = await request.patch(`${API_BASE}/api/v1/parent-links/${link!.id}`, {
        headers: auth(adminToken),
        data: { status: 'approved' },
      });
      expect(approveLink.ok()).toBeTruthy();

      // 2) 學生建立自主學習計畫（3 分鐘範本）、AI 拆解降級、期中微調
      studentContext = await newAuthedContext(browser, studentUsers[0]!.token);
      const studentPage = studentContext.page;
      await studentPage.route(`${S3_ENDPOINT}/**`, async (route) => {
        if (route.request().method() === 'PUT') {
          await route.fulfill({ status: 200, body: '' });
          return;
        }
        await route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG });
      });
      await studentPage.goto('/student/self-directed');
      await expect(studentPage.getByRole('heading', { name: '自主學習計畫' })).toBeVisible();
      await expect(studentPage.getByText('還沒有自主學習計畫')).toBeVisible();
      await studentPage.getByRole('button', { name: /新增計畫書/ }).first().click();
      const newPlanDialog = studentPage.getByRole('dialog', { name: '新增 18 週自主學習計畫書' });
      await expect(newPlanDialog).toBeVisible();
      await newPlanDialog.getByRole('button', { name: '程式實作' }).click();
      await newPlanDialog.getByLabel('學習主題名稱（必填）').fill(`校園氣象資料小工具 ${stamp}`);
      await newPlanDialog.getByRole('button', { name: '送出計畫書給老師審核' }).click();
      await expect(studentPage.getByRole('heading', { name: `校園氣象資料小工具 ${stamp}` })).toBeVisible();
      await expect(studentPage.getByText('待指導老師審核').first()).toBeVisible();

      await studentPage.getByRole('button', { name: 'AI 幫我把點子拆成 18 週進度' }).click();
      const aiDialog = studentPage.getByRole('dialog', { name: 'AI 幫我把點子拆成 18 週進度' });
      await expect(aiDialog).toBeVisible();
      await expect(
        aiDialog.getByText('目前未啟用 AI 模型，已先給你標準 4 階段模板，可以直接修改。'),
      ).toBeVisible();
      await aiDialog.getByRole('button', { name: '套用到我的計畫' }).click();
      await expect(aiDialog).toBeHidden();

      await studentPage.getByRole('button', { name: '申請微調計畫' }).click();
      const revisionDialog = studentPage.getByRole('dialog', { name: '申請期中計畫微調（保留原版紀錄）' });
      await expect(revisionDialog).toBeVisible();
      await revisionDialog.getByLabel('為什麼需要調整原定進度或目標？（必填）').fill('縮小範圍為近 30 天資料');
      await revisionDialog.getByLabel('目標時數（小時）').fill('16');
      await revisionDialog.getByRole('button', { name: '保留原版並提交調整' }).click();
      await expect(revisionDialog).toBeHidden();
      await expect(studentPage.getByText('期中計畫微調紀錄（保留歷次對照）')).toBeVisible();
      await expect(studentPage.getByText('縮小範圍為近 30 天資料')).toBeVisible();
      await expect(studentPage.getByText('累計執行時數：0 / 16 小時')).toBeVisible();

      // 3) 教師指導雷達：核准與一鍵點撥
      teacherContext = await newAuthedContext(browser, teacherToken);
      const teacherPage = teacherContext.page;
      await teacherPage.goto('/teacher/self-directed');
      await expect(teacherPage.getByRole('heading', { name: '自主學習指導' })).toBeVisible();
      await expect(teacherPage.getByRole('group', { name: '學生狀態篩選' })).toBeVisible();
      await expect(teacherPage.getByRole('button', { name: /待審核計畫書（1）/ })).toBeVisible();
      await teacherPage.getByRole('button', { name: new RegExp(`學生1.*校園氣象資料小工具 ${stamp}`) }).click();
      await expect(teacherPage.getByText(`學生1：校園氣象資料小工具 ${stamp}`)).toBeVisible();
      await teacherPage.getByRole('button', { name: '核准計畫書（進入執行階段）' }).click();
      const approveDialog = teacherPage.getByRole('dialog', { name: '核准計畫書' });
      await expect(approveDialog).toBeVisible();
      await approveDialog.getByRole('button', { name: '核准計畫書' }).click();
      await expect(teacherPage.getByText('已核准計畫書 ✓')).toBeVisible();
      await teacherPage.getByRole('button', { name: '請補上實作照片紀錄' }).click();
      await expect(teacherPage.getByText('請補上實作照片紀錄').first()).toBeVisible();
      await teacherPage.getByLabel('給學生的具體回饋').fill('請補上每週實作紀錄');
      await teacherPage.getByRole('button', { name: '送出回饋' }).click();
      await expect(teacherPage.locator('li').filter({ hasText: '請補上每週實作紀錄' }).first()).toBeVisible();

      // 4) 學生每週紀錄＋照片上傳（掃前 404、模擬 Worker ready 後可下載）
      await studentPage.reload();
      await expect(studentPage.getByText('執行中（指導老師已核准）')).toBeVisible();
      await studentPage.getByRole('group', { name: '本週執行狀態' }).getByRole('button', { name: '進行順利' }).click();
      await studentPage.getByLabel('本次時數（小時）').fill('2');
      await studentPage
        .getByLabel('一句話記錄本週完成或卡住的地方（必填）')
        .fill('完成第一次實作與量測');
      await studentPage.locator('input[aria-label="選擇照片或文件"]').setInputFiles({
        name: '實作照片.png',
        mimeType: 'image/png',
        buffer: TINY_PNG,
      });
      await expect(studentPage.getByRole('button', { name: '重新上傳照片' })).toBeVisible();
      await studentPage.getByRole('button', { name: '送出本週紀錄並累計時數' }).click();
      await expect(studentPage.getByText('累計執行時數：2 / 16 小時')).toBeVisible();
      await expect(studentPage.getByText('完成第一次實作與量測')).toBeVisible();

      const logId = await dbWithOrg(orgId, async () => {
        const res = await db.query(
          `SELECT id FROM self_directed_logs WHERE org_id = $1 AND student_id = $2 ORDER BY created_at DESC LIMIT 1`,
          [orgId, studentUsers[0]!.id],
        );
        return res.rows[0]!.id as string;
      });
      const preLogDownload = await request.get(`${API_BASE}/api/v1/learning-blocks/self-directed/logs/${logId}/download`, {
        headers: auth(studentUsers[0]!.token),
      });
      expect(preLogDownload.status()).toBe(404);
      await dbWithOrg(orgId, async () => {
        await db.query(
          `UPDATE self_directed_logs SET scan_status = 'ready', s3_key = $1, content_sha256 = $2, exif_stripped = true, scanned_at = now(), original_key = NULL WHERE id = $3`,
          [`learning-blocks/${orgId}/self-directed/${logId}`, 'a'.repeat(64), logId],
        );
      });
      const readyLogDownload = await request.get(`${API_BASE}/api/v1/learning-blocks/self-directed/logs/${logId}/download`, {
        headers: auth(studentUsers[0]!.token),
      });
      expect(readyLogDownload.status()).toBe(200);
      await studentPage.reload();
      await expect(studentPage.getByText('附實作照片 ✓')).toBeVisible();
      await expect(studentPage.getByRole('button', { name: '下載照片' })).toBeVisible();

      // 成果 PDF：建立後模擬 Worker ready
      await studentPage.getByRole('button', { name: '彙整成果報告' }).click();
      const exportDialog = studentPage.getByRole('dialog', { name: '學習歷程多元表現報告預覽' });
      await expect(exportDialog).toBeVisible();
      await exportDialog.getByLabel('跨週自我反思').fill('這次學會整理資料與反思失敗原因。');
      await exportDialog.getByRole('button', { name: '產生成果報告' }).click();
      const exportId = await (async () => {
        let found = '';
        for (let i = 0; i < 20; i += 1) {
          found = await dbWithOrg(orgId, async () => {
            const res = await db.query(
              `SELECT id FROM self_directed_exports WHERE org_id = $1 AND student_id = $2 ORDER BY created_at DESC LIMIT 1`,
              [orgId, studentUsers[0]!.id],
            );
            return (res.rows[0]?.id as string | undefined) ?? '';
          });
          if (found) break;
          await studentPage.waitForTimeout(200);
        }
        return found;
      })();
      expect(exportId).toBeTruthy();
      await dbWithOrg(orgId, async () => {
        await db.query(
          `UPDATE self_directed_exports SET status = 'ready', s3_key = $1, file_size_bytes = 1887436, within_4mb_limit = true, completed_at = now() WHERE id = $2`,
          [`learning-blocks/${orgId}/exports/self-directed/${exportId}.pdf`, exportId],
        );
      });
      await expect(exportDialog.getByText('下載成果報告（PDF）')).toBeVisible({ timeout: 20_000 });
      await expect(exportDialog.getByText(/符合上傳 4 MB 限制/)).toBeVisible();
      await exportDialog.locator('button[aria-label="關閉"]').click();

      // 5) 錯題本：拍題上傳、遮蔽詳解、複習、逐步提示 0 洩答、紙本匯出
      await studentPage.goto('/student/error-notebook');
      await expect(studentPage.getByRole('heading', { name: '錯題本與自測' })).toBeVisible();
      await studentPage.getByRole('button', { name: '10 秒拍題收錄錯題' }).first().click();
      const captureDialog = studentPage.getByRole('dialog', { name: '10 秒拍題收錄（零手打公式）' });
      await expect(captureDialog).toBeVisible();
      await captureDialog.getByLabel('科目（必填）').fill('數學');
      await captureDialog.getByLabel('對應單元（必填）').fill('多項式與三角比');
      await captureDialog.getByLabel('一句話寫題目關鍵字（必填）').fill('餘式定理求二次餘式');
      await captureDialog.getByRole('button', { name: '觀念模糊' }).click();
      await captureDialog.locator('input[aria-label="選擇照片或文件"]').setInputFiles({
        name: '錯題照片.png',
        mimeType: 'image/png',
        buffer: TINY_PNG,
      });
      await expect(captureDialog.getByRole('button', { name: '重新上傳照片' })).toBeVisible();
      await captureDialog.getByRole('button', { name: '旋轉照片 90 度' }).click();
      await captureDialog.getByRole('button', { name: '存進我的錯題本' }).click();
      await expect(captureDialog).toBeHidden();
      await expect(studentPage.getByRole('heading', { name: '餘式定理求二次餘式' })).toBeVisible();
      const errorEntryId = await dbWithOrg(orgId, async () => {
        const res = await db.query(
          `SELECT id FROM error_notebook_entries WHERE org_id = $1 AND student_id = $2 ORDER BY created_at DESC LIMIT 1`,
          [orgId, studentUsers[0]!.id],
        );
        return res.rows[0]!.id as string;
      });
      const preErrorDownload = await request.get(
        `${API_BASE}/api/v1/learning-blocks/error-notebook/${errorEntryId}/download`,
        { headers: auth(studentUsers[0]!.token) },
      );
      expect(preErrorDownload.status()).toBe(404);
      await dbWithOrg(orgId, async () => {
        await db.query(
          `UPDATE error_notebook_entries SET scan_status = 'ready', s3_key = $1, content_sha256 = $2, exif_stripped = true, scanned_at = now(), original_key = NULL WHERE id = $3`,
          [`learning-blocks/${orgId}/error-notebook/${errorEntryId}`, 'b'.repeat(64), errorEntryId],
        );
      });
      await studentPage.reload();
      await expect(studentPage.getByAltText('數學 多項式與三角比 錯題照片')).toBeVisible();
      await expect(studentPage.getByText('為避免只看解答產生「以為學會」的錯覺，預設先遮蔽詳解。')).toBeVisible();
      await studentPage.getByRole('button', { name: '我已自己重算，核對解法' }).click();
      await expect(studentPage.getByText('正確解法與自我筆記')).toBeVisible();
      await studentPage.getByLabel('我的解題筆記（選填）').fill('設餘式為 ax+b，代入 x=1 與 x=2 聯立。');
      await studentPage.getByRole('button', { name: '儲存筆記' }).click();
      await studentPage.getByRole('button', { name: '這次自己寫對了（已克服 +1）' }).click();
      await expect(studentPage.getByText('已克服 1 次')).toBeVisible();
      await expect(studentPage.getByText('目前題目：餘式定理求二次餘式')).toBeVisible();
      await studentPage.getByRole('button', { name: /給我下一步提示/ }).click();
      await expect(studentPage.getByText('第 1 階提示：')).toBeVisible();
      await expect(studentPage.getByText('目前未啟用 AI 模型，請先依課本或老師的提示自己推導。')).toBeVisible();
      const hintPanelText = await studentPage.getByRole('complementary', { name: '逐步提示助教' }).innerText();
      expect(hintPanelText).not.toMatch(/答案是|正確答案|所以答案是/);
      await studentPage.getByRole('button', { name: /給我下一步提示/ }).click();
      await studentPage.getByRole('button', { name: /給我下一步提示/ }).click();
      await expect(studentPage.getByText('已提供最多 3 階提示，請先動手算算看。')).toBeVisible();
      await studentPage.getByRole('button', { name: '換數字再練一題' }).click();
      await expect(studentPage.getByText('同概念變式練習題')).toBeVisible();

      // 紙本複習卷
      await studentPage.getByRole('button', { name: '匯出紙本複習卷（題解分離）' }).click();
      const printDialog = studentPage.getByRole('dialog', { name: '紙本段考複習卷（題目與詳解自動分頁）' });
      await expect(printDialog).toBeVisible();
      await expect(printDialog.getByText(/第 1 頁｜段考衝刺練習題/)).toBeVisible();
      await printDialog.getByRole('button', { name: '匯出紙本複習卷（題解分離）' }).click();
      const printExportId = await (async () => {
        let found = '';
        for (let i = 0; i < 20; i += 1) {
          found = await dbWithOrg(orgId, async () => {
            const res = await db.query(
              `SELECT id FROM error_notebook_print_exports WHERE org_id = $1 AND student_id = $2 ORDER BY created_at DESC LIMIT 1`,
              [orgId, studentUsers[0]!.id],
            );
            return (res.rows[0]?.id as string | undefined) ?? '';
          });
          if (found) break;
          await studentPage.waitForTimeout(200);
        }
        return found;
      })();
      expect(printExportId).toBeTruthy();
      await dbWithOrg(orgId, async () => {
        await db.query(
          `UPDATE error_notebook_print_exports SET status = 'ready', s3_key = $1, file_size_bytes = 2048, completed_at = now() WHERE id = $2`,
          [`learning-blocks/${orgId}/exports/error-print/${printExportId}.pdf`, printExportId],
        );
      });
      await expect(printDialog.getByText('紙本複習卷已準備好 ✓')).toBeVisible({ timeout: 20_000 });
      await expect(printDialog.getByText('下載紙本複習卷（PDF）')).toBeVisible();
      await printDialog.locator('button[aria-label="關閉"]').click();

      // 6) 教師建立自我評測，學生作答＋一鍵轉錯題
      await teacherPage.reload();
      await teacherPage.getByRole('tab', { name: '概念自我評測' }).click();
      await expect(teacherPage.getByRole('heading', { name: '概念自我評測與班級匿名熱點' })).toBeVisible();
      await teacherPage.getByRole('group', { name: '選擇評測班級' }).getByRole('button', { name: new RegExp(`高二乙班 ${stamp}`) }).click();
      await teacherPage.getByRole('button', { name: /新增自我評測/ }).click();
      const assessmentDialog = teacherPage.getByRole('dialog', { name: '新增概念自我評測' });
      await expect(assessmentDialog).toBeVisible();
      await assessmentDialog.getByLabel('科目（必填）').fill('數學');
      await assessmentDialog.getByLabel('單元（必填）').fill('多項式');
      await assessmentDialog.getByLabel('標題（必填）').fill(`多項式自我檢核 ${stamp}`);
      await assessmentDialog.getByLabel('題幹（必填）').fill('若 f(x) 除以 x-2 的餘式為 5，則 f(2)=?');
      await assessmentDialog.getByLabel('選項 1（必填）').fill('5');
      await assessmentDialog.getByLabel('選項 2（必填）').fill('-5');
      await assessmentDialog.getByLabel('概念標籤（必填）').fill('餘式定理');
      await assessmentDialog.getByLabel('詳解（選填）').fill('由餘式定理可知 f(2)=5。');
      await assessmentDialog.getByRole('button', { name: '建立自我評測' }).click();
      await expect(assessmentDialog).toBeHidden();
      const assessmentId = await dbWithOrg(orgId, async () => {
        const res = await db.query(
          `SELECT id FROM self_assessments WHERE org_id = $1 AND course_id = $2 ORDER BY created_at DESC LIMIT 1`,
          [orgId, course.id],
        );
        return res.rows[0]!.id as string;
      });
      const questionId = await dbWithOrg(orgId, async () => {
        const res = await db.query(
          `SELECT id FROM self_assessment_questions WHERE assessment_id = $1 ORDER BY order_index LIMIT 1`,
          [assessmentId],
        );
        return res.rows[0]!.id as string;
      });
      await expect(teacherPage.getByText('作答人數未滿 5 人：暫不顯示班級概念分布')).toBeVisible();

      await studentPage.goto('/student/error-notebook');
      await studentPage.getByRole('tab', { name: '單元自我評測' }).click();
      await expect(studentPage.getByRole('heading', { name: '單元自我評測' })).toBeVisible();
      await studentPage.getByRole('button', { name: new RegExp(`多項式自我檢核 ${stamp}`) }).click();
      await studentPage.getByLabel('-5').check();
      await studentPage.getByRole('button', { name: '送出自我評測' }).click();
      await expect(studentPage.getByText(/自我檢核完成：答對 0 \/ 1 題/)).toBeVisible();
      await studentPage.getByRole('button', { name: '把答錯題目一鍵收進我的錯題本' }).click();
      await expect(studentPage.getByText('已收進錯題本 ✓')).toBeVisible();

      // 其餘 4 位學生以 API 作答，達匿名門檻 5 人
      for (let i = 1; i < 5; i += 1) {
        const attempt = await request.post(
          `${API_BASE}/api/v1/student/self-assessments/${assessmentId}/attempts`,
          {
            headers: auth(studentUsers[i]!.token),
            data: { answers: { [questionId]: i % 2 === 0 ? 0 : 1 } },
          },
        );
        expect(attempt.ok()).toBeTruthy();
      }
      await teacherPage.reload();
      await teacherPage.getByRole('tab', { name: '概念自我評測' }).click();
      await teacherPage.getByRole('group', { name: '選擇評測班級' }).getByRole('button', { name: new RegExp(`高二乙班 ${stamp}`) }).click();
      await teacherPage.getByRole('button', { name: new RegExp(`多項式自我檢核 ${stamp}`) }).click();
      await expect(teacherPage.getByText(/已練習 5 人（達匿名門檻/)).toBeVisible();
      await expect(teacherPage.getByText('餘式定理').first()).toBeVisible();
      const statsText = await teacherPage.locator('body').innerText();
      for (const student of studentUsers) {
        expect(statsText).not.toContain(student.displayName);
        expect(statsText).not.toContain(student.id);
      }

      // 7) 家長端正向摘要（不顯示單題錯題）
      parentContext = await newAuthedContext(browser, parentToken);
      const parentPage = parentContext.page;
      await parentPage.goto('/parent/reports');
      await expect(parentPage.getByRole('heading', { name: '學習報告' })).toBeVisible();
      await expect(parentPage.getByRole('heading', { name: '孩子自主學習與複習進度' })).toBeVisible();
      await expect(parentPage.getByText(/2 \/ 16 小時/)).toBeVisible();
      await expect(parentPage.getByText('本週已有紀錄')).toBeVisible();
      await expect(parentPage.getByText(/本週自主複習題數/)).toBeVisible();
      const parentText = await parentPage.locator('body').innerText();
      expect(parentText).not.toContain('餘式定理求二次餘式');
      expect(parentText).not.toContain('餘式定理求二次');
      expect(parentText).not.toContain('答案是');
      expect(parentText).not.toMatch(FORBIDDEN_UI);

      // 8) 三載具實拍＋零溢位、WCAG AA、>=48px 熱區、禁用字眼、無 emoji 圖示
      await teacherPage.goto('/teacher/self-directed');
      await expect(teacherPage.getByRole('heading', { name: '自主學習指導' })).toBeVisible();
      await captureViewports(teacherPage, 'teacher-self-directed', report);

      await studentPage.goto('/student/self-directed');
      await expect(studentPage.getByRole('heading', { name: '自主學習計畫' })).toBeVisible();
      await captureViewports(studentPage, 'student-self-directed', report);

      await studentPage.goto('/student/error-notebook');
      await expect(studentPage.getByRole('heading', { name: '錯題本與自測' })).toBeVisible();
      await captureViewports(studentPage, 'student-error-notebook', report);

      await parentPage.goto('/parent/reports');
      await expect(parentPage.getByRole('heading', { name: '學習報告' })).toBeVisible();
      await captureViewports(parentPage, 'parent-reports', report, '孩子自主學習與複習進度');

      writeFileSync(join(SCREENSHOT_DIR, 'visual-metrics.json'), JSON.stringify(report, null, 2));
      console.log('M85B_VISUAL_METRICS ' + JSON.stringify(report));
      expect(report).toHaveLength(12);
      expect(
        report.filter(
          (entry) =>
            entry.scrollWidth > entry.clientWidth + 1 ||
            entry.bodyScrollWidth > entry.clientWidth + 1,
        ),
      ).toEqual([]);
      expect(report.filter((entry) => entry.contrastViolations.length > 0)).toEqual([]);
      expect(report.filter((entry) => entry.smallTargets.length > 0)).toEqual([]);
    } finally {
      if (teacherContext) await teacherContext.context.close();
      if (studentContext) await studentContext.context.close();
      if (parentContext) await parentContext.context.close();
      if (orgIdForCleanup) {
        try {
          await db.query('BEGIN');
          await db.query("SELECT set_config('app.current_org_id', $1, true)", [orgIdForCleanup]);
          await db.query('DELETE FROM organizations WHERE id = $1', [orgIdForCleanup]);
          await db.query('COMMIT');
        } catch {
          await db.query('ROLLBACK').catch(() => undefined);
        }
      }
      await db.end();
    }
  });
});
