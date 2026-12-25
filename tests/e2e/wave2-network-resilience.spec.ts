import { expect, test } from '@playwright/test';

// Wave 2：用 Chromium CDP 模擬 10 秒斷網，驗證教材與作答保留、WS 自動重連，
// 復網後作答可送出並出現在教師端。
test('Wave 2 10 秒斷網後教材與作答保留並自動重連', async ({ browser, request }) => {
  const stamp = Date.now();
  const base = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';

  const reg = await request.post(`${base}/api/v1/auth/register`, {
    data: {
      orgName: '網路韌性 E2E 學校',
      orgSlug: `wave2-${stamp}`,
      email: `wave2-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '韌性老師',
    },
  });
  expect(reg.ok()).toBeTruthy();
  const { token } = await reg.json();

  const quizBlockId = '0193f000-0000-7000-8000-0000000000e4';
  const lesson = await request.post(`${base}/api/v1/lessons`, {
    headers: { authorization: `Bearer ${token}` },
    data: {
      title: '網路韌性課',
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: quizBlockId,
            type: 'quiz',
            phase: 'in_class',
            order: 0,
            title: '網路韌性小測驗',
            curriculumCodes: [],
            payload: {
              showResultAfterSubmit: false,
              questions: [
                {
                  id: 'q1',
                  kind: 'single_choice',
                  prompt: '水在常壓幾度沸騰？',
                  options: ['50°C', '100°C'],
                  correctIndex: 1,
                },
                {
                  id: 'q2',
                  kind: 'short_text',
                  prompt: '請寫下你觀察到的現象',
                },
              ],
            },
          },
        ],
      },
    },
  });
  expect(lesson.ok()).toBeTruthy();
  const session = await request.post(`${base}/api/v1/sessions`, {
    headers: { authorization: `Bearer ${token}` },
    data: { lessonId: (await lesson.json()).id, startMode: 'live' },
  });
  expect(session.ok()).toBeTruthy();
  const created = (await session.json()) as {
    sessionId: string;
    joinCode: string;
    wsToken: string;
  };

  const joined = await request.post(`${base}/api/v1/sessions/join`, {
    data: { joinCode: created.joinCode, displayName: '李小華', inPhysicalRoom: false },
  });
  expect(joined.ok()).toBeTruthy();
  const studentJoin = (await joined.json()) as { sessionId: string; wsToken: string };

  const teacherCtx = await browser.newContext();
  const teacher = await teacherCtx.newPage();
  await teacher.addInitScript(
    ([id, ws, loginToken]) => {
      sessionStorage.setItem('comclass.token', loginToken);
      sessionStorage.setItem(
        `comclass.lead.${id}`,
        JSON.stringify({ sessionId: id, token: ws }),
      );
    },
    [created.sessionId, created.wsToken, token],
  );
  await teacher.goto(`/sessions/${created.sessionId}/lead`);
  await expect(teacher.getByText('網路韌性小測驗').first()).toBeVisible();

  const studentCtx = await browser.newContext();
  const student = await studentCtx.newPage();
  await student.addInitScript(
    ([id, ws]) => {
      sessionStorage.setItem(
        `comclass.student.${id}`,
        JSON.stringify({ sessionId: id, token: ws }),
      );
    },
    [studentJoin.sessionId, studentJoin.wsToken],
  );
  // 追蹤頁面 WebSocket，讓 CDP 離線時可以模擬連線被切斷；重連嘗試仍由 CDP 離線阻擋。
  await student.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    const sockets: WebSocket[] = [];
    (window as unknown as { __comclassSockets: WebSocket[] }).__comclassSockets = sockets;
    const TrackingWebSocket = function (
      this: unknown,
      url: string,
      protocols?: string | string[],
    ) {
      const socket =
        protocols === undefined
          ? new NativeWebSocket(url)
          : new NativeWebSocket(url, protocols);
      sockets.push(socket);
      return socket;
    } as unknown as typeof WebSocket;
    TrackingWebSocket.prototype = NativeWebSocket.prototype;
    Object.assign(TrackingWebSocket, NativeWebSocket);
    window.WebSocket = TrackingWebSocket;
  });
  await student.goto(`/sessions/${created.sessionId}/student`);
  await expect(student.getByText('水在常壓幾度沸騰？')).toBeVisible();
  await expect(student.getByText('已連線', { exact: true })).toBeVisible();

  const cdp = await studentCtx.newCDPSession(student);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  // CDP 的離線模擬不會主動關閉已建立的 WebSocket；手動關閉以模擬網路中斷，
  // 後續自動重連嘗試會被 CDP 離線條件擋下，復網後才可重新連上。
  await student.evaluate(() => {
    const sockets =
      (window as unknown as { __comclassSockets?: WebSocket[] }).__comclassSockets ?? [];
    for (const socket of sockets) {
      try {
        socket.close();
      } catch {
        // 已關閉的 socket 不影響測試。
      }
    }
  });
  await expect(student.getByText('連線中', { exact: true })).toBeVisible({ timeout: 15_000 });

  // 斷網期間作答；教材與作答都必須留在畫面上。
  await student.getByLabel('100°C').check();
  await student.getByPlaceholder('請輸入答案').fill('水氣遇冷凝結成小水滴');
  await student.waitForTimeout(10_000);
  await expect(student.getByText('水在常壓幾度沸騰？')).toBeVisible();
  await expect(student.getByLabel('100°C')).toBeChecked();
  await expect(student.getByPlaceholder('請輸入答案')).toHaveValue('水氣遇冷凝結成小水滴');

  // 復網：WS 自動重連，作答仍保留並可送出。
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await expect(student.getByText('已連線', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(student.getByLabel('100°C')).toBeChecked();
  await expect(student.getByPlaceholder('請輸入答案')).toHaveValue('水氣遇冷凝結成小水滴');
  await student.getByRole('button', { name: '送出答案' }).click();

  await expect(teacher.getByText('李小華').first()).toBeVisible({ timeout: 20_000 });
  await expect(teacher.getByText(/水氣遇冷凝結成小水滴/).first()).toBeVisible();

  await studentCtx.close();
  await teacherCtx.close();
});
