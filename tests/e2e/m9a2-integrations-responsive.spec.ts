import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/m9a2-integrations-screenshots');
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
    let maxHeadingFont = 0;
    for (const heading of Array.from(document.querySelectorAll('h1, h2'))) {
      const rect = heading.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      maxHeadingFont = Math.max(maxHeadingFont, Number.parseFloat(getComputedStyle(heading).fontSize));
    }
    const culprits: string[] = [];
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.right > clientWidth + 1) {
        const chain: string[] = [];
        let node: Element | null = element;
        for (let depth = 0; node && depth < 6; depth += 1) {
          const r = node.getBoundingClientRect();
          chain.push(
            `${node.tagName.toLowerCase()}.${(node.getAttribute('class') ?? '').slice(0, 35)}[l=${Math.round(r.left)},w=${Math.round(r.width)}]`,
          );
          node = node.parentElement;
        }
        culprits.push(
          `${element.tagName.toLowerCase()}.${(element.getAttribute('class') ?? '').slice(0, 60)} w=${Math.round(rect.width)} right=${Math.round(rect.right)} style=${element.getAttribute('style')} computed=${getComputedStyle(element).width}/${getComputedStyle(element).transform} chain=${chain.join(' < ')}`,
        );
      }
    }
    return {
      clientWidth,
      scrollWidth,
      bodyScrollWidth,
      buttonCount: buttons.length,
      smallButtons,
      maxHeadingFont,
      culprits: culprits.slice(0, 12),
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


test('M9A-2 外部系統整合（含 LTI 1.3／OneRoster／雲端硬碟）五載具截圖與視覺量測（無溢位、48px 熱區、WCAG AA）', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const stamp = `${Date.now()}`;
  const register = await request.post(`${API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `M9A1 視覺學校 ${stamp}`,
      orgSlug: `m9a1-visual-${stamp}`.slice(0, 40),
      email: `m9a1-visual-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: 'M9A1 視覺管理員',
    },
  });
  expect(register.ok()).toBeTruthy();
  const admin = (await register.json()) as { token: string };
  const headers = { authorization: `Bearer ${admin.token}` };
  const ltiPlatform = await request.post(`${API_BASE}/api/v1/lti/platforms`, {
    headers,
    data: {
      name: '視覺測試 Moodle',
      issuer: `https://moodle-visual-${stamp}.example.edu`,
      clientId: `visual-client-${stamp}`,
      deploymentId: `visual-deployment-${stamp}`,
      authLoginUrl: `https://moodle-visual-${stamp}.example.edu/mod/lti/auth.php`,
      authTokenUrl: `https://moodle-visual-${stamp}.example.edu/mod/lti/token.php`,
      keysetUrl: `https://moodle-visual-${stamp}.example.edu/jwks`,
      defaultLaunchMode: 'new_tab',
      enabled: true,
    },
  });
  expect(ltiPlatform.ok()).toBeTruthy();
  const rotate = await request.post(`${API_BASE}/api/v1/lti/keys/rotate`, { headers });
  expect(rotate.ok()).toBeTruthy();
  await request.post(`${API_BASE}/api/v1/integrations/endpoints`, {
    headers,
    data: {
      kind: 'byos_google_drive',
      name: '視覺 Google Drive',
      config: { folderId: 'visual-folder' },
      credentials: { accessToken: 'visual-google-secret' },
      enabled: true,
      purgeAfterArchive: true,
    },
  });
  await request.post(`${API_BASE}/api/v1/integrations/endpoints`, {
    headers,
    data: {
      kind: 'byos_onedrive',
      name: '視覺 OneDrive',
      config: { driveId: 'visual-drive' },
      credentials: { accessToken: 'visual-onedrive-secret' },
      enabled: true,
      purgeAfterArchive: false,
    },
  });
  const courseCreate = await request.post(`${API_BASE}/api/v1/courses`, {
    headers,
    data: {
      name: '視覺 OneRoster 班',
      subject: '綜合',
      gradeBand: '國中',
      academicTerm: '2026-1',
    },
  });
  expect(courseCreate.ok()).toBeTruthy();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript((token) => {
    sessionStorage.setItem('comclass.token', token);
  }, admin.token);
  const metrics: Array<Record<string, unknown>> = [];
  const viewports = [
    { width: 390, height: 844 },
    { width: 712, height: 1138 },
    { width: 820, height: 1180 },
    { width: 1180, height: 820 },
    { width: 1440, height: 900 },
  ];
  const tabs = [
    { key: 'oidc', label: '教育雲與單一登入' },
    { key: 'lti', label: 'LTI 1.3（Moodle／Canvas）' },
    { key: 'oneroster', label: 'OneRoster 1.1 標準' },
    { key: 'roster', label: '校務名冊與成績' },
    { key: 'xapi', label: '學習紀錄（xAPI／PADS）' },
    { key: 'byos', label: '校本儲存歸檔（BYOS）' },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto('/school/integrations');
    await expect(page.getByRole('heading', { name: '外部系統整合' })).toBeVisible();
    await expect(page.getByText('教育部教育雲')).toBeVisible();
    for (const tab of tabs) {
      await page.getByRole('tab', { name: tab.label }).click();
      await expect(page.locator(`#panel-${tab.key}`)).toBeVisible();
      const measured = await measure(page);
      const contrastViolations = await collectContrastViolations(page);
      expect(measured.scrollWidth, `${viewport.width}-${tab.key}`).toBeLessThanOrEqual(measured.clientWidth + 1);
      expect(measured.bodyScrollWidth, `${viewport.width}-${tab.key}`).toBeLessThanOrEqual(measured.clientWidth + 1);
      expect(measured.smallButtons, `${viewport.width}-${tab.key}`).toEqual([]);
      expect(contrastViolations, `${viewport.width}-${tab.key}`).toEqual([]);
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `school-integrations-${tab.key}-${viewport.width}.png`),
        fullPage: true,
      });
      metrics.push({
        page: `school-integrations-${tab.key}`,
        viewport: `${viewport.width}x${viewport.height}`,
        ...measured,
        contrast: contrastViolations,
      });
    }
  }
  writeFileSync(join(SCREENSHOT_DIR, 'visual-metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`);
  await context.close();
});
