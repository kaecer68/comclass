import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

const VIEWPORTS = [
  { name: '1180', width: 1180, height: 820 },
  { name: '390', width: 390, height: 844 },
  { name: '1440', width: 1440, height: 900 },
];

const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/m85a-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const S3_ENDPOINT = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:3900';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

const FORBIDDEN_UI = /Rubric|ClamAV|M8A|M8\.5|不可否認|peer_review/i;

const rubricSnapshot = {
  showScoreToStudents: true,
  criteria: [
    {
      id: 'criterion-understanding',
      title: '理解與探究',
      levels: [
        { key: 'excellent', label: '優良', score: 4, description: '能完整說明核心概念並主動提出延伸問題。' },
        { key: 'proficient', label: '精熟', score: 3, description: '能正確說明核心概念並完成探究。' },
        { key: 'basic', label: '基礎', score: 2, description: '能大致說明核心概念，仍需引導。' },
        { key: 'needs_improvement', label: '待加強', score: 1, description: '核心概念理解不足，需要重新說明。' },
      ],
    },
    {
      id: 'criterion-application',
      title: '實作與表達',
      levels: [
        { key: 'excellent', label: '優良', score: 4, description: '作品精確完成任務且表達清楚。' },
        { key: 'proficient', label: '精熟', score: 3, description: '作品正確完成任務且表達完整。' },
        { key: 'basic', label: '基礎', score: 2, description: '作品大致完成任務，細節待補強。' },
        { key: 'needs_improvement', label: '待加強', score: 1, description: '作品未完成主要任務。' },
      ],
    },
  ],
};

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

type VisualMetric = {
  page: string;
  width: number;
  scrollWidth: number;
  clientWidth: number;
  bodyScrollWidth: number;
  contrastViolations: Array<{ text: string; ratio: number; required: number; tag: string }>;
};

async function captureViewports(page: Page, pageKey: string, report: VisualMetric[]) {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(200);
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

test.describe('M8.5-A 作業、評分規準、雙盲互評與成績冊', () => {
  test('完整閉環：跨班分組、旋轉紅圈、退回重交、成績冊稽核、匿名互評與隱私投影', async ({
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
      // 1) 註冊學校、建立教師／學生／家長
      const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
        data: {
          orgName: `M85A 學校 ${stamp}`,
          orgSlug: `e2e-m85a-${stamp}`.slice(0, 40),
          email: `m85a-admin-${stamp}@edu.tw`,
          password: 'Password123!',
          displayName: '行政組長',
        },
      });
      expect(register.ok()).toBeTruthy();
      const founder = (await register.json()) as { token: string; user: { id: string; orgId: string } };
      const adminToken = founder.token;
      const orgId = founder.user.orgId;
      orgIdForCleanup = orgId;

      const teacherEmail = `m85a-teacher-${stamp}@edu.tw`;
      const teacherCreate = await request.post(`${API_BASE}/api/v1/admin/users`, {
        headers: auth(adminToken),
        data: { email: teacherEmail, displayName: '林老師', role: 'teacher', password: 'Teacher123!' },
      });
      expect(teacherCreate.ok()).toBeTruthy();
      const teacherUser = (await teacherCreate.json()) as { id: string };
      const teacherLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
        data: { email: teacherEmail, password: 'Teacher123!' },
      });
      const teacherToken = ((await teacherLogin.json()) as { token: string }).token;

      const studentUsers: Array<{ id: string; email: string; token: string }> = [];
      for (let index = 1; index <= 5; index += 1) {
        const email = `m85a-stu${index}-${stamp}@edu.tw`;
        const created = await request.post(`${API_BASE}/api/v1/admin/users`, {
          headers: auth(adminToken),
          data: { email, displayName: `學生${index}`, role: 'student', password: 'Student123!' },
        });
        expect(created.ok()).toBeTruthy();
        const user = (await created.json()) as { id: string };
        const login = await request.post(`${API_BASE}/api/v1/auth/login`, {
          data: { email, password: 'Student123!' },
        });
        studentUsers.push({ id: user.id, email, token: ((await login.json()) as { token: string }).token });
      }
      const parentEmail = `m85a-parent-${stamp}@edu.tw`;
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
            portfolio_draft: true,
            parent_digest: true,
            peer_review: true,
            ai_tutor: true,
          },
        },
      });
      expect(flagsRes.ok()).toBeTruthy();

      // 2) 兩個班級：高一甲（學生1、2、4）、高一乙（學生3）
      const course1Res = await request.post(`${API_BASE}/api/v1/courses`, {
        headers: auth(teacherToken),
        data: { name: `高一甲 ${stamp}`, subject: '自然', gradeBand: '高中', academicTerm: '115上' },
      });
      expect(course1Res.ok()).toBeTruthy();
      const course1 = (await course1Res.json()) as { id: string; enrollCode: string };
      const course2Res = await request.post(`${API_BASE}/api/v1/courses`, {
        headers: auth(teacherToken),
        data: { name: `高一乙 ${stamp}`, subject: '自然', gradeBand: '高中', academicTerm: '115上' },
      });
      expect(course2Res.ok()).toBeTruthy();
      const course2 = (await course2Res.json()) as { id: string; enrollCode: string };

      for (const student of studentUsers.slice(0, 2)) {
        const enroll = await request.post(`${API_BASE}/api/v1/courses/enroll-by-code`, {
          headers: auth(student.token),
          data: { enrollCode: course1.enrollCode },
        });
        expect(enroll.ok()).toBeTruthy();
      }
      for (const [courseId, userId] of [
        [course1.id, studentUsers[3]!.id],
        [course1.id, studentUsers[4]!.id],
        [course2.id, studentUsers[2]!.id],
      ] as const) {
        const add = await request.post(`${API_BASE}/api/v1/courses/${courseId}/members`, {
          headers: auth(teacherToken),
          data: { userId, courseRole: 'student' },
        });
        expect(add.ok()).toBeTruthy();
      }
      await dbWithOrg(orgId, async () => {
        await db.query(
          `INSERT INTO parent_student_links (org_id, parent_user_id, student_user_id, status, approved_by, approved_at)
           VALUES ($1, $2, $3, 'approved', $4, now())`,
          [orgId, parentUser.id, studentUsers[0]!.id, teacherUser.id],
        );
      });

      // 3) 跨班分組作業（含同儕互評）
      const dueAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
      const assignmentRes = await request.post(`${API_BASE}/api/v1/assignments`, {
        headers: auth(teacherToken),
        data: {
          title: `跨班探究報告 ${stamp}`,
          courseIds: [course1.id, course2.id],
          dueAt,
          description: '請完成跨班分組探究報告。',
          submissionMode: 'group',
          groupsByCourse: {
            [course1.id]: [
              {
                name: '合作組',
                memberIds: [studentUsers[0]!.id, studentUsers[1]!.id],
                representativeId: studentUsers[0]!.id,
              },
              {
                name: '第二組',
                memberIds: [studentUsers[4]!.id],
                representativeId: studentUsers[4]!.id,
              },
            ],
            [course2.id]: [
              { name: '乙組', memberIds: [studentUsers[2]!.id], representativeId: studentUsers[2]!.id },
            ],
          },
          gradingMode: 'four_level',
          maxScore: 30,
          rubricSnapshot,
          showRubricToStudents: true,
          peerReviewEnabled: true,
          peerReviewCount: 1,
        },
      });
      expect(assignmentRes.ok()).toBeTruthy();
      const assignment = (await assignmentRes.json()) as {
        id: string;
        distributions: Array<{ id: string; courseId: string }>;
      };
      const dist1 = assignment.distributions.find((d) => d.courseId === course1.id)!;
      const dist2 = assignment.distributions.find((d) => d.courseId === course2.id)!;
      const detail1Res = await request.get(`${API_BASE}/api/v1/teacher/distributions/${dist1.id}`, {
        headers: auth(teacherToken),
      });
      const detail1 = (await detail1Res.json()) as {
        groups: Array<{ id: string; memberIds: string[] }>;
      };
      const detail2Res = await request.get(`${API_BASE}/api/v1/teacher/distributions/${dist2.id}`, {
        headers: auth(teacherToken),
      });
      const detail2 = (await detail2Res.json()) as {
        groups: Array<{ id: string; memberIds: string[] }>;
      };
      const group1Id = detail1.groups.find((g) => g.memberIds.includes(studentUsers[0]!.id))!.id;
      const group3Id = detail1.groups.find((g) => g.memberIds.includes(studentUsers[4]!.id))!.id;
      const group2Id = detail2.groups[0]!.id;

      // 4) 直接種入兩組已掃描完成的繳交版本（模擬 Worker 已完成安全檢查）
      const submission1Id = randomUUID();
      const version1Id = randomUUID();
      const submission2Id = randomUUID();
      const version2Id = randomUUID();
      const submission3Id = randomUUID();
      const version3Id = randomUUID();
      await dbWithOrg(orgId, async () => {
        await db.query(
          `INSERT INTO submissions (id, org_id, distribution_id, group_id, current_version_no, status, is_late, submitted_at, updated_at)
           VALUES ($1, $2, $3, $4, 1, 'submitted', false, now(), now())`,
          [submission1Id, orgId, dist1.id, group1Id],
        );
        await db.query(
          `INSERT INTO submission_versions
             (id, org_id, submission_id, version_no, uploaded_by, file_name, mime_type, file_size_bytes,
              original_key, s3_key, content_sha256, scan_status, scan_result, scanned_at, exif_stripped,
              rotation_deg, annotations)
           VALUES ($1, $2, $3, 1, $4, '手寫紀錄.png', 'image/png', 1024, NULL, $5, $6, 'ready', 'clamav', now(), true, 0, '[]'::jsonb)`,
          [version1Id, orgId, submission1Id, studentUsers[0]!.id, `assignments/${orgId}/${version1Id}`, 'b'.repeat(64)],
        );
        await db.query(
          `UPDATE grade_entries SET submission_id = $1
           WHERE distribution_id = $2 AND student_id = ANY($3::uuid[])`,
          [submission1Id, dist1.id, [studentUsers[0]!.id, studentUsers[1]!.id]],
        );
        await db.query(
          `INSERT INTO submissions (id, org_id, distribution_id, group_id, current_version_no, status, is_late, submitted_at, updated_at)
           VALUES ($1, $2, $3, $4, 1, 'submitted', false, now(), now())`,
          [submission2Id, orgId, dist2.id, group2Id],
        );
        await db.query(
          `INSERT INTO submission_versions
             (id, org_id, submission_id, version_no, uploaded_by, file_name, mime_type, file_size_bytes,
              original_key, s3_key, content_sha256, scan_status, scan_result, scanned_at, exif_stripped,
              rotation_deg, annotations)
           VALUES ($1, $2, $3, 1, $4, '乙組作品.pdf', 'application/pdf', 1024, NULL, $5, $6, 'ready', 'clamav', now(), true, 0, '[]'::jsonb)`,
          [version2Id, orgId, submission2Id, studentUsers[2]!.id, `assignments/${orgId}/${version2Id}`, 'c'.repeat(64)],
        );
        await db.query(
          `UPDATE grade_entries SET submission_id = $1
           WHERE distribution_id = $2 AND student_id = $3`,
          [submission2Id, dist2.id, studentUsers[2]!.id],
        );
        await db.query(
          `INSERT INTO submissions (id, org_id, distribution_id, group_id, current_version_no, status, is_late, submitted_at, updated_at)
           VALUES ($1, $2, $3, $4, 1, 'submitted', false, now(), now())`,
          [submission3Id, orgId, dist1.id, group3Id],
        );
        await db.query(
          `INSERT INTO submission_versions
             (id, org_id, submission_id, version_no, uploaded_by, file_name, mime_type, file_size_bytes,
              original_key, s3_key, content_sha256, scan_status, scan_result, scanned_at, exif_stripped,
              rotation_deg, annotations)
           VALUES ($1, $2, $3, 1, $4, '第二組作品.pdf', 'application/pdf', 1024, NULL, $5, $6, 'ready', 'clamav', now(), true, 0, '[]'::jsonb)`,
          [version3Id, orgId, submission3Id, studentUsers[4]!.id, `assignments/${orgId}/${version3Id}`, 'e'.repeat(64)],
        );
        await db.query(
          `UPDATE grade_entries SET submission_id = $1
           WHERE distribution_id = $2 AND student_id = $3`,
          [submission3Id, dist1.id, studentUsers[4]!.id],
        );
      });

      // 5) 教師端：列表、旋轉紅圈、退回訂正、成績冊、互評配對
      teacherContext = await newAuthedContext(browser, teacherToken);
      const teacherPage = teacherContext.page;
      await teacherPage.goto('/teacher/assignments');
      await expect(teacherPage.getByRole('heading', { name: '作業與評量' })).toBeVisible();
      await teacherPage.getByRole('button', { name: new RegExp(`跨班探究報告 ${stamp}`) }).click();
      await expect(teacherPage.getByRole('group', { name: '批改狀態篩選' })).toBeVisible();
      await expect(teacherPage.locator('.preview-sheet')).toBeVisible();
      await expect(teacherPage.getByText('檔案已安全上傳 ✓').first()).toBeVisible();
      await teacherPage.getByRole('button', { name: '向右旋轉 90 度' }).click();
      await expect(teacherPage.locator('.preview-sheet')).toHaveAttribute('style', /rotate\(90deg\)/);
      await teacherPage.getByRole('button', { name: '簡易標記' }).click();
      await expect(teacherPage.locator('.preview-stage')).toHaveAttribute('data-annotating', 'true');
      await teacherPage.getByRole('button', { name: '在紙張中央新增標記' }).click();
      await teacherPage.getByPlaceholder('例：單位請補上 m/s²').fill('請補上單位');
      await teacherPage.getByRole('button', { name: '儲存標記', exact: true }).click();
      await expect(teacherPage.locator('.annotation-pin').first()).toBeVisible();
      await teacherPage.getByRole('button', { name: '儲存標記與旋轉' }).click();
      const pinBefore = await teacherPage.evaluate(() => {
        const sheet = document.querySelector('.preview-sheet');
        const pin = document.querySelector('.annotation-pin') as HTMLElement | null;
        return {
          inside: Boolean(sheet && pin && sheet.contains(pin)),
          left: pin?.style.left ?? '',
          top: pin?.style.top ?? '',
        };
      });
      expect(pinBefore.inside).toBe(true);
      expect(pinBefore.left).toMatch(/^[\d.]+%$/);
      expect(pinBefore.top).toMatch(/^[\d.]+%$/);
      await teacherPage.getByRole('button', { name: '向右旋轉 90 度' }).click();
      const pinAfter = await teacherPage.evaluate(() => {
        const sheet = document.querySelector('.preview-sheet');
        const pin = document.querySelector('.annotation-pin') as HTMLElement | null;
        return {
          inside: Boolean(sheet && pin && sheet.contains(pin)),
          left: pin?.style.left ?? '',
          top: pin?.style.top ?? '',
        };
      });
      expect(pinAfter.inside).toBe(true);
      expect(pinAfter.left).toBe(pinBefore.left);
      expect(pinAfter.top).toBe(pinBefore.top);
      await captureViewports(teacherPage, 'teacher-assignments', report);

      // 互評配對
      await teacherPage.getByRole('tab', { name: '同儕互評監控' }).click();
      const [allocateResponse] = await Promise.all([
        teacherPage.waitForResponse(
          (response) =>
            response.url().includes(`/teacher/distributions/${dist1.id}/peer-reviews/allocate`) &&
            response.request().method() === 'POST',
        ),
        teacherPage.getByRole('button', { name: '開始配對互評' }).click(),
      ]);
      if (!allocateResponse.ok()) {
        console.log('ALLOC_FAIL', allocateResponse.status(), await allocateResponse.text());
      }
      expect(allocateResponse.ok()).toBeTruthy();
      await expect(teacherPage.getByText(/有效作品少於 5 份/)).toBeVisible();

      // 回到批改工作台並退回訂正
      await teacherPage.getByRole('tab', { name: '批改工作台' }).click();
      // 退回訂正
      await teacherPage.getByRole('button', { name: '退回訂正' }).click();
      const returnDialog = teacherPage.getByRole('dialog');
      await returnDialog.locator('#return-reason').fill('請補上結論');
      await returnDialog.getByRole('button', { name: '退回訂正' }).click();
      await expect(teacherPage.getByRole('button', { name: /已退回（/ })).toBeVisible();

      // 成績冊：未交生與事後修改分數
      await teacherPage.getByRole('tab', { name: '平時成績冊' }).click();
      await expect(teacherPage.getByText('未交').first()).toBeVisible();
      await teacherPage.getByRole('button', { name: /修改分數：學生1/ }).click();
      const overrideDialog = teacherPage.getByRole('dialog');
      await overrideDialog.locator('#override-score').fill('28');
      await overrideDialog.locator('#override-reason').fill('重新核對後修正');
      await overrideDialog.getByRole('button', { name: '儲存修改' }).click();
      await expect(teacherPage.getByText('28 / 30').first()).toBeVisible();
      await expect(teacherPage.getByText(/修改者：林老師/).first()).toBeVisible();

      // 6) 學生端：退回原因、匿名互評、訂正重交、發布前隱私
      studentContext = await newAuthedContext(browser, studentUsers[0]!.token);
      const studentPage = studentContext.page;
      await studentPage.goto('/student/assignments');
      await expect(studentPage.getByRole('heading', { name: '我的作業' })).toBeVisible();
      await studentPage.getByRole('link', { name: new RegExp(`跨班探究報告 ${stamp}`) }).click();
      await expect(studentPage.getByRole('heading', { name: `跨班探究報告 ${stamp}` })).toBeVisible();
      await expect(studentPage.getByText('請補上結論').first()).toBeVisible();
      await expect(studentPage.getByText('檔案已安全上傳 ✓').first()).toBeVisible();
      await expect(studentPage.getByText(/雙盲同儕互評｜作品 #/).first()).toBeVisible();
      await studentPage.getByRole('button', { name: '檢視匿名作品' }).first().click();
      await expect(studentPage.getByRole('link', { name: '開啟匿名作品（PDF）' }).first()).toBeVisible();
      await expect(studentPage.getByText('學生3')).toHaveCount(0);
      await expect(studentPage.getByText('老師已發布回饋')).toHaveCount(0);
      await expect(studentPage.locator('.annotation-pin')).toHaveCount(0);
      const studentTextBefore = await studentPage.locator('body').innerText();
      expect(studentTextBefore).not.toMatch(FORBIDDEN_UI);
      expect(studentTextBefore).not.toContain('aiPregradeDraft');
      await captureViewports(studentPage, 'student-assignments', report);

      // 學生 UI 訂正上傳（攔截 S3 PUT，之後模擬 Worker 掃描完成）
      await studentPage.route(`${S3_ENDPOINT}/**`, async (route) => {
        await route.fulfill({ status: 200, body: '' });
      });
      await studentPage
        .locator('input[aria-label="選擇繳交檔案"]')
        .setInputFiles({
          name: '訂正版.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\n%test\n'),
        });
      await expect(studentPage.getByText('檔案安全檢查中')).toBeVisible();
      await expect
        .poll(async () => {
          return dbWithOrg(orgId, async () => {
            const res = await db.query(
              `SELECT id FROM submission_versions WHERE submission_id = $1 ORDER BY version_no DESC LIMIT 1`,
              [submission1Id],
            );
            return res.rows.length > 0 ? (res.rows[0]!.id as string) : '';
          });
        })
        .not.toBe(version1Id);
      const latestVersion = await dbWithOrg(orgId, async () => {
        const res = await db.query(
          `SELECT id FROM submission_versions WHERE submission_id = $1 ORDER BY version_no DESC LIMIT 1`,
          [submission1Id],
        );
        return res.rows[0]!.id as string;
      });
      await dbWithOrg(orgId, async () => {
        await db.query(
          `UPDATE submission_versions SET scan_status = 'ready', s3_key = $1, content_sha256 = $2, scanned_at = now()
           WHERE id = $3`,
          [`assignments/${orgId}/${latestVersion}`, 'd'.repeat(64), latestVersion],
        );
        await db.query(
          `UPDATE submissions SET status = 'submitted', current_version_no = 2, return_reason = NULL, returned_at = NULL, updated_at = now()
           WHERE id = $1`,
          [submission1Id],
        );
        await db.query(
          `UPDATE grade_entries SET grading_status = 'ungraded', base_score = NULL, final_score = NULL,
             rubric_selections = '{}'::jsonb, teacher_comment = '', updated_at = now()
           WHERE distribution_id = $1 AND student_id = ANY($2::uuid[])`,
          [dist1.id, [studentUsers[0]!.id, studentUsers[1]!.id]],
        );
      });
      await expect(studentPage.getByText('檔案已安全上傳 ✓').first()).toBeVisible({ timeout: 15_000 });
      await studentPage.reload();
      await expect(studentPage.getByText('老師已發布回饋')).toHaveCount(0);

      // 教師以 API 儲存草稿後統一發布
      const saveDraft = await request.post(`${API_BASE}/api/v1/teacher/distributions/${dist1.id}/grades/draft`, {
        headers: auth(teacherToken),
        data: {
          distributionId: dist1.id,
          targetType: 'group',
          targetId: group1Id,
          rubricSelections: {
            'criterion-understanding': { levelKey: 'proficient', score: 3 },
            'criterion-application': { levelKey: 'proficient', score: 3 },
          },
          baseScore: 27,
          teacherComment: '訂正後很棒',
          memberAdjustments: {},
        },
      });
      expect(saveDraft.ok()).toBeTruthy();
      const publish = await request.post(`${API_BASE}/api/v1/teacher/distributions/${dist1.id}/publish-grades`, {
        headers: auth(teacherToken),
      });
      expect(publish.ok()).toBeTruthy();
      await studentPage.reload();
      await expect(studentPage.getByText('老師已發布回饋')).toBeVisible();
      await expect(studentPage.getByText('訂正後很棒').first()).toBeVisible();
      const studentTextAfter = await studentPage.locator('body').innerText();
      expect(studentTextAfter).not.toMatch(FORBIDDEN_UI);
      expect(studentTextAfter).not.toContain('aiPregradeDraft');

      // 7) 家長端：僅已發布成績與評語，無工程字眼
      parentContext = await newAuthedContext(browser, parentToken);
      const parentPage = parentContext.page;
      await parentPage.goto('/parent/reports');
      await expect(parentPage.getByRole('heading', { name: '學習報告' })).toBeVisible();
      await expect(parentPage.getByRole('heading', { name: '孩子作業與評量進度' })).toBeVisible();
      await expect(parentPage.getByText(`跨班探究報告 ${stamp}`).first()).toBeVisible();
      await expect(parentPage.getByText(/老師評語：訂正後很棒/).first()).toBeVisible();
      await expect(parentPage.getByText('精熟').first()).toBeVisible();
      const parentText = await parentPage.locator('body').innerText();
      expect(parentText).not.toMatch(FORBIDDEN_UI);
      expect(parentText).not.toContain('aiPregradeDraft');
      await captureViewports(parentPage, 'parent-reports', report);

      writeFileSync(join(SCREENSHOT_DIR, 'visual-metrics.json'), JSON.stringify(report, null, 2));
      console.log('M85A_VISUAL_METRICS ' + JSON.stringify(report));
      expect(report).toHaveLength(9);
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
