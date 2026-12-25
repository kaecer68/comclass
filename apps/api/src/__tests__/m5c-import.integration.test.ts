import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb, lessonImportJobs, lessons, withTenantContext } from '@comclass/db';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function fakeMedia() {
  const store = new Map<string, Buffer>();
  return {
    store,
    media: {
      async putObject() {},
      async createUpload() {
        return { key: 'k', uploadUrl: 'http://s3', expiresInSeconds: 300 };
      },
      async createDownload() {
        return 'http://s3';
      },
      async putTempObject(input: { key: string; body: Buffer }) {
        store.set(input.key, input.body);
      },
      async getTempObject(key: string) {
        return store.get(key) ?? Buffer.alloc(0);
      },
      async deleteTempObjects(prefix: string) {
        for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
      },
      async listTempKeys(prefix: string) {
        return [...store.keys()].filter((key) => key.startsWith(prefix));
      },
      async enqueue() {},
      async close() {},
    },
  };
}

function draftAst() {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id: 'block-1',
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: '匯入頁面',
        curriculumCodes: [],
        payload: { slides: [{ id: 'slide-1', title: '匯入頁面', markdown: '重點' }] },
      },
    ],
  };
}

describe('M5-C 舊教案匯入', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const enqueued: string[] = [];
  const { media } = fakeMedia();
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    media,
    enqueueImport: async (orgId, jobId) => {
      enqueued.push(`${orgId}:${jobId}`);
    },
  });
  const createdJobIds: string[] = [];
  const createdLessonIds: string[] = [];

  afterAll(async () => {
    for (const id of createdJobIds) {
      await db.delete(lessonImportJobs).where(eq(lessonImportJobs.id, id));
    }
    for (const id of createdLessonIds) {
      await db.delete(lessons).where(eq(lessons.id, id));
    }
    await app.close();
    await pool.end();
  });

  async function registerFull(slug: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '匯入測試學校',
        orgSlug: slug,
        email: `${slug}@edu.tw`,
        password: 'Password123!',
        displayName: '匯入老師',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    return { token: body.token as string, orgId: body.user.orgId as string };
  }

  async function register(slug: string) {
    return (await registerFull(slug)).token;
  }

  it('MIME／大小驗證、分片組裝、magic bytes、重複套用防護', async () => {
    const { token, orgId } = await registerFull(`import-${Date.now()}`);
    const headers = { authorization: `Bearer ${token}` };

    const badMime = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers,
      payload: { filename: 'x.exe', mimeType: 'application/x-msdownload', sizeBytes: 10 },
    });
    expect(badMime.statusCode).toBe(400);

    const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(600, 1)]);
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers,
      payload: { filename: '舊教案.pdf', mimeType: 'application/pdf', sizeBytes: pdfBytes.length },
    });
    expect(init.statusCode).toBe(201);
    const jobId = init.json().id as string;
    createdJobIds.push(jobId);

    const half = Math.floor(pdfBytes.length / 2);
    for (const [offset, chunk] of [
      [0, pdfBytes.subarray(0, half)],
      [half, pdfBytes.subarray(half)],
    ] as const) {
      const res = await app.inject({
        method: 'PUT',
        url: `/api/v1/lessons/imports/${jobId}/chunks/${offset}`,
        headers: { ...headers, 'content-type': 'application/octet-stream' },
        payload: chunk,
      });
      expect(res.statusCode).toBe(200);
    }
    const finalized = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/imports/${jobId}/finalize`,
      headers,
    });
    expect(finalized.statusCode).toBe(200);
    expect(finalized.json().status).toBe('queued');
    expect(enqueued.some((entry) => entry.endsWith(`:${jobId}`))).toBe(true);

    // 非 PDF 檔頭 → 400
    const initZip = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers,
      payload: { filename: '假.pdf', mimeType: 'application/pdf', sizeBytes: 8 },
    });
    const zipJobId = initZip.json().id as string;
    createdJobIds.push(zipJobId);
    await app.inject({
      method: 'PUT',
      url: `/api/v1/lessons/imports/${zipJobId}/chunks/0`,
      headers: { ...headers, 'content-type': 'application/octet-stream' },
      payload: Buffer.from('PK\x03\x04xxxx'),
    });
    const badMagic = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/imports/${zipJobId}/finalize`,
      headers,
    });
    expect(badMagic.statusCode).toBe(400);

    // 手動置入草案 → 套用
    await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx
        .update(lessonImportJobs)
        .set({
          status: 'draft',
          pageCount: 1,
          draft: {
            title: '匯入教案',
            subject: '自然',
            gradeBand: '國中',
            ast: draftAst(),
            mode: 'ai',
            notes: '測試',
          },
        })
        .where(eq(lessonImportJobs.id, jobId)),
    );
    const applied = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/imports/${jobId}/apply`,
      headers,
    });
    expect(applied.statusCode).toBe(201);
    createdLessonIds.push(applied.json().lessonId);
    const again = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/imports/${jobId}/apply`,
      headers,
    });
    expect(again.statusCode).toBe(409);
  });

  it('無效 id 回 400；缺片與 magic 失敗會清理暫存', async () => {
    const token = await register(`import-edge-${Date.now()}`);
    const headers = { authorization: `Bearer ${token}` };

    for (const [method, url] of [
      ['GET', '/api/v1/lessons/imports/not-a-uuid'],
      ['POST', '/api/v1/lessons/imports/not-a-uuid/finalize'],
      ['POST', '/api/v1/lessons/imports/not-a-uuid/apply'],
    ] as const) {
      const res = await app.inject({ method, url, headers, payload: method === 'POST' ? {} : undefined });
      expect(res.statusCode).toBe(400);
    }

    // 宣告 1000 bytes、實傳 8 bytes → 缺片回 400 並清空 import-tmp
    const initGap = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers,
      payload: { filename: 'gap.pdf', mimeType: 'application/pdf', sizeBytes: 1000 },
    });
    const gapId = initGap.json().id as string;
    createdJobIds.push(gapId);
    await app.inject({
      method: 'PUT',
      url: `/api/v1/lessons/imports/${gapId}/chunks/0`,
      headers: { ...headers, 'content-type': 'application/octet-stream' },
      payload: Buffer.from('%PDF-1.4'),
    });
    const gapFinal = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/imports/${gapId}/finalize`,
      headers,
    });
    expect(gapFinal.statusCode).toBe(400);
    expect((await media.listTempKeys(`import-tmp/${gapId}/`)).length).toBe(0);

    // magic 不符 → 400 且清空
    const initBad = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers,
      payload: { filename: 'bad.pdf', mimeType: 'application/pdf', sizeBytes: 8 },
    });
    const badId = initBad.json().id as string;
    createdJobIds.push(badId);
    await app.inject({
      method: 'PUT',
      url: `/api/v1/lessons/imports/${badId}/chunks/0`,
      headers: { ...headers, 'content-type': 'application/octet-stream' },
      payload: Buffer.from('PK\x03\x04xxxx'),
    });
    const badFinal = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/imports/${badId}/finalize`,
      headers,
    });
    expect(badFinal.statusCode).toBe(400);
    expect((await media.listTempKeys(`import-tmp/${badId}/`)).length).toBe(0);
  });

  it('同校他人不可操作未套用草案；RLS 跨租戶查無', async () => {
    const a = await registerFull(`import-own-a-${Date.now()}`);
    const b = await registerFull(`import-own-b-${Date.now()}`);
    const tokenA = a.token;
    const tokenB = b.token;
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { filename: 'b.pdf', mimeType: 'application/pdf', sizeBytes: 100 },
    });
    const jobId = init.json().id as string;
    createdJobIds.push(jobId);

    const readA = await app.inject({
      method: 'GET',
      url: `/api/v1/lessons/imports/${jobId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(readA.statusCode).toBe(404);

    const rowsA = await withTenantContext(
      db,
      { orgId: a.orgId, userId: null },
      async (tx) => tx.select().from(lessonImportJobs).where(eq(lessonImportJobs.id, jobId)),
    );
    expect(rowsA.length).toBe(0);
  });

  it('跨機構不可讀取他人匯入工作', async () => {
    const tokenA = await register(`import-a-${Date.now()}`);
    const tokenB = await register(`import-b-${Date.now()}`);
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons/imports',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 100 },
    });
    const jobId = init.json().id as string;
    createdJobIds.push(jobId);
    const readB = await app.inject({
      method: 'GET',
      url: `/api/v1/lessons/imports/${jobId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(readB.statusCode).toBe(404);
  });
});
