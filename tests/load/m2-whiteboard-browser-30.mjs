import { chromium } from '@playwright/test';

const BASE_URL = process.env.COMCLASS_BASE_URL ?? 'http://127.0.0.1:8080';
const CLIENTS = Number(process.env.WHITEBOARD_CLIENTS ?? 30);
const EXPECTED_CLIENTS = Number(process.env.WHITEBOARD_EXPECTED_CLIENTS ?? CLIENTS);
const ROUNDS = Number(process.env.WHITEBOARD_ROUNDS ?? 5);
const PROVIDED_SESSION_ID = process.env.COMCLASS_SESSION_ID;
const PROVIDED_JOIN_CODE = process.env.COMCLASS_JOIN_CODE;
const CREATE_ONLY = process.env.COMCLASS_CREATE_ONLY === '1';
const LOGIN_EMAIL = process.env.COMCLASS_LOGIN_EMAIL;
const LOGIN_PASSWORD = process.env.COMCLASS_LOGIN_PASSWORD;

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index] ?? 0;
}

async function api(path, init = {}) {
  const response = await fetch(`${BASE_URL}/api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function createSession(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`);
  if (LOGIN_EMAIL && LOGIN_PASSWORD) {
    await page.getByRole('button', { name: '已有帳號，改為登入' }).click();
    await page.getByLabel('電子郵件').fill(LOGIN_EMAIL);
    await page.getByLabel('密碼').fill(LOGIN_PASSWORD);
    await page.getByRole('button', { name: '登入' }).click();
  } else {
    const stamp = Date.now();
    await page.getByLabel('學校名稱').fill('30 Browser Load');
    await page.getByLabel('學校代號').fill(`load-${stamp}`);
    await page.getByLabel('教師姓名').fill('Load Teacher');
    await page.getByLabel('電子郵件').fill(`load-${stamp}@example.edu`);
    await page.getByLabel('密碼').fill('Password123!');
    await page.getByRole('button', { name: '註冊並開始備課' }).click();
  }
  await page.waitForURL(/\/lessons\/new$/);
  await page.getByLabel('教案標題').fill(`30 browser whiteboard ${Date.now()}`);
  await page.getByRole('button', { name: '新增共筆白板' }).click();
  await page.getByRole('button', { name: '儲存並開課' }).click();
  await page.waitForURL(/\/sessions\/[^/]+\/lead$/);
  await page.getByText(/進班碼/).waitFor();
  const body = await page.locator('body').innerText();
  const joinCode = body.match(/進班碼 ([A-Z0-9]{6})/)?.[1];
  const sessionId = page.url().match(/\/sessions\/([^/]+)\/lead/)?.[1];
  if (!joinCode || !sessionId) throw new Error('找不到 joinCode 或 sessionId');
  await context.close();
  return { joinCode, sessionId };
}

async function joinStudent(sessionId, joinCode, index) {
  return api('/sessions/join', {
    method: 'POST',
    body: JSON.stringify({
      joinCode,
      displayName: `Load-${String(index + 1).padStart(2, '0')}`,
      inPhysicalRoom: true,
    }),
  });
}

async function openStudent(browser, sessionId, token, index) {
  const context = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    reducedMotion: 'reduce',
  });
  await context.addInitScript(
    ({ key, value }) => {
      globalThis.sessionStorage.setItem(key, value);
    },
    {
      key: `comclass.student.${sessionId}`,
      value: JSON.stringify({ sessionId, token }),
    },
  );
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/sessions/${sessionId}/student?whiteboardDebug=1`);
  await page.getByTestId('whiteboard-panel').waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByTestId('whiteboard-element-count').waitFor({ state: 'attached' });
  await page.waitForFunction(() => Boolean(globalThis.__comclassWhiteboard), null, {
    timeout: 10_000,
  });
  return { context, page, index };
}

async function count(page) {
  return Number(await page.getByTestId('whiteboard-element-count').innerText());
}

async function waitForCount(page, expected, timeout = 15_000) {
  await page.waitForFunction(
    ({ testId, expected }) =>
      Number(globalThis.document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? -1) >=
        expected,
    { testId: 'whiteboard-element-count', expected },
    { timeout },
  );
}

async function selectDrawTool(page) {
  const panel = page.getByTestId('whiteboard-panel');
  const canvas = panel.locator('canvas.interactive').first();
  const target = (await canvas.count()) > 0 ? canvas : panel.locator('canvas').last();
  const box = await target.boundingBox();
  if (!box) throw new Error('whiteboard canvas has no bounding box');
  await target.click({ position: { x: 40, y: 40 } });
  const drawButton = panel.getByRole('button', { name: /draw|freedraw|pen/i }).first();
  if ((await drawButton.count()) > 0) {
    await drawButton.click();
  } else {
    await page.keyboard.press('f');
  }
  return { target, box };
}

async function draw(page, index, round) {
  const { target, box } = await selectDrawTool(page);
  const x = 40 + (index % 10) * 45 + (round % 3) * 4;
  const y = 80 + Math.floor(index / 10) * 100 + (round % 3) * 4;
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 24, box.y + y + 12, { steps: 4 });
  await page.mouse.up();
  await target.waitFor({ state: 'visible', timeout: 5_000 });
}

const browser = await chromium.launch({ headless: true });
let sessionId = PROVIDED_SESSION_ID;
let joinCode = PROVIDED_JOIN_CODE;
if (!sessionId || !joinCode) {
  const teacher = await createSession(browser);
  sessionId = teacher.sessionId;
  joinCode = teacher.joinCode;
}
if (CREATE_ONLY) {
  console.log(`SESSION_ID ${sessionId}`);
  console.log(`JOIN_CODE ${joinCode}`);
  await browser.close();
  process.exit(0);
}
const students = [];

try {
  for (let index = 0; index < CLIENTS; index += 1) {
    const joined = await joinStudent(sessionId, joinCode, index);
    students.push(await openStudent(browser, sessionId, joined.wsToken, index));
    if ((index + 1) % 10 === 0) console.log(`joined ${index + 1}/${CLIENTS}`);
  }

  await Promise.all(students.map((student) => waitForCount(student.page, 0)));
  const latencies = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const expected = EXPECTED_CLIENTS * (round + 1);
    const roundLatencies = await Promise.all(
      students.map(async (student) => {
        const started = performance.now();
        await draw(student.page, student.index, round);
        await waitForCount(student.page, expected);
        return performance.now() - started;
      }),
    );
    latencies.push(...roundLatencies);
    console.log(`round ${round + 1}/${ROUNDS}: expected=${expected}`);
  }

  const beforeReconnect = await Promise.all(students.map((student) => count(student.page)));
  const offline = students.filter((_, index) => index % 2 === 0);
  await Promise.all(offline.map((student) => student.context.setOffline(true)));
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  await Promise.all(offline.map((student) => student.context.setOffline(false)));
  await Promise.all(students.map((student) => waitForCount(student.page, CLIENTS * ROUNDS, 20_000)));
  const afterReconnect = await Promise.all(students.map((student) => count(student.page)));

  const hooks = await Promise.all(
    students.map((student) =>
      student.page.evaluate(() => Boolean(globalThis.__comclassWhiteboard)),
    ),
  );
  console.log(`debug hooks: ${hooks.filter(Boolean).length}/${CLIENTS}`);
  const syncLatencies = [];
  for (let probe = 0; probe < ROUNDS; probe += 1) {
    const key = `sync-probe-${Date.now()}-${probe}`;
    const senderProbe = await students[0].page.evaluate(({ key }) => {
      const debug = globalThis.__comclassWhiteboard;
      if (!debug) throw new Error('whiteboard debug hook missing');
      debug.addProbe(key);
      return { size: debug.document.getMap('elements').size };
    }, { key });
    console.log(`probe ${probe + 1} sender map: ${JSON.stringify(senderProbe)}`);
    syncLatencies.push(
      ...(await Promise.all(
        students.map(async (student) => {
          const localStarted = Date.now();
          await student.page.waitForFunction(
            (key) => {
              const debug = globalThis.__comclassWhiteboard;
              if (!debug) return false;
              return [...debug.document.getMap('elements').values()].some(
                (element) => element?.customData?.probeKey === key,
              );
            },
            key,
            { timeout: 5_000 },
          );
          return Date.now() - localStarted;
        }),
      )),
    );
    console.log(`sync probe ${probe + 1}/${ROUNDS}: write-to-observe collected`);
  }

  const p95 = percentile(latencies, 0.95);
  const syncP95 = percentile(syncLatencies, 0.95);
  const max = Math.max(...latencies);
  const missing = afterReconnect.filter((value) => value < CLIENTS * ROUNDS).length;
  const result = {
    baseUrl: BASE_URL,
    clients: CLIENTS,
    expectedClients: EXPECTED_CLIENTS,
    rounds: ROUNDS,
    penSamples: latencies.length,
    penP95Ms: Math.round(p95),
    penMaxMs: Math.round(max),
    syncSamples: syncLatencies.length,
    syncP95Ms: Math.round(syncP95),
    missingAfterReconnect: missing,
    beforeReconnectMin: Math.min(...beforeReconnect),
    afterReconnectMin: Math.min(...afterReconnect),
  };
  console.log(`BROWSER_WHITEBOARD_RESULT ${JSON.stringify(result)}`);
  if (syncP95 >= 150 || missing > 0 || result.afterReconnectMin < CLIENTS * ROUNDS) {
    process.exitCode = 1;
  }
} finally {
  await Promise.all(students.map((student) => student.context.close()));
  await browser.close();
}
