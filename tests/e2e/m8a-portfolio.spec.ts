import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '680', width: 680, height: 900 },
  { name: '820', width: 820, height: 1000 },
  { name: '1180', width: 1180, height: 900 },
  { name: '1440', width: 1440, height: 900 },
];

const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/m8a-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const EVALUATIVE_TERMS = [
  '依賴',
  '沉迷',
  '成癮',
  '偷懶',
  '不用功',
  '優秀',
  '糟糕',
  '排名',
  '倒數',
  '落後',
  '笨',
  '懶惰',
] as const;

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

async function newAuthedContext(
  browser: Browser,
  token: string,
  viewport = { width: 1180, height: 900 },
) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript((value) => {
    sessionStorage.setItem('comclass.token', value);
  }, token);
  const page = await context.newPage();
  return { context, page };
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

function expectNoEvaluativeTerms(text: string, label: string) {
  for (const term of EVALUATIVE_TERMS) {
    expect(text, `${label} 不得出現評價性詞彙「${term}」`).not.toContain(term);
  }
}

async function seedDraftArtifact(
  client: Client,
  input: {
    orgId: string;
    sessionId: string;
    courseId: string;
    studentUserId: string;
    artifactType: 'portfolio_draft' | 'rubric_assessment' | 'parent_report';
    content: Record<string, unknown>;
    transparency: Record<string, unknown> | null;
  },
) {
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.current_org_id', $1, true)", [input.orgId]);
    await client.query(
      `INSERT INTO ai_artifacts
         (org_id, session_id, course_id, student_user_id, artifact_type, status,
          content_json, transparency_json, transparency_hidden, generation_mode, model, prompt_version)
       VALUES ($1, $2, $3, $4, $5, 'draft', $6::jsonb, $7::jsonb, false, 'template_fallback', NULL, 'm8a-v1')`,
      [
        input.orgId,
        input.sessionId,
        input.courseId,
        input.studentUserId,
        input.artifactType,
        JSON.stringify(input.content),
        input.transparency ? JSON.stringify(input.transparency) : null,
      ],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

test.describe('M8A 學習歷程審核、家長報告、學生歷程與學校治理', () => {
  test('完整閉環：未核准 0 洩漏、教師核准發布、家長與學生可見、隱藏透明度、旗標關閉與五載具驗收', async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const prefix = `M8A-${stamp}`;

    // 1) 註冊教師 org：預設兩個旗標為 false
    const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
      data: {
        orgName: `M8A 學校 ${stamp}`,
        orgSlug: `e2e-m8a-${stamp}`.slice(0, 40),
        email: `m8a-teacher-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: 'M8A 教師',
      },
    });
    expect(register.ok()).toBeTruthy();
    const founder = (await register.json()) as {
      token: string;
      user: { id: string; orgId: string };
    };
    const teacherToken = founder.token;
    const orgId = founder.user.orgId;

    const initialFlagsResponse = await request.get(`${API_BASE}/api/v1/admin/module-flags`, {
      headers: auth(teacherToken),
    });
    expect(initialFlagsResponse.ok()).toBeTruthy();
    const initialFlags = (await initialFlagsResponse.json()) as {
      defaultModuleFlags: { portfolio_draft: boolean; parent_digest: boolean };
    };
    expect(initialFlags.defaultModuleFlags.portfolio_draft).toBe(false);
    expect(initialFlags.defaultModuleFlags.parent_digest).toBe(false);

    const enableFlags = await request.patch(`${API_BASE}/api/v1/admin/module-flags`, {
      headers: auth(teacherToken),
      data: { defaultModuleFlags: { portfolio_draft: true, parent_digest: true } },
    });
    expect(enableFlags.ok()).toBeTruthy();

    // 2) 建班級、教案、課堂（live -> end）
    const courseResponse = await request.post(`${API_BASE}/api/v1/courses`, {
      headers: auth(teacherToken),
      data: { name: '一年甲班', subject: '自然科學', gradeBand: '國中', academicTerm: '115上' },
    });
    expect(courseResponse.ok()).toBeTruthy();
    const course = (await courseResponse.json()) as { id: string };

    const lessonTitle = `${prefix} 潮間帶觀察`;
    const lessonResponse = await request.post(`${API_BASE}/api/v1/lessons`, {
      headers: auth(teacherToken),
      data: {
        title: lessonTitle,
        subject: '自然科學',
        gradeBand: '國中',
        visibility: 'private',
        contentLicense: 'cc_by',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: 'b1',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '潮間帶導入',
              curriculumCodes: [],
              payload: { slides: [{ id: 'sl1', title: '觀察', markdown: '課堂觀察活動。' }] },
            },
          ],
        },
      },
    });
    expect(lessonResponse.ok()).toBeTruthy();
    const lesson = (await lessonResponse.json()) as { id: string };

    const sessionResponse = await request.post(`${API_BASE}/api/v1/sessions`, {
      headers: auth(teacherToken),
      data: { lessonId: lesson.id, courseId: course.id, startMode: 'live' },
    });
    expect(sessionResponse.ok()).toBeTruthy();
    const session = (await sessionResponse.json()) as { sessionId: string };
    const sessionId = session.sessionId;

    const endResponse = await request.post(`${API_BASE}/api/v1/sessions/${sessionId}/end`, {
      headers: auth(teacherToken),
    });
    expect(endResponse.ok()).toBeTruthy();

    // 3) 建立兩位學生、家長並核准親子連結
    const student1Create = await request.post(`${API_BASE}/api/v1/admin/users`, {
      headers: auth(teacherToken),
      data: {
        email: `m8a-stu1-${stamp}@edu.tw`,
        displayName: '王小明',
        role: 'student',
        password: 'Student123!',
      },
    });
    expect(student1Create.ok()).toBeTruthy();
    const student1 = (await student1Create.json()) as { id: string };

    const student2Create = await request.post(`${API_BASE}/api/v1/admin/users`, {
      headers: auth(teacherToken),
      data: {
        email: `m8a-stu2-${stamp}@edu.tw`,
        displayName: '陳小美',
        role: 'student',
        password: 'Student123!',
      },
    });
    expect(student2Create.ok()).toBeTruthy();
    const student2 = (await student2Create.json()) as { id: string };

    const parentEmail = `m8a-parent-${stamp}@edu.tw`;
    const parentCreate = await request.post(`${API_BASE}/api/v1/admin/users`, {
      headers: auth(teacherToken),
      data: {
        email: parentEmail,
        displayName: '王媽媽',
        role: 'parent',
        password: 'Parent123!',
      },
    });
    expect(parentCreate.ok()).toBeTruthy();

    const student1Login = await request.post(`${API_BASE}/api/v1/auth/login`, {
      data: { email: `m8a-stu1-${stamp}@edu.tw`, password: 'Student123!' },
    });
    expect(student1Login.ok()).toBeTruthy();
    const student1Token = ((await student1Login.json()) as { token: string }).token;

    const parentLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
      data: { email: parentEmail, password: 'Parent123!' },
    });
    expect(parentLogin.ok()).toBeTruthy();
    const parentToken = ((await parentLogin.json()) as { token: string }).token;

    await request.post(`${API_BASE}/api/v1/parent-links`, {
      headers: auth(parentToken),
      data: { studentEmail: `m8a-stu1-${stamp}@edu.tw` },
    });
    await request.post(`${API_BASE}/api/v1/parent-links`, {
      headers: auth(parentToken),
      data: { studentEmail: `m8a-stu2-${stamp}@edu.tw` },
    });
    const linksResponse = await request.get(`${API_BASE}/api/v1/parent-links`, {
      headers: auth(teacherToken),
    });
    expect(linksResponse.ok()).toBeTruthy();
    const links = (await linksResponse.json()) as Array<{ id: string }>;
    for (const link of links) {
      const approve = await request.patch(`${API_BASE}/api/v1/parent-links/${link.id}`, {
        headers: auth(teacherToken),
        data: { status: 'approved' },
      });
      expect(approve.ok()).toBeTruthy();
    }

    // 4) 以 SQL 播種三類 draft（status='draft' 且核准／發布欄為 NULL；交易內設租戶）
    const transparency = {
      policyVersion: 'transparency-v1',
      aiDialogueCount: 3,
      guidedCount: 2,
      selfRevisionCount: 1,
      explanations: {
        dialogue: '本堂課與 AI 助教對話 3 次。',
        guided: '其中有 2 次由 AI 引導思考步驟。',
        revision: '你自主修改答案 1 次。',
      },
    };
    const student1Portfolio = {
      version: 1,
      title: `${prefix} 王小明學習歷程`,
      lessonTitle,
      subject: '自然科學',
      gradeBand: '國中',
      curriculumCodes: ['INa-IV-1'],
      summary: `${prefix} 課堂摘要：觀察潮間帶生物`,
      inquiryTopics: [`${prefix} 探究潮汐`],
      representativeWorks: [
        {
          kind: 'quiz',
          blockId: 'b1',
          title: `${prefix} 隨堂檢核`,
          excerpt: '說明退潮時生物的位置',
          assetId: null,
        },
      ],
      sharedClassWorks: [
        {
          kind: 'whiteboard_export',
          assetId: '01940000-0000-7000-8000-0000000000a1',
          title: `${prefix} 全班白板`,
          caption: '課堂共用觀察筆記',
        },
      ],
      reflectionExcerpts: [`${prefix} 反思：我觀察到寄居蟹換殼`],
      makeupCompletion: [],
    };
    const student1Rubric = {
      version: 1,
      criteria: [
        {
          code: null,
          label: `${prefix} 觀察規準`,
          evidence: '記錄三種生物的位置與特徵',
          descriptiveLevel: 'developing',
        },
      ],
      summary: `${prefix} 規準摘要`,
    };
    const student1Parent = {
      version: 1,
      childDisplayName: '王小明',
      periodLabel: '12/15 課堂',
      weekTheme: `${prefix} 本週主題`,
      inquiryTopics: [`${prefix} 探究主題`],
      representativeWorks: [
        {
          kind: 'whiteboard_export',
          title: `${prefix} 課堂共用白板`,
          excerpt: '課堂共同整理的觀察筆記',
          assetId: null,
        },
      ],
      growthHighlights: [`${prefix} 進步亮點`],
      transparency,
    };
    const student2Parent = {
      version: 1,
      childDisplayName: '陳小美',
      periodLabel: '12/15 課堂',
      weekTheme: `${prefix} 小美主題`,
      inquiryTopics: [`${prefix} 小美探究`],
      representativeWorks: [],
      growthHighlights: [`${prefix} 小美亮點`],
      transparency,
    };
    const student2Portfolio = {
      ...student1Portfolio,
      title: `${prefix} 陳小美學習歷程`,
    };
    const student2Rubric = {
      ...student1Rubric,
      summary: `${prefix} 小美規準摘要`,
    };

    const db = new Client({ connectionString: DATABASE_URL });
    await db.connect();
    await seedDraftArtifact(db, {
      orgId,
      sessionId,
      courseId: course.id,
      studentUserId: student1.id,
      artifactType: 'portfolio_draft',
      content: student1Portfolio,
      transparency: null,
    });
    await seedDraftArtifact(db, {
      orgId,
      sessionId,
      courseId: course.id,
      studentUserId: student1.id,
      artifactType: 'rubric_assessment',
      content: student1Rubric,
      transparency: null,
    });
    await seedDraftArtifact(db, {
      orgId,
      sessionId,
      courseId: course.id,
      studentUserId: student1.id,
      artifactType: 'parent_report',
      content: student1Parent,
      transparency,
    });
    await seedDraftArtifact(db, {
      orgId,
      sessionId,
      courseId: course.id,
      studentUserId: student2.id,
      artifactType: 'portfolio_draft',
      content: student2Portfolio,
      transparency: null,
    });
    await seedDraftArtifact(db, {
      orgId,
      sessionId,
      courseId: course.id,
      studentUserId: student2.id,
      artifactType: 'rubric_assessment',
      content: student2Rubric,
      transparency: null,
    });
    await seedDraftArtifact(db, {
      orgId,
      sessionId,
      courseId: course.id,
      studentUserId: student2.id,
      artifactType: 'parent_report',
      content: student2Parent,
      transparency,
    });

    const teacherSession = await newAuthedContext(browser, teacherToken);
    const parentSession = await newAuthedContext(browser, parentToken);
    const studentSession = await newAuthedContext(browser, student1Token);

    try {
      // (a) 未核准 0 洩漏
      const reportsBefore = await request.get(
        `${API_BASE}/api/v1/parent/reports?studentUserId=${student1.id}`,
        { headers: auth(parentToken) },
      );
      expect(reportsBefore.ok()).toBeTruthy();
      expect(((await reportsBefore.json()) as { items: unknown[] }).items).toEqual([]);

      const portfolioBefore = await request.get(`${API_BASE}/api/v1/me/portfolio`, {
        headers: auth(student1Token),
      });
      expect(portfolioBefore.ok()).toBeTruthy();
      expect(((await portfolioBefore.json()) as { items: unknown[] }).items).toEqual([]);

      await parentSession.page.goto('/parent/reports');
      await expect(parentSession.page.getByRole('button', { name: '王小明' })).toBeVisible();
      await expect(parentSession.page.getByText(`${prefix} 本週主題`)).toHaveCount(0);
      await expect(parentSession.page.getByText('AI 協作透明度')).toHaveCount(0);

      await studentSession.page.goto('/student/portfolio');
      await expect(studentSession.page.getByText('尚無已發布的學習歷程')).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 王小明學習歷程`)).toHaveCount(0);

      // (b) 教師審核：核准 → 發布
      const teacherPage = teacherSession.page;
      await teacherPage.goto('/teacher/portfolios');
      await expect(teacherPage.getByRole('heading', { name: '學習歷程審核' })).toBeVisible();
      const student1Group = teacherPage.getByRole('region', { name: '學生 王小明' });
      await expect(student1Group).toBeVisible();
      for (const artifactLabel of [
        '學習歷程草稿',
        'AI 規準評量草稿',
        '家長白話報告草稿',
      ]) {
        const card = student1Group.getByRole('article', { name: artifactLabel });
        await card.getByRole('button', { name: '核准', exact: true }).click();
        await expect(card.getByText('待發布（已核准）')).toBeVisible();
        await card.getByRole('button', { name: '發布', exact: true }).click();
        await expect(card.getByText('已發布', { exact: true })).toBeVisible();
      }

      const student2Group = teacherPage.getByRole('region', { name: '學生 陳小美' });
      await expect(student2Group).toBeVisible();
      const student2ParentCard = student2Group.getByRole('article', { name: '家長白話報告草稿' });
      await student2ParentCard.getByLabel('隱藏透明度指標').check();
      await expect(student2ParentCard.getByLabel('隱藏透明度指標')).toBeChecked();
      await student2ParentCard.getByRole('button', { name: '核准', exact: true }).click();
      await expect(student2ParentCard.getByText('待發布（已核准）')).toBeVisible();
      await student2ParentCard.getByRole('button', { name: '發布', exact: true }).click();
      await expect(student2ParentCard.getByText('已發布', { exact: true })).toBeVisible();

      // (c) 家長與學生看到已發布內容，全文無評價性詞彙
      await parentSession.page.goto('/parent/reports');
      await parentSession.page.getByRole('button', { name: '王小明' }).click();
      await expect(parentSession.page.getByText(`${prefix} 本週主題`)).toBeVisible();
      await expect(parentSession.page.getByText(`${prefix} 探究主題`)).toBeVisible();
      await expect(parentSession.page.getByText(`${prefix} 課堂共用白板`)).toBeVisible();
      await expect(parentSession.page.getByText(`${prefix} 進步亮點`)).toBeVisible();
      await expect(parentSession.page.getByText('AI 協作透明度')).toBeVisible();
      await expect(parentSession.page.getByText('本堂課與 AI 助教對話 3 次。')).toBeVisible();
      expectNoEvaluativeTerms(
        await parentSession.page.locator('body').innerText(),
        '家長報告頁',
      );

      await studentSession.page.goto('/student/portfolio');
      await expect(studentSession.page.getByText(`${prefix} 王小明學習歷程`)).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 課堂摘要：觀察潮間帶生物`)).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 探究潮汐`)).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 隨堂檢核`)).toBeVisible();
      await expect(studentSession.page.getByText('課堂共用作品')).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 全班白板`)).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 反思：我觀察到寄居蟹換殼`)).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 觀察規準`)).toBeVisible();
      await expect(studentSession.page.getByText('記錄三種生物的位置與特徵')).toBeVisible();
      await expect(studentSession.page.getByText('發展中')).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 規準摘要`)).toBeVisible();
      expectNoEvaluativeTerms(
        await studentSession.page.locator('body').innerText(),
        '學生歷程頁',
      );

      // (d) 第二位學生透明度已隱藏：API 無 transparency 鍵，家長頁完全無「AI 協作透明度」
      const reports2 = await request.get(
        `${API_BASE}/api/v1/parent/reports?studentUserId=${student2.id}`,
        { headers: auth(parentToken) },
      );
      expect(reports2.ok()).toBeTruthy();
      const report2Body = (await reports2.json()) as {
        items: Array<Record<string, unknown>>;
      };
      expect(report2Body.items).toHaveLength(1);
      expect(report2Body.items[0]).not.toHaveProperty('transparency');

      await parentSession.page.getByRole('button', { name: '陳小美' }).click();
      await expect(parentSession.page.getByText(`${prefix} 小美主題`)).toBeVisible();
      await expect(parentSession.page.getByText('AI 協作透明度')).toHaveCount(0);
      expect(await parentSession.page.locator('body').innerText()).not.toContain('AI 協作透明度');
      expect(await parentSession.page.locator('body').innerText()).not.toContain('已隱藏');
      expectNoEvaluativeTerms(
        await parentSession.page.locator('body').innerText(),
        '家長報告頁（隱藏透明度）',
      );
      await parentSession.page.getByRole('button', { name: '王小明' }).click();
      await expect(parentSession.page.getByText(`${prefix} 本週主題`)).toBeVisible();

      // 五載具 × 四頁截圖、零溢位與 WCAG 2.1 AA 對比掃描
      const report: Array<{
        page: string;
        width: number;
        scrollWidth: number;
        clientWidth: number;
        bodyScrollWidth: number;
        contrastViolations: unknown[];
      }> = [];

      for (const vp of VIEWPORTS) {
        await teacherPage.setViewportSize({ width: vp.width, height: vp.height });
        await teacherPage.goto('/teacher/portfolios');
        await expect(teacherPage.getByRole('region', { name: '學生 王小明' })).toBeVisible();
        await expectNoHorizontalOverflow(teacherPage, `教師學習歷程審核 ${vp.name}`);
        const teacherContrast = await collectContrastViolations(teacherPage);
        report.push({
          page: 'teacher',
          width: vp.width,
          scrollWidth: await teacherPage.evaluate(() => document.documentElement.scrollWidth),
          clientWidth: vp.width,
          bodyScrollWidth: await teacherPage.evaluate(() => document.body.scrollWidth),
          contrastViolations: teacherContrast,
        });
        await teacherPage.screenshot({
          path: join(SCREENSHOT_DIR, `teacher-${vp.name}.png`),
          fullPage: false,
        });

        await parentSession.page.setViewportSize({ width: vp.width, height: vp.height });
        await parentSession.page.goto('/parent/reports');
        await parentSession.page.getByRole('button', { name: '王小明' }).click();
        await expect(parentSession.page.getByText(`${prefix} 本週主題`)).toBeVisible();
        await expectNoHorizontalOverflow(parentSession.page, `家長學習報告 ${vp.name}`);
        const parentContrast = await collectContrastViolations(parentSession.page);
        report.push({
          page: 'parent',
          width: vp.width,
          scrollWidth: await parentSession.page.evaluate(
            () => document.documentElement.scrollWidth,
          ),
          clientWidth: vp.width,
          bodyScrollWidth: await parentSession.page.evaluate(() => document.body.scrollWidth),
          contrastViolations: parentContrast,
        });
        await parentSession.page.screenshot({
          path: join(SCREENSHOT_DIR, `parent-${vp.name}.png`),
          fullPage: false,
        });

        await studentSession.page.setViewportSize({ width: vp.width, height: vp.height });
        await studentSession.page.goto('/student/portfolio');
        await expect(studentSession.page.getByText(`${prefix} 王小明學習歷程`)).toBeVisible();
        await expectNoHorizontalOverflow(studentSession.page, `學生個人歷程 ${vp.name}`);
        const studentContrast = await collectContrastViolations(studentSession.page);
        report.push({
          page: 'student',
          width: vp.width,
          scrollWidth: await studentSession.page.evaluate(
            () => document.documentElement.scrollWidth,
          ),
          clientWidth: vp.width,
          bodyScrollWidth: await studentSession.page.evaluate(() => document.body.scrollWidth),
          contrastViolations: studentContrast,
        });
        await studentSession.page.screenshot({
          path: join(SCREENSHOT_DIR, `student-${vp.name}.png`),
          fullPage: false,
        });

        await teacherPage.goto('/school/portfolios');
        await expect(
          teacherPage.getByRole('heading', { name: '學習歷程治理' }),
        ).toBeVisible();
        await expectNoHorizontalOverflow(teacherPage, `學校學習歷程治理 ${vp.name}`);
        const schoolContrast = await collectContrastViolations(teacherPage);
        report.push({
          page: 'school',
          width: vp.width,
          scrollWidth: await teacherPage.evaluate(() => document.documentElement.scrollWidth),
          clientWidth: vp.width,
          bodyScrollWidth: await teacherPage.evaluate(() => document.body.scrollWidth),
          contrastViolations: schoolContrast,
        });
        await teacherPage.screenshot({
          path: join(SCREENSHOT_DIR, `school-${vp.name}.png`),
          fullPage: false,
        });
      }

      console.log('M8A_VISUAL_METRICS ' + JSON.stringify(report));
      expect(report).toHaveLength(20);
      expect(
        report.filter(
          (entry) =>
            entry.scrollWidth > entry.clientWidth + 1 ||
            entry.bodyScrollWidth > entry.clientWidth + 1,
        ),
      ).toEqual([]);
      expect(report.filter((entry) => entry.contrastViolations.length > 0)).toEqual([]);

      // (e) 兩旗標改 false：家長與學生頁不顯示內容，API 回空
      const disableFlags = await request.patch(`${API_BASE}/api/v1/admin/module-flags`, {
        headers: auth(teacherToken),
        data: { defaultModuleFlags: { portfolio_draft: false, parent_digest: false } },
      });
      expect(disableFlags.ok()).toBeTruthy();

      const reportsDisabled = await request.get(
        `${API_BASE}/api/v1/parent/reports?studentUserId=${student1.id}`,
        { headers: auth(parentToken) },
      );
      expect(reportsDisabled.ok()).toBeTruthy();
      const disabledReportsBody = (await reportsDisabled.json()) as {
        enabled: boolean;
        items: unknown[];
      };
      expect(disabledReportsBody.enabled).toBe(false);
      expect(disabledReportsBody.items).toEqual([]);

      const portfolioDisabled = await request.get(`${API_BASE}/api/v1/me/portfolio`, {
        headers: auth(student1Token),
      });
      expect(portfolioDisabled.ok()).toBeTruthy();
      const disabledPortfolioBody = (await portfolioDisabled.json()) as {
        enabled: boolean;
        items: unknown[];
      };
      expect(disabledPortfolioBody.enabled).toBe(false);
      expect(disabledPortfolioBody.items).toEqual([]);

      await parentSession.page.goto('/parent/reports');
      await expect(parentSession.page.getByText('家長報告尚未開啟')).toBeVisible();
      await expect(parentSession.page.getByText(`${prefix} 本週主題`)).toHaveCount(0);
      await expect(parentSession.page.getByText('AI 協作透明度')).toHaveCount(0);

      await studentSession.page.goto('/student/portfolio');
      await expect(studentSession.page.getByText('個人學習歷程尚未開啟')).toBeVisible();
      await expect(studentSession.page.getByText(`${prefix} 王小明學習歷程`)).toHaveCount(0);

      // (f) 學校治理頁顯示統計與待審／已發布
      await teacherPage.setViewportSize({ width: 1180, height: 900 });
      await teacherPage.goto('/school/portfolios');
      await expect(teacherPage.getByRole('heading', { name: '學習歷程治理' })).toBeVisible();
      const stats = teacherPage.getByRole('group', { name: '歷程狀態統計' });
      await expect(stats.getByText('草稿')).toBeVisible();
      await expect(stats.getByText('2', { exact: true })).toBeVisible();
      await expect(stats.getByText('已核准待發布')).toBeVisible();
      await expect(stats.getByText('已發布')).toBeVisible();
      await expect(stats.getByText('4', { exact: true })).toBeVisible();
      const sessionList = teacherPage.getByRole('region', { name: '課堂清單' });
      await expect(sessionList.getByText(lessonTitle)).toBeVisible();
      await expect(sessionList.getByText(/一年甲班/)).toBeVisible();
      await expect(sessionList.getByText('2 件')).toBeVisible();
      await expect(
        teacherPage.getByRole('link', { name: '前往學習歷程審核' }),
      ).toHaveAttribute('href', '/teacher/portfolios');
    } finally {
      await db.end();
      await teacherSession.context.close();
      await parentSession.context.close();
      await studentSession.context.close();
    }
  });
});
