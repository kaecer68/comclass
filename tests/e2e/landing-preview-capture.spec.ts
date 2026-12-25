import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { Client } from 'pg';

/**
 * 首頁「產品預覽」三張真實畫面的產生腳本（開放／協同／AI 智學）。
 *
 * 只在 CAPTURE_LANDING=1 時執行，避免一般 E2E 每次覆寫 public 圖檔：
 *   CAPTURE_LANDING=1 pnpm exec playwright test tests/e2e/landing-preview-capture.spec.ts --project=chromium
 *
 * 全部使用乾淨示範資料（王老師／學生姓名為虛構）。
 * 唯一的模擬：AI 初評的 LLM 回應（本機未接模型），以 page.route 回傳示範草稿，
 * 其餘畫面皆為真實頁面與真實 API。
 */
test.skip(process.env.CAPTURE_LANDING !== '1', '僅在 CAPTURE_LANDING=1 時重新產生首頁預覽圖');

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const WEB_BASE = process.env.E2E_WEB_BASE ?? 'http://127.0.0.1:5173';
const HUB_DATABASE_URL =
  process.env.HUB_TEST_DATABASE_URL ??
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';
const OUT_DIR = join(process.cwd(), 'apps/web/public/landing');
const TMP_DIR = mkdtempSync(join(tmpdir(), 'landing-capture-'));
mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORT = { width: 1280, height: 800 };

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

/** 隱藏浮動在畫面下半部的客服／狀態鈕（與產品功能展示無關，會遮住內容） */
async function hideFloatingWidgets(page: Page) {
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const style = getComputedStyle(el);
      if (style.position === 'fixed' && el.getBoundingClientRect().top > 400) {
        el.style.display = 'none';
      }
    }
  });
}

/** 輸出為 1280×800 webp；若視窗較大（為了一次放進更多內容）則等比縮小 */
async function save(page: Page, name: 'open' | 'collab' | 'ai', size = VIEWPORT) {
  const png = join(TMP_DIR, `${name}.png`);
  await page.screenshot({ path: png, clip: { x: 0, y: 0, ...size } });
  execFileSync('python3', [
    '-c',
    'import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert("RGB").resize((1280,800),Image.LANCZOS);im.save(sys.argv[2],"WEBP",quality=82,method=6)',
    png,
    join(OUT_DIR, `${name}.webp`),
  ]);
}

/** 示範用的手寫實驗紀錄影像（S3 在本機未啟動時，批改工作台才不會是破圖） */
function makeDemoWorksheet(): string {
  const out = join(TMP_DIR, 'worksheet.png');
  execFileSync('python3', [
    '-c',
    `import sys
from PIL import Image, ImageDraw, ImageFont
W,H=900,640
im=Image.new('RGB',(W,H),'#fffdf5')
d=ImageDraw.Draw(im)
f=lambda n:ImageFont.truetype('/System/Library/Fonts/STHeiti Medium.ttc',n)
for y in range(110,H,44): d.line([(40,y),(W-40,y)],fill='#cfd8e3',width=2)
d.text((40,30),'校園水資源探究：實驗紀錄',font=f(34),fill='#1f3a5f')
rows=['1. 觀察：操場水龍頭每分鐘流出約 6 公升','2. 推論：全校 800 人每天洗手約 3 次','3. 水循環：蒸發 → 凝結 → 降雨 → 逕流','4. 行動：加裝省水閥，預估可省 20%']
for i,t in enumerate(rows): d.text((50,125+i*88),t,font=f(26),fill='#27408b')
d.ellipse((600,420,860,600),outline='#c0392b',width=5)
d.text((630,490),'重點！',font=f(34),fill='#c0392b')
im.save(sys.argv[1])`,
    out,
  ]);
  return out;
}

test('開放：Learn Hub 教案列表', async ({ browser }) => {
  test.setTimeout(120_000);
  execFileSync(process.execPath, [resolve(process.cwd(), 'packages/hub-db/scripts/seed-demo.mjs')], {
    cwd: process.cwd(),
    env: { ...process.env, HUB_DATABASE_URL },
  });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto('/hub');
  const firstCard = page.getByText('LIS 國中理化：牛頓第一運動定律與慣性').first();
  await expect(firstCard).toBeVisible();
  // 截圖前把教案卡片捲進視窗，並隱藏浮動客服鈕（與產品功能無關）
  await firstCard.evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 330);
  });
  await hideFloatingWidgets(page);
  await page.waitForTimeout(500);
  await save(page, 'open');
  await context.close();
});

test('協同：教師課堂中控台九宮格白板', async ({ browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const COLLAB_VIEWPORT = { width: 1800, height: 1125 };
  const teacherCtx = await browser.newContext({ viewport: COLLAB_VIEWPORT, deviceScaleFactor: 1 });
  const teacher = await teacherCtx.newPage();
  await teacher.goto('/login');
  await teacher.getByLabel('學校名稱').fill('示範國中');
  await teacher.getByLabel('學校代號').fill(`landing-${stamp}`);
  await teacher.getByLabel('教師姓名').fill('王老師');
  await teacher.getByLabel('電子郵件').fill(`landing-${stamp}@edu.tw`);
  await teacher.getByLabel('密碼').fill('Password123!');
  await teacher.getByRole('button', { name: '註冊並開始備課' }).click();
  await expect(teacher).toHaveURL(/\/school$/);
  await teacher.goto('/teacher/lessons/new');
  await teacher.getByLabel('教案標題').fill('校園水資源探究');
  await teacher.getByRole('button', { name: '新增講述投影' }).click();
  await teacher.getByRole('button', { name: '新增共筆白板' }).click();
  await teacher.getByRole('button', { name: '新增分組白板' }).click();
  await teacher.getByRole('button', { name: '儲存並開課' }).click();
  await expect(teacher).toHaveURL(/\/sessions\/[^/]+\/lead$/);
  await expect(teacher.getByText(/課堂代碼/).first()).toBeVisible();
  const joinCode = (await teacher.locator('body').innerText()).match(/課堂代碼 ([A-Z0-9]{6})/)?.[1];
  expect(joinCode).toBeTruthy();

  const studentPages: Page[] = [];
  const names = ['王小明', '李小華', '陳小美', '林小傑', '張小雅', '黃小宇', '吳小安', '周小睿'];
  const studentCtxs = [] as Awaited<ReturnType<Browser['newContext']>>[];
  for (const name of names) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    studentCtxs.push(ctx);
    const page = await ctx.newPage();
    await page.goto(`/join?code=${joinCode}`);
    await page.getByLabel('姓名或暱稱').fill(name);
    await page.getByRole('button', { name: '進班' }).click();
    await expect(page).toHaveURL(/\/sessions\/[^/]+\/student$/);
    studentPages.push(page);
  }

  await expect(teacher.getByText('學生 8 人')).toBeVisible();
  await teacher.getByRole('button', { name: '3 分組共筆白板', exact: true }).click();
  await teacher.getByRole('button', { name: '建立 4 人分組' }).click();
  const grid = teacher.getByTestId('whiteboard-grid');
  await expect(grid).toBeVisible();

  // 讓第 1、2 組各有學生用彩色粗筆在小組白板畫出示意圖，並確認同步到教師九宮格
  const drawPlans = [
    { page: studentPages[0]!, color: '藍色畫筆', points: [[60, 60], [220, 60], [220, 180], [60, 180], [60, 60]] },
    { page: studentPages[4]!, color: '橘色畫筆', points: [[60, 150], [140, 50], [230, 150], [60, 150]] },
  ] as const;
  for (const plan of drawPlans) {
    const board = plan.page.getByTestId('whiteboard-panel').locator('canvas').last();
    await expect(board).toBeVisible();
    await board.scrollIntoViewIfNeeded();
    await plan.page.getByRole('button', { name: '粗筆' }).click();
    await plan.page.getByRole('button', { name: plan.color }).click();
    const box = (await board.boundingBox())!;
    expect(box.height).toBeGreaterThan(100);
    const [first, ...rest] = plan.points;
    await plan.page.mouse.move(box.x + first[0], box.y + first[1]);
    await plan.page.mouse.down();
    for (const [dx, dy] of rest) {
      await plan.page.mouse.move(box.x + dx, box.y + dy, { steps: 8 });
    }
    await plan.page.mouse.up();
    await expect(plan.page.getByTestId('whiteboard-element-count')).not.toHaveText('0');
  }

  await expect(grid.getByTestId('whiteboard-element-count').nth(0)).not.toHaveText('0');
  await expect(grid.getByTestId('whiteboard-element-count').nth(1)).not.toHaveText('0');
  await hideFloatingWidgets(teacher);
  await teacher.evaluate(() => {
    const stage = Array.from(document.querySelectorAll('h2')).find((el) =>
      el.textContent?.includes('教學時間軸'),
    );
    if (stage) {
      window.scrollTo(0, Math.max(0, stage.getBoundingClientRect().top + window.scrollY - 84));
    }
  });
  await teacher.waitForTimeout(800);
  await save(teacher, 'collab', COLLAB_VIEWPORT);

  await teacherCtx.close();
  for (const ctx of studentCtxs) await ctx.close();
});

test('AI 智學：批改工作台評分規準與 AI 初評草稿', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const stamp = `${Date.now()}`;
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
      data: {
        orgName: `示範國中 ${stamp}`,
        orgSlug: `landing-ai-${stamp}`.slice(0, 40),
        email: `landing-ai-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '王老師',
      },
    });
    expect(register.ok()).toBeTruthy();
    const founder = (await register.json()) as { token: string; user: { orgId: string } };
    const orgId = founder.user.orgId;
    await request.patch(`${API_BASE}/api/v1/admin/module-flags`, {
      headers: auth(founder.token),
      data: { defaultModuleFlags: { ai_tutor: true, peer_review: true } },
    });

    const course = (await (
      await request.post(`${API_BASE}/api/v1/courses`, {
        headers: auth(founder.token),
        data: { name: '八年甲班', subject: '自然', gradeBand: '國中', academicTerm: '115上' },
      })
    ).json()) as { id: string; enrollCode: string };

    const students: Array<{ id: string; name: string }> = [];
    for (const [index, name] of ['王小明', '李小華', '陳小美', '林小傑'].entries()) {
      const email = `landing-stu${index}-${stamp}@edu.tw`;
      const created = await request.post(`${API_BASE}/api/v1/admin/users`, {
        headers: auth(founder.token),
        data: { email, displayName: name, role: 'student', password: 'Student123!' },
      });
      expect(created.ok()).toBeTruthy();
      const user = (await created.json()) as { id: string };
      const add = await request.post(`${API_BASE}/api/v1/courses/${course.id}/members`, {
        headers: auth(founder.token),
        data: { userId: user.id, courseRole: 'student' },
      });
      expect(add.ok()).toBeTruthy();
      students.push({ id: user.id, name });
    }

    const rubricSnapshot = {
      showScoreToStudents: true,
      criteria: [
        {
          id: 'criterion-understanding',
          title: '理解與探究',
          levels: [
            { key: 'excellent', label: '優良', score: 4, description: '能完整說明水循環並主動提出延伸問題。' },
            { key: 'proficient', label: '精熟', score: 3, description: '能正確說明水循環並完成探究。' },
            { key: 'basic', label: '基礎', score: 2, description: '能大致說明水循環，仍需引導。' },
            { key: 'needs_improvement', label: '待加強', score: 1, description: '水循環概念理解不足。' },
          ],
        },
        {
          id: 'criterion-application',
          title: '實作與表達',
          levels: [
            { key: 'excellent', label: '優良', score: 4, description: '作品精確完成任務且表達清楚。' },
            { key: 'proficient', label: '精熟', score: 3, description: '作品正確完成任務且表達完整。' },
            { key: 'basic', label: '基礎', score: 2, description: '作品大致完成，細節待補強。' },
            { key: 'needs_improvement', label: '待加強', score: 1, description: '作品未完成主要任務。' },
          ],
        },
      ],
    };
    const assignmentRes = await request.post(`${API_BASE}/api/v1/assignments`, {
      headers: auth(founder.token),
      data: {
        title: '校園水資源探究報告',
        courseIds: [course.id],
        dueAt: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
        description: '觀察校園的用水情形並完成探究報告。',
        submissionMode: 'individual',
        gradingMode: 'four_level',
        maxScore: 20,
        rubricSnapshot,
        showRubricToStudents: true,
      },
    });
    expect(assignmentRes.ok()).toBeTruthy();
    const assignment = (await assignmentRes.json()) as {
      distributions: Array<{ id: string; courseId: string }>;
    };
    const dist = assignment.distributions[0]!;

    await db.query('BEGIN');
    await db.query("SELECT set_config('app.current_org_id', $1, true)", [orgId]);
    for (const student of students.slice(0, 3)) {
      const submissionId = randomUUID();
      const versionId = randomUUID();
      await db.query(
        `INSERT INTO submissions (id, org_id, distribution_id, student_id, group_id, current_version_no, status, is_late, submitted_at, updated_at)
         VALUES ($1, $2, $3, $4, NULL, 1, 'submitted', false, now(), now())`,
        [submissionId, orgId, dist.id, student.id],
      );
      await db.query(
        `INSERT INTO submission_versions
           (id, org_id, submission_id, version_no, uploaded_by, file_name, mime_type, file_size_bytes,
            original_key, s3_key, content_sha256, scan_status, scan_result, scanned_at, exif_stripped,
            rotation_deg, annotations)
         VALUES ($1, $2, $3, 1, $4, '水資源探究報告.png', 'image/png', 1024, NULL, $5, $6, 'ready', 'clamav', now(), true, 0, '[]'::jsonb)`,
        [versionId, orgId, submissionId, student.id, `assignments/${orgId}/${versionId}`, 'a'.repeat(64)],
      );
      await db.query(
        `UPDATE grade_entries SET submission_id = $1 WHERE distribution_id = $2 AND student_id = $3`,
        [submissionId, dist.id, student.id],
      );
    }
    await db.query('COMMIT');

    const AI_VIEWPORT = { width: 1600, height: 1000 };
    const context = await browser.newContext({ viewport: AI_VIEWPORT, deviceScaleFactor: 1 });
    await context.addInitScript((value) => {
      sessionStorage.setItem('comclass.token', value);
    }, founder.token);
    const page = await context.newPage();
    const worksheet = makeDemoWorksheet();
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (request.resourceType() === 'image' && !request.url().startsWith(WEB_BASE)) {
        await route.fulfill({ status: 200, contentType: 'image/png', path: worksheet });
        return;
      }
      await route.fallback();
    });
    await page.route('**/ai-pregrade', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          mode: 'ai',
          message: null,
          draft: {
            suggestedSelections: {
              'criterion-understanding': { levelKey: 'proficient', score: 3 },
              'criterion-application': { levelKey: 'excellent', score: 4 },
            },
            suggestedComment:
              '能正確說明水循環並用校園實例佐證；建議補上節水行動的具體數據，讓結論更有說服力。',
            confidenceNote: null,
            generatedAt: new Date().toISOString(),
          },
        }),
      });
    });
    await page.goto('/teacher/assignments');
    await expect(page.getByRole('heading', { name: '作業與評量' })).toBeVisible();
    await page.getByRole('button', { name: /校園水資源探究報告/ }).click();
    await expect(page.getByText('評分規準與批改回饋').first()).toBeVisible();
    await page.getByRole('button', { name: 'AI 依規準產出初評草稿' }).click();
    await expect(page.getByRole('button', { name: '採用建議' }).first()).toBeVisible();
    
    await page.evaluate(() => {
      const panel = Array.from(document.querySelectorAll('p')).find((el) =>
        el.textContent?.includes('AI 初評與評語協作'),
      );
      if (panel) {
        const bottom = panel.getBoundingClientRect().bottom + window.scrollY + 180;
        window.scrollTo(0, Math.max(0, bottom - window.innerHeight));
      }
    });
    await hideFloatingWidgets(page);
    await page.waitForTimeout(600);
    await save(page, 'ai', AI_VIEWPORT);
    await context.close();
  } finally {
    await db.query('ROLLBACK').catch(() => undefined);
    await db.end();
  }
});
