import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '680', width: 680, height: 900 },
  { name: '820', width: 820, height: 1000 },
  { name: '1180', width: 1180, height: 900 },
  { name: '1440', width: 1440, height: 900 },
];

const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/m78r3-m82-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function expectNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${label} documentElement.scrollWidth(${metrics.scrollWidth}) 不得大於 clientWidth(${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(
    metrics.bodyScrollWidth,
    `${label} body.scrollWidth(${metrics.bodyScrollWidth}) 不得大於 clientWidth(${metrics.clientWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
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
    function blend(
      fg: [number, number, number, number],
      bg: [number, number, number],
    ): [number, number, number] {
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
      const layers: Array<[number, number, number, number]> = [];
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
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.5) {
        continue;
      }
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

type VisualMetric = {
  page: string;
  width: number;
  scrollWidth: number;
  clientWidth: number;
  bodyScrollWidth: number;
  contrastViolations: Array<{ text: string; ratio: number; required: number; tag: string }>;
};

async function captureViewports(
  page: Page,
  pageKey: string,
  report: VisualMetric[],
) {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(180);
    await expectNoHorizontalOverflow(page, `${pageKey} ${vp.name}`);
    const contrastViolations = await collectContrastViolations(page);
    report.push({
      page: pageKey,
      width: vp.width,
      scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth),
      clientWidth: vp.width,
      bodyScrollWidth: await page.evaluate(() => document.body.scrollWidth),
      contrastViolations,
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

test.describe('M7.8 R3＋M8.2 社群、週課表、行事曆與模組開關', () => {
  test('完整閉環：社群即時互動、R3 頁面功能與五載具視覺量測', async ({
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
    let adminContext: Awaited<ReturnType<typeof newAuthedContext>> | null = null;

    try {
      // 1) 註冊學校（org_admin）＋建立教師與兩位學生
      const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
        data: {
          orgName: `R3M82 學校 ${stamp}`,
          orgSlug: `e2e-r3m82-${stamp}`.slice(0, 40),
          email: `r3m82-admin-${stamp}@edu.tw`,
          password: 'Password123!',
          displayName: '行政組長',
        },
      });
      expect(register.ok()).toBeTruthy();
      const founder = (await register.json()) as {
        token: string;
        user: { id: string; orgId: string };
      };
      const adminToken = founder.token;
      const orgId = founder.user.orgId;
      orgIdForCleanup = orgId;

      const teacherEmail = `r3m82-teacher-${stamp}@edu.tw`;
      const teacherCreate = await request.post(`${API_BASE}/api/v1/admin/users`, {
        headers: auth(adminToken),
        data: {
          email: teacherEmail,
          displayName: '林老師',
          role: 'teacher',
          password: 'Teacher123!',
        },
      });
      expect(teacherCreate.ok()).toBeTruthy();
      const teacherUser = (await teacherCreate.json()) as { id: string };
      const teacherLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
        data: { email: teacherEmail, password: 'Teacher123!' },
      });
      expect(teacherLogin.ok()).toBeTruthy();
      const teacherToken = ((await teacherLogin.json()) as { token: string }).token;

      const student1Email = `r3m82-stu1-${stamp}@edu.tw`;
      const student2Email = `r3m82-stu2-${stamp}@edu.tw`;
      const studentCreates = [];
      for (const [email, displayName] of [
        [student1Email, '王小明'],
        [student2Email, '陳小美'],
      ] as const) {
        const created = await request.post(`${API_BASE}/api/v1/admin/users`, {
          headers: auth(adminToken),
          data: { email, displayName, role: 'student', password: 'Student123!' },
        });
        expect(created.ok()).toBeTruthy();
        studentCreates.push((await created.json()) as { id: string });
      }
      const student1Login = await request.post(`${API_BASE}/api/v1/auth/login`, {
        data: { email: student1Email, password: 'Student123!' },
      });
      const student1Token = ((await student1Login.json()) as { token: string }).token;

      // 開啟 student_group_start（學生可發起同班討論）
      const flagsRes = await request.patch(`${API_BASE}/api/v1/admin/module-flags`, {
        headers: auth(adminToken),
        data: { defaultModuleFlags: { student_group_start: true } },
      });
      expect(flagsRes.ok()).toBeTruthy();

      // 2) 建課程、入班（自動建群組）
      const courseRes = await request.post(`${API_BASE}/api/v1/courses`, {
        headers: auth(teacherToken),
        data: { name: '高一甲 交流班', subject: '自然科學', gradeBand: '高中', academicTerm: '115上' },
      });
      expect(courseRes.ok()).toBeTruthy();
      const course = (await courseRes.json()) as { id: string; enrollCode: string };
      for (const token of [student1Token]) {
        const enroll = await request.post(`${API_BASE}/api/v1/courses/enroll-by-code`, {
          headers: auth(token),
          data: { enrollCode: course.enrollCode },
        });
        expect(enroll.ok()).toBeTruthy();
      }
      // 第二位學生由教師名冊加入
      const addStudent2 = await request.post(`${API_BASE}/api/v1/courses/${course.id}/members`, {
        headers: auth(teacherToken),
        data: { userId: studentCreates[1]!.id, courseRole: 'student' },
      });
      expect(addStudent2.ok()).toBeTruthy();

      // 3) R3 排課與行事曆種子資料
      const schedule1 = await request.post(`${API_BASE}/api/v1/courses/${course.id}/schedules`, {
        headers: auth(teacherToken),
        data: {
          weekday: 1,
          periodNo: 1,
          startTime: '08:00',
          endTime: '08:50',
          roomLabel: '一般教室A',
          sessionType: 'online',
          sessionTypeLabel: '線上課',
        },
      });
      expect(schedule1.ok()).toBeTruthy();
      const schedule2 = await request.post(`${API_BASE}/api/v1/courses/${course.id}/schedules`, {
        headers: auth(teacherToken),
        data: {
          weekday: 2,
          periodNo: 9,
          startTime: '19:00',
          endTime: '19:50',
          roomLabel: '一般教室B',
          sessionType: 'general',
        },
      });
      expect(schedule2.ok()).toBeTruthy();

      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const tomorrowStart = new Date(tomorrow);
      tomorrowStart.setHours(9, 0, 0, 0);
      const tomorrowEnd = new Date(tomorrow);
      tomorrowEnd.setHours(11, 0, 0, 0);
      const publicEvent = await request.post(`${API_BASE}/api/v1/calendar/events`, {
        headers: auth(adminToken),
        data: {
          title: `校慶運動會 ${stamp}`,
          category: 'activity',
          startAt: tomorrowStart.toISOString(),
          endAt: tomorrowEnd.toISOString(),
          visibility: 'public',
          location: '操場',
        },
      });
      expect(publicEvent.ok()).toBeTruthy();
      const orgEvent = await request.post(`${API_BASE}/api/v1/calendar/events`, {
        headers: auth(adminToken),
        data: {
          title: `校內教師會議 ${stamp}`,
          category: 'meeting',
          startAt: tomorrowStart.toISOString(),
          endAt: tomorrowEnd.toISOString(),
          visibility: 'org',
          location: '會議室',
        },
      });
      expect(orgEvent.ok()).toBeTruthy();

      // 4) 社群種子訊息、公告與附件
      const groupsRes = await request.get(`${API_BASE}/api/v1/community/groups`, {
        headers: auth(teacherToken),
      });
      expect(groupsRes.ok()).toBeTruthy();
      const group = ((await groupsRes.json()) as {
        groups: Array<{ id: string; name: string }>;
      }).groups[0]!;
      expect(group.name).toContain('高一甲 交流班');

      const teacherMsg = await request.post(
        `${API_BASE}/api/v1/community/groups/${group.id}/messages`,
        {
          headers: auth(teacherToken),
          data: { content: '各位同學好，這是本課程的交流群組。', clientMutationId: `seed-${stamp}-1` },
        },
      );
      expect(teacherMsg.ok()).toBeTruthy();
      const studentMsg = await request.post(
        `${API_BASE}/api/v1/community/groups/${group.id}/messages`,
        {
          headers: auth(student1Token),
          data: { content: '老師好，請問作業範圍到第幾頁？', clientMutationId: `seed-${stamp}-2` },
        },
      );
      expect(studentMsg.ok()).toBeTruthy();
      const announcement = await request.post(
        `${API_BASE}/api/v1/community/groups/${group.id}/announcements`,
        {
          headers: auth(teacherToken),
          data: { content: '明天請帶課本與實驗紀錄本。', clientMutationId: `seed-${stamp}-3` },
        },
      );
      expect(announcement.ok()).toBeTruthy();

      // 直接種一筆 ready 附件（模擬 Worker 已完成掃描）
      const attachmentId = randomUUID();
      await db.query('BEGIN');
      try {
        await db.query("SELECT set_config('app.current_org_id', $1, true)", [orgId]);
        await db.query(
          `INSERT INTO community_attachments
             (id, org_id, group_id, uploader_user_id, kind, file_name, mime_type, size_bytes,
              original_key, s3_key, status, scan_result, exif_stripped, expires_at)
           VALUES ($1, $2, $3, $4, 'file', '課程講義.pdf', 'application/pdf', 2048,
              'quarantine/test/lecture.pdf', 'community/test/lecture.pdf', 'ready', 'clamav', false,
              now() + interval '365 days')`,
          [attachmentId, orgId, group.id, teacherUser.id],
        );
        await db.query('COMMIT');
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }

      // 額外建立第二個群組以驗證個人排序
      const secondGroupRes = await request.post(`${API_BASE}/api/v1/community/groups`, {
        headers: auth(teacherToken),
        data: { name: `課後討論 ${stamp}`, memberIds: [studentCreates[0]!.id] },
      });
      expect(secondGroupRes.ok()).toBeTruthy();

      // 5) 教師社群：進入群組、送出訊息、檢查教師控制項與五載具
      teacherContext = await newAuthedContext(browser, teacherToken);
      const teacherPage = teacherContext.page;
      await teacherPage.goto('/teacher/community');
      await expect(teacherPage.getByRole('heading', { name: '交流群組' })).toBeVisible();

      // 群組排序：兩個 sortOrder 皆 0 時仍能交換並寫回連續索引
      await teacherPage.getByRole('button', { name: '將 高一甲 交流班 交流群組 下移' }).click();
      await expect
        .poll(async () => {
          const res = await request.get(`${API_BASE}/api/v1/community/groups`, {
            headers: auth(teacherToken),
          });
          const body = (await res.json()) as { groups: Array<{ prefs: { sortOrder: number } }> };
          return body.groups.map((g) => g.prefs.sortOrder).sort((a, b) => a - b);
        })
        .toEqual([0, 1]);

      await teacherPage.getByRole('button', { name: /高一甲 交流班 交流群組/ }).first().click();
      await expect(teacherPage.getByText('各位同學好，這是本課程的交流群組。').first()).toBeVisible();
      await expect(teacherPage.getByText('明天請帶課本與實驗紀錄本。').first()).toBeVisible();
      const studentArticle = teacherPage
        .locator('article')
        .filter({ hasText: '老師好，請問作業範圍到第幾頁？' });
      await expect(studentArticle.getByRole('button', { name: '置頂此訊息' })).toBeVisible();
      await expect(
        studentArticle.getByRole('button', { name: '移除此訊息（保留稽核紀錄）' }),
      ).toBeVisible();
      await studentArticle.getByRole('button', { name: '置頂此訊息' }).click();
      await expect(
        studentArticle.getByRole('button', { name: '撤銷此訊息的置頂' }),
      ).toBeVisible();
      await studentArticle.getByRole('button', { name: '撤銷此訊息的置頂' }).click();
      await expect(studentArticle.getByRole('button', { name: '置頂此訊息' })).toBeVisible();
      for (const name of [
        '群組立即開課',
        '發布置頂公告',
        '公告模式',
        '延長／設定關閉時間',
        '通訊錄選員建群',
      ]) {
        await expect(teacherPage.getByRole('button', { name }).first()).toBeVisible();
      }
      await teacherPage.getByLabel('輸入群組訊息').fill('E2E 教師即時訊息');
      await teacherPage.getByRole('button', { name: '送出訊息' }).click();
      await expect(teacherPage.getByText('E2E 教師即時訊息').first()).toBeVisible();
      await teacherPage.getByRole('tab', { name: /檔案庫/ }).click();
      await expect(teacherPage.getByText('課程講義.pdf').first()).toBeVisible();
      await teacherPage.getByRole('tab', { name: '即時對話' }).click();
      await captureViewports(teacherPage, 'community-teacher', report);

      // 教師排課：新增排課表單可選到自己的班級
      await teacherPage.goto('/teacher/schedules');
      await expect(teacherPage.getByRole('heading', { name: '我的週課表' })).toBeVisible();
      await teacherPage.getByRole('button', { name: '新增排課' }).click();
      const scheduleDialog = teacherPage.getByRole('dialog');
      await expect(
        scheduleDialog.getByLabel('班級').locator('option', { hasText: '高一甲 交流班' }),
      ).toHaveCount(1);
      await scheduleDialog.getByRole('button', { name: '取消' }).click();

      // 6) 學生社群：無教師控制項、可送訊息、發起同班討論按鈕存在
      studentContext = await newAuthedContext(browser, student1Token);
      const studentPage = studentContext.page;
      await studentPage.goto('/student/community');
      await expect(studentPage.getByRole('heading', { name: '交流群組' })).toBeVisible();
      await expect(
        studentPage.getByRole('button', { name: '發起同班小組討論' }),
      ).toBeVisible();
      await studentPage.getByRole('button', { name: /高一甲 交流班 交流群組/ }).first().click();
      await expect(studentPage.getByText('各位同學好，這是本課程的交流群組。').first()).toBeVisible();
      for (const name of [
        '群組立即開課',
        '發布置頂公告',
        '公告模式',
        '延長／設定關閉時間',
        '通訊錄選員建群',
      ]) {
        await expect(studentPage.getByRole('button', { name })).toHaveCount(0);
      }
      await studentPage.getByLabel('輸入群組訊息').fill('E2E 學生即時訊息');
      await studentPage.getByRole('button', { name: '送出訊息' }).click();
      await expect(studentPage.getByText('E2E 學生即時訊息').first()).toBeVisible();
      await captureViewports(studentPage, 'community-student', report);

      // 7) 學校行政：週課表、行事曆、模組開關
      adminContext = await newAuthedContext(browser, adminToken);
      const adminPage = adminContext.page;

      await adminPage.goto('/school/schedules');
      await expect(adminPage.getByRole('heading', { name: '全校視覺化週課表' })).toBeVisible();
      await expect(adminPage.getByText('高一甲 交流班').first()).toBeVisible();
      await adminPage.getByRole('button', { name: '展開 9–16 節' }).click();
      await expect(adminPage.getByRole('rowheader', { name: /第 16 節/ })).toBeVisible();
      await captureViewports(adminPage, 'school-schedules', report);

      await adminPage.goto('/school/calendar');
      await expect(adminPage.getByRole('heading', { name: '校務行事曆管理' })).toBeVisible();
      await expect(adminPage.getByText(`校慶運動會 ${stamp}`).first()).toBeVisible();
      const calendarOverflow = await adminPage.evaluate((title) => {
        const buttons = Array.from(document.querySelectorAll('button')).filter((button) =>
          (button.textContent ?? '').includes(title),
        );
        return buttons.map((button) => {
          const cell = button.closest('li')?.parentElement?.parentElement;
          if (!cell) return { ok: false };
          const buttonRect = button.getBoundingClientRect();
          const cellRect = cell.getBoundingClientRect();
          return {
            ok:
              buttonRect.left >= cellRect.left - 1 &&
              buttonRect.right <= cellRect.right + 1,
          };
        });
      }, `校慶運動會 ${stamp}`);
      expect(calendarOverflow.length).toBeGreaterThan(0);
      expect(calendarOverflow.every((entry) => entry.ok)).toBe(true);
      await adminPage.getByRole('button', { name: '同步到手機日曆' }).click();
      await expect(adminPage.getByRole('heading', { name: '同步到手機日曆' })).toBeVisible();
      await expect(adminPage.getByRole('button', { name: '複製 iPhone 訂閱網址' })).toBeVisible();
      await expect(adminPage.getByRole('button', { name: '下載校內 .ics' })).toBeVisible();
      await adminPage.getByRole('button', { name: '關閉', exact: true }).last().click();
      await captureViewports(adminPage, 'school-calendar', report);

      await adminPage.goto('/school/module-flags');
      await expect(adminPage.getByRole('heading', { name: '學習模組開關' })).toBeVisible();
      await expect(adminPage.getByRole('switch', { name: /學生發起同班小組討論/ })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(adminPage.getByRole('switch', { name: /學習交流社群/ })).toBeVisible();
      await expect(adminPage.getByRole('button', { name: /一鍵套用高中職預設/ })).toBeVisible();
      await expect(adminPage.getByText('繼承全校預設')).toHaveCount(0);
      await captureViewports(adminPage, 'school-module-flags', report);

      // 寫出視覺量測 JSON 供 M4 審查與進度文件引用
      writeFileSync(
        join(SCREENSHOT_DIR, 'visual-metrics.json'),
        JSON.stringify(report, null, 2),
      );
      console.log('M78R3_M82_VISUAL_METRICS ' + JSON.stringify(report));

      expect(report).toHaveLength(25);
      expect(
        report.filter(
          (entry) =>
            entry.scrollWidth > entry.clientWidth + 1 ||
            entry.bodyScrollWidth > entry.clientWidth + 1,
        ),
      ).toEqual([]);
      expect(report.filter((entry) => entry.contrastViolations.length > 0)).toEqual([]);
    } finally {
      if (teacherContext) await teacherContext.context.close();
      if (studentContext) await studentContext.context.close();
      if (adminContext) await adminContext.context.close();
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
