import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const API_BASE = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const SCREENSHOT_DIR = join(process.cwd(), 'docs/design/m85c-screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

function auth(token: string) {
  return { authorization: `Bearer ${token}` };
}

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

test('M8.5-C 五載具＋大屏多尺寸量測（無溢位、48px 熱區、大屏零按鈕、WCAG AA）', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now()}`;
  const regLead = await request.post(`${API_BASE}/api/v1/auth/register`, {
    data: {
      orgName: `M85C 視覺量測學校 ${stamp}`,
      orgSlug: `m85c-visual-${stamp}`.slice(0, 40),
      email: `m85c-visual-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '林怡君',
    },
  });
  expect(regLead.ok()).toBeTruthy();
  const leadReg = (await regLead.json()) as { token: string; user: { orgId: string } };

  const lessonResponse = await request.post(`${API_BASE}/api/v1/lessons`, {
    headers: auth(leadReg.token),
    data: {
      title: 'M85C 視覺量測課',
      subject: '自然科學',
      gradeBand: '高一',
      contentLicense: 'cc_by',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: '0193f000-0000-7000-8000-0000000000c1',
            type: 'whiteboard',
            phase: 'in_class',
            order: 0,
            title: '溪流溶氧圖',
            curriculumCodes: [],
            payload: { mode: 'class' },
          },
          {
            id: '0193f000-0000-7000-8000-0000000000c2',
            type: 'presentation',
            phase: 'in_class',
            order: 1,
            title: '潮間帶觀察',
            curriculumCodes: [],
            payload: { slides: [{ title: '溪流溶氧', markdown: '觀察水溫與溶氧。' }] },
          },
        ],
      },
    },
  });
  expect(lessonResponse.ok()).toBeTruthy();
  const lesson = (await lessonResponse.json()) as { id: string };
  const sessionResponse = await request.post(`${API_BASE}/api/v1/sessions`, {
    headers: auth(leadReg.token),
    data: { lessonId: lesson.id, startMode: 'live' },
  });
  expect(sessionResponse.ok()).toBeTruthy();
  const session = (await sessionResponse.json()) as {
    sessionId: string;
    joinCode: string;
    pairingCode: string;
    wsToken: string;
  };
  await request.patch(`${API_BASE}/api/v1/sessions/${session.sessionId}/ai-settings`, {
    headers: auth(leadReg.token),
    data: { enabled: true, maxHintLevel: 3 },
  });

  const inviteResponse = await request.post(
    `${API_BASE}/api/v1/sessions/${session.sessionId}/bridge/invites`,
    {
      headers: auth(leadReg.token),
      data: { allowedScope: 'both', maxClasses: 6, expiresInMinutes: 120 },
    },
  );
  expect(inviteResponse.ok()).toBeTruthy();
  const invite = (await inviteResponse.json()) as { invite: { inviteCode: string } };

  const teacherEmail = `m85c-visual-co-${stamp}@edu.tw`;
  await request.post(`${API_BASE}/api/v1/admin/users`, {
    headers: auth(leadReg.token),
    data: {
      email: teacherEmail,
      displayName: '王大同',
      role: 'teacher',
      password: 'Teacher123!',
    },
  });
  const coLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
    data: { email: teacherEmail, password: 'Teacher123!' },
  });
  const coToken = ((await coLogin.json()) as { token: string }).token;
  const coJoin = await request.post(`${API_BASE}/api/v1/sessions/bridge/join`, {
    headers: auth(coToken),
    data: { inviteCode: invite.invite.inviteCode, classLabel: '同校王老師班' },
  });
  expect(coJoin.ok()).toBeTruthy();
  const coJoined = (await coJoin.json()) as { wsToken: string };

  const n1SessionResponse = await request.post(`${API_BASE}/api/v1/sessions`, {
    headers: auth(leadReg.token),
    data: { lessonId: lesson.id, startMode: 'live' },
  });
  expect(n1SessionResponse.ok()).toBeTruthy();
  const n1Session = (await n1SessionResponse.json()) as {
    sessionId: string;
    wsToken: string;
  };

  const projectorPair = await request.post(`${API_BASE}/api/v1/sessions/pair-projector`, {
    data: { pairingCode: session.pairingCode },
  });
  const projector = (await projectorPair.json()) as { wsToken: string };

  const studentEmail = `m85c-visual-stu-${stamp}@edu.tw`;
  await request.post(`${API_BASE}/api/v1/admin/users`, {
    headers: auth(leadReg.token),
    data: { email: studentEmail, displayName: '王小明', role: 'student', password: 'Student123!' },
  });
  const studentLogin = await request.post(`${API_BASE}/api/v1/auth/login`, {
    data: { email: studentEmail, password: 'Student123!' },
  });
  const studentToken = ((await studentLogin.json()) as { token: string }).token;
  const studentJoin = await request.post(`${API_BASE}/api/v1/sessions/join`, {
    headers: auth(studentToken),
    data: { joinCode: session.joinCode, displayName: '王小明', inPhysicalRoom: true },
  });
  expect(studentJoin.ok()).toBeTruthy();
  const studentJoined = (await studentJoin.json()) as { sessionId: string; wsToken: string };

  const leadCtx = await browser.newContext();
  const lead = await leadCtx.newPage();
  await lead.addInitScript(
    ([id, ws, token]) => {
      sessionStorage.setItem('comclass.token', token);
      sessionStorage.setItem(`comclass.lead.${id}`, JSON.stringify({ token: ws }));
    },
    [session.sessionId, session.wsToken, leadReg.token],
  );
  await lead.goto(`/sessions/${session.sessionId}/lead`);
  await expect(lead.getByText('2 班同步共學中')).toBeVisible();

  const leadN1Ctx = await browser.newContext();
  const leadN1 = await leadN1Ctx.newPage();
  await leadN1.addInitScript(
    ([id, ws, token]) => {
      sessionStorage.setItem('comclass.token', token);
      sessionStorage.setItem(`comclass.lead.${id}`, JSON.stringify({ token: ws }));
    },
    [n1Session.sessionId, n1Session.wsToken, leadReg.token],
  );
  await leadN1.goto(`/sessions/${n1Session.sessionId}/lead`);
  await expect(leadN1.getByText('本班即時動態')).toBeVisible();
  await expect(leadN1.getByText('班級與發言')).toHaveCount(0);

  const coCtx = await browser.newContext();
  const co = await coCtx.newPage();
  await co.addInitScript(
    ([id, ws, token]) => {
      sessionStorage.setItem('comclass.token', token);
      sessionStorage.setItem(`comclass.lead.${id}`, JSON.stringify({ token: ws }));
    },
    [session.sessionId, coJoined.wsToken, coToken],
  );
  await co.goto(`/sessions/${session.sessionId}/lead`);
  await expect(co.getByText('本班舉手初篩（僅本班教師可見真實姓名）')).toBeVisible();

  const projectorCtx = await browser.newContext();
  const projectorPage = await projectorCtx.newPage();
  await projectorPage.addInitScript(
    ([id, ws]) => {
      sessionStorage.setItem(`comclass.projector.${id}`, JSON.stringify({ token: ws }));
    },
    [session.sessionId, projector.wsToken],
  );
  await projectorPage.goto(`/sessions/${session.sessionId}/projector`);
  await expect(projectorPage.locator('[data-theme="projector"]')).toBeVisible();
  await expect(projectorPage.getByText('2 班共學中')).toBeVisible();

  const studentCtx = await browser.newContext();
  const student = await studentCtx.newPage();
  await student.addInitScript(
    ([id, ws, token]) => {
      sessionStorage.setItem('comclass.token', token);
      sessionStorage.setItem(
        `comclass.student.${id}`,
        JSON.stringify({ sessionId: id, token: ws }),
      );
    },
    [studentJoined.sessionId, studentJoined.wsToken, studentToken],
  );
  await student.goto(`/sessions/${studentJoined.sessionId}/student`);
  await expect(student.getByRole('button', { name: '收折題目' })).toBeVisible();

  const report: Array<Record<string, unknown>> = [];
  const viewports = [
    { name: '390x844', width: 390, height: 844 },
    { name: '712x1138', width: 712, height: 1138 },
    { name: '820x1180', width: 820, height: 1180 },
    { name: '1180x820', width: 1180, height: 820 },
    { name: '1440x900', width: 1440, height: 900 },
  ];

  for (const [label, page] of [
    ['lead-n1', leadN1],
    ['lead', lead],
    ['co-teacher', co],
    ['student', student],
  ] as const) {
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForTimeout(120);
      const metrics = await measure(page);
      const contrast = await collectContrastViolations(page);
      await page.screenshot({
        path: join(SCREENSHOT_DIR, `${label}-${viewport.width}.png`),
        fullPage: true,
      });
      report.push({ role: label, viewport: viewport.name, ...metrics, contrast: contrast.length });
      expect(
        metrics.scrollWidth,
        `${label} ${viewport.name} scrollWidth ${metrics.scrollWidth} > ${metrics.clientWidth} culprits=${JSON.stringify(metrics.culprits)}`,
      ).toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
      expect(metrics.smallButtons, `${label} ${viewport.name} 熱區不足 48px`).toEqual([]);
      expect(contrast, `${label} ${viewport.name} WCAG AA 違規`).toEqual([]);
    }
  }

  for (const viewport of [
    { name: '1024x768', width: 1024, height: 768 },
    { name: '1920x1080', width: 1920, height: 1080 },
  ]) {
    await projectorPage.setViewportSize({ width: viewport.width, height: viewport.height });
    await projectorPage.waitForTimeout(120);
    const metrics = await measure(projectorPage);
    const contrast = await collectContrastViolations(projectorPage);
    await projectorPage.screenshot({
      path: join(SCREENSHOT_DIR, `projector-${viewport.width}.png`),
      fullPage: false,
    });
    report.push({ role: 'projector', viewport: viewport.name, ...metrics, contrast: contrast.length });
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.buttonCount, `projector ${viewport.name} 必須零按鈕`).toBe(0);
    expect(metrics.maxHeadingFont).toBeGreaterThanOrEqual(48);
    expect(contrast, `projector ${viewport.name} WCAG AA 違規`).toEqual([]);
  }

  writeFileSync(join(SCREENSHOT_DIR, 'visual-metrics.json'), JSON.stringify(report, null, 2));
  console.log('M85C_VISUAL_REPORT', JSON.stringify(report));
  await leadCtx.close();
  await leadN1Ctx.close();
  await coCtx.close();
  await projectorCtx.close();
  await studentCtx.close();
});
