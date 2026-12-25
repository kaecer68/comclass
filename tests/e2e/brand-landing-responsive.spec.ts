import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const SCHOOL_API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const HUB_DATABASE_URL =
  process.env.HUB_TEST_DATABASE_URL ??
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/brand-landing-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function measure(page: Page) {
  return page.evaluate(() => {
    const clientWidth = document.documentElement.clientWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body.scrollWidth;
    const buttons = Array.from(document.querySelectorAll('button')).filter((button) => {
      const rect = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    });
    const smallButtons = buttons
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          label: (button.getAttribute('aria-label') ?? button.textContent ?? '').trim().slice(0, 30),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      })
      .filter((item) => item.width < 47.5 || item.height < 47.5);
    const culprits: string[] = [];
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.right > clientWidth + 1) {
        culprits.push(
          `${element.tagName.toLowerCase()}.${(element.getAttribute('class') ?? '').slice(0, 60)} w=${Math.round(rect.width)} right=${Math.round(rect.right)}`,
        );
      }
    }
    let minFontSizePx = 999;
    const tinyTexts: Array<{ text: string; size: number }> = [];
    const textWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let textNode = textWalker.nextNode();
    const seenTextParents = new Set<Element>();
    while (textNode) {
      const text = (textNode.textContent ?? '').trim();
      const parent = textNode.parentElement;
      textNode = textWalker.nextNode();
      if (!text || !parent || seenTextParents.has(parent)) continue;
      if (
        parent.closest(
          '[aria-hidden="true"], .sr-only, .visually-hidden, [hidden], script, style, svg, canvas',
        )
      ) {
        continue;
      }
      if (!parent.closest('header, main')) continue;
      const rect = parent.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const style = getComputedStyle(parent);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.5) {
        continue;
      }
      seenTextParents.add(parent);
      const size = Number.parseFloat(style.fontSize);
      if (size < minFontSizePx) minFontSizePx = size;
      if (size < 13.5) tinyTexts.push({ text: text.slice(0, 24), size: Math.round(size * 10) / 10 });
    }
    return {
      clientWidth,
      scrollWidth,
      bodyScrollWidth,
      buttonCount: buttons.length,
      smallButtons,
      culprits: culprits.slice(0, 12),
      minFontSizePx: minFontSizePx === 999 ? 0 : Math.round(minFontSizePx * 10) / 10,
      tinyTexts: tinyTexts.slice(0, 12),
    };
  });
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
      const layers: Array<[number, number, number, number]> = [];
      while (node) {
        const bg = parseColor(getComputedStyle(node).backgroundColor);
        if (bg && bg[3] > 0) layers.push(bg);
        node = node.parentElement;
      }
      for (let i = layers.length - 1; i >= 0; i -= 1) acc = blend(layers[i]!, acc);
      return acc;
    }
    const violations: Array<{ text: string; ratio: number; required: number }> = [];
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
        violations.push({ text: text.slice(0, 24), ratio: Math.round(ratio * 100) / 100, required });
      }
    }
    return violations;
  });
}

test('階段 C-1 品牌首頁與導流頁五載具截圖與視覺量測', async ({ browser, request }) => {
  test.setTimeout(240_000);
  execFileSync(
    process.execPath,
    [resolve(process.cwd(), 'packages/hub-db/scripts/seed-demo.mjs')],
    { cwd: process.cwd(), env: { ...process.env, HUB_DATABASE_URL } },
  );
  const stamp = `${Date.now()}`;
  const orgReg = await request.post(`${SCHOOL_API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `示範學校 ${stamp}`,
      orgSlug: `brand-visual-${stamp}`.slice(0, 40),
      email: `brand-visual-org-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '王老師',
    },
  });
  expect(orgReg.ok()).toBeTruthy();
  const org = (await orgReg.json()) as { token: string };
  for (const [title, subject, gradeBand] of [
    ['校園水資源探究', '自然科學', '國中'],
    ['分數與生活應用', '數學', '國小'],
  ] as const) {
    const lesson = await request.post(`${SCHOOL_API_BASE}/api/v1/lessons`, {
      headers: { authorization: `Bearer ${org.token}` },
      data: {
        title,
        subject,
        gradeBand,
        visibility: 'public',
        contentLicense: 'cc_by',
        ast: { schemaVersion: 1, blocks: [] },
      },
    });
    expect(lesson.ok()).toBeTruthy();
  }
  const studentEmail = `brand-visual-stu-${stamp}@edu.tw`;
  const createStudent = await request.post(`${SCHOOL_API_BASE}/api/v1/admin/users`, {
    headers: { authorization: `Bearer ${org.token}` },
    data: {
      email: studentEmail,
      displayName: '陳同學',
      role: 'student',
      password: 'Student123!',
    },
  });
  expect(createStudent.ok()).toBeTruthy();
  const studentLogin = await request.post(`${SCHOOL_API_BASE}/api/v1/auth/login`, {
    data: { email: studentEmail, password: 'Student123!' },
  });
  expect(studentLogin.ok()).toBeTruthy();
  const studentToken = ((await studentLogin.json()) as { token: string }).token;

  const viewports = [
    { name: '390x844', width: 390, height: 844 },
    { name: '712x1138', width: 712, height: 1138 },
    { name: '820x1180', width: 820, height: 1180 },
    { name: '1180x820', width: 1180, height: 820 },
    { name: '1440x900', width: 1440, height: 900 },
  ];

  const targets = [
    {
      label: 'landing',
      path: '/',
      token: null as string | null,
      ready: (page: Page) => page.getByRole('heading', { name: '打破教室圍牆，把世界搬進課堂' }),
      extraReady: (page: Page) => page.getByText('LIS 國中理化：牛頓第一運動定律與慣性').first(),
    },
    {
      label: 'teacher-dashboard',
      path: '/teacher',
      token: org.token,
      ready: (page: Page) => page.getByRole('link', { name: '前往班聯網 Learn Hub 探索或分享教案' }),
      extraReady: null as ((page: Page) => ReturnType<Page['getByRole']>) | null,
    },
    {
      label: 'teacher-lessons',
      path: '/teacher/lessons',
      token: org.token,
      ready: (page: Page) => page.getByRole('link', { name: '前往班聯網 Learn Hub 探索全台免費教案' }),
      extraReady: null as ((page: Page) => ReturnType<Page['getByRole']>) | null,
    },
    {
      label: 'student-content',
      path: '/student/content',
      token: studentToken,
      ready: (page: Page) => page.getByRole('link', { name: '前往班聯網 Learn Hub 探索公開互動課程' }),
      extraReady: null as ((page: Page) => ReturnType<Page['getByRole']>) | null,
    },
    {
      label: 'hub-shell',
      path: '/hub',
      token: null as string | null,
      ready: (page: Page) => page.getByRole('link', { name: '進入校內教室' }),
      extraReady: (page: Page) => page.getByText('LIS 國中理化：牛頓第一運動定律與慣性').first(),
    },
  ];

  const report: Array<Record<string, unknown>> = [];
  const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
  try {
    for (const target of targets) {
      const context = await browser.newContext();
      contexts.push(context);
      const page = await context.newPage();
      if (target.token) {
        await page.addInitScript((token) => {
          sessionStorage.setItem('comclass.token', token);
        }, target.token);
      }
      await page.goto(target.path);
      await expect(target.ready(page)).toBeVisible();
      if (target.extraReady) await expect(target.extraReady(page)).toBeVisible();
      for (const viewport of viewports) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.waitForTimeout(150);
        const metrics = await measure(page);
        const contrast = await collectContrastViolations(page);
        await page.screenshot({
          path: join(SCREENSHOT_DIR, `${target.label}-${viewport.width}.png`),
          fullPage: true,
        });
        report.push({ page: target.label, viewport: viewport.name, ...metrics, contrast });
        expect(
          metrics.scrollWidth,
          `${target.label} ${viewport.name} scrollWidth ${metrics.scrollWidth} > ${metrics.clientWidth} culprits=${JSON.stringify(metrics.culprits)}`,
        ).toBeLessThanOrEqual(metrics.clientWidth + 1);
        expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
        expect(metrics.smallButtons, `${target.label} ${viewport.name} 熱區不足 48px`).toEqual([]);
        expect(contrast, `${target.label} ${viewport.name} WCAG AA 違規`).toEqual([]);
        if (target.label === 'landing') {
          expect(metrics.tinyTexts, `${target.label} ${viewport.name} 出現小於 14px 文字`).toEqual([]);
        }
      }
      if (target.label === 'landing') {
        await page.getByRole('button', { name: '切換深色主題' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        for (const viewport of [
          { name: '390x844', width: 390, height: 844 },
          { name: '1440x900', width: 1440, height: 900 },
        ]) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.waitForTimeout(150);
          const metrics = await measure(page);
          const contrast = await collectContrastViolations(page);
          await page.screenshot({
            path: join(SCREENSHOT_DIR, `landing-dark-${viewport.width}.png`),
            fullPage: true,
          });
          report.push({ page: 'landing-dark', viewport: viewport.name, ...metrics, contrast });
          expect(metrics.scrollWidth, `landing-dark ${viewport.name} 水平溢位`).toBeLessThanOrEqual(
            metrics.clientWidth + 1,
          );
          expect(metrics.smallButtons, `landing-dark ${viewport.name} 熱區不足 48px`).toEqual([]);
          expect(contrast, `landing-dark ${viewport.name} WCAG AA 違規`).toEqual([]);
          expect(metrics.tinyTexts, `landing-dark ${viewport.name} 出現小於 14px 文字`).toEqual([]);
        }
        await page.getByRole('button', { name: '切換淺色主題' }).click();
      }
    }
  } finally {
    for (const context of contexts) await context.close();
  }
  writeFileSync(join(SCREENSHOT_DIR, 'visual-metrics.json'), JSON.stringify(report, null, 2));
  console.log('BRAND_VISUAL_REPORT', JSON.stringify(report));
});
