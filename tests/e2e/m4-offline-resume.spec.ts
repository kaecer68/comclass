import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';

const S3_ENDPOINT = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:3900';
const s3Url = new URL(S3_ENDPOINT);

// E2E 環境無 Garage/S3：以記憶體 stub 提供 PutObject/GetObject（僅供本 spec 使用）
const objects = new Map<string, Buffer>();
const s3Stub = createServer((req, res) => {
  const key = (req.url ?? '/').split('?')[0]!;
  if (req.method === 'GET' && (req.url ?? '').includes('list-type=2')) {
    const prefix = new URL(req.url ?? '/', S3_ENDPOINT).searchParams.get('prefix') ?? '';
    const found = [...objects.keys()].filter((k) => k.includes(prefix));
    const contents = found
      .map((k) => `<Contents><Key>${encodeURIComponent(k)}</Key></Contents>`)
      .join('');
    res.writeHead(200, { 'content-type': 'application/xml' }).end(
      `<ListBucketResult><Name>comclass</Name>${contents}</ListBucketResult>`,
    );
    return;
  }
  if (req.method === 'DELETE' || req.method === 'POST') {
    // DeleteObjects（POST ?delete）與一般 DELETE 皆回 200
    res.writeHead(200, { 'content-type': 'application/xml' }).end(
      '<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"></DeleteResult>',
    );
    return;
  }
  if (req.method === 'PUT') {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      objects.set(key, Buffer.concat(chunks));
      res.writeHead(200).end();
    });
    return;
  }
  if (req.method === 'GET') {
    const body = objects.get(key);
    if (!body) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-length': body.length }).end(body);
    return;
  }
  res.writeHead(200).end();
});

test.beforeAll(async () => {
  await new Promise<void>((resolve) => s3Stub.listen(Number(s3Url.port), s3Url.hostname, resolve));
});

test.afterAll(async () => {
  await new Promise((resolve) => s3Stub.close(resolve));
});

// M4 Exit Gate 自動化：斷網期間拍攝 5 筆（入 outbox），復網後前景同步 5/5 送達
test('M4 offline capture resumes 5/5 after reconnect', async ({ browser, request }) => {
  const stamp = Date.now();
  const base = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';

  const reg = await request.post(`${base}/api/v1/auth/register`, {
    data: {
      orgName: '離線煙測學校',
      orgSlug: `off-${stamp}`,
      email: `off-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: '離線老師',
    },
  });
  const { token } = await reg.json();
  const lesson = await request.post(`${base}/api/v1/lessons`, {
    headers: { authorization: `Bearer ${token}` },
    data: {
      title: '離線課',
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: '0193f000-0000-7000-8000-0000000000e3',
            type: 'presentation',
            phase: 'in_class',
            order: 0,
            title: '外景',
            curriculumCodes: [],
            payload: { slides: [] },
          },
        ],
      },
    },
  });
  const session = await request.post(`${base}/api/v1/sessions`, {
    headers: { authorization: `Bearer ${token}` },
    data: { lessonId: (await lesson.json()).id, startMode: 'live' },
  });
  const { sessionId } = await session.json();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.addInitScript((t) => {
    sessionStorage.setItem('comclass.token', t);
  }, token);
  // 外景端上線就緒（FieldPage 自行以 field 身分進班並建立 WS）
  await page.goto(`/field/${sessionId}`);
  await expect(page.getByText('單手空投')).toBeVisible();
  await expect(page.getByText('線上同步中')).toBeVisible();

  // 斷網：透過拍照 input 連續空投 5 筆（全部落入離線 outbox）
  await ctx.setOffline(true);
  await page.waitForTimeout(800);
  for (let i = 0; i < 5; i++) {
    await page.locator('input[accept="image/*"]').setInputFiles({
      name: `field-${i}.jpg`,
      mimeType: 'image/jpeg',
      buffer: Buffer.alloc(64 * 1024, 7),
    });
    await page.waitForTimeout(300);
  }
  await expect(page.getByText('立即同步（5 筆待傳）')).toBeVisible({ timeout: 15_000 });

  // 復網：前景同步 5/5，0 遺失
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('線上同步中')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('立即同步（0 筆待傳）')).toBeVisible({ timeout: 30_000 });

  await ctx.close();
});
