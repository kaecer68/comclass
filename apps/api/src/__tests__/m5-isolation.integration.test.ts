import { afterAll, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb, lessons } from '@comclass/db';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function astBlock(id: string) {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id,
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: '跨校測試',
        curriculumCodes: [],
        payload: { slides: [{ title: '測試', markdown: 'x' }] },
      },
    ],
  };
}

describe('M5 cross-tenant isolation and license hardening', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });
  const fakeEmbeddingApp = buildApiApp({
    db,
    jwtSecret: SECRET,
    embedding: {
      model: 'fake-zero',
      embed: async () => new Array(1024).fill(0),
    },
  });
  const createdLessonIds: string[] = [];

  afterAll(async () => {
    if (createdLessonIds.length > 0) {
      await db.delete(lessons).where(inArray(lessons.id, createdLessonIds));
    }
    await app.close();
    await fakeEmbeddingApp.close();
    await pool.end();
  });

  it('public lesson policy does not widen list/get/duplicate/session/overview across orgs', async () => {
    const stamp = Date.now();
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '隔離甲校',
        orgSlug: `iso-a-${stamp}`,
        email: `iso-a-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '甲校老師',
      },
    });
    const a = regA.json();
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '隔離乙校',
        orgSlug: `iso-b-${stamp}`,
        email: `iso-b-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '乙校老師',
      },
    });
    const b = regB.json();
    const ha = { authorization: `Bearer ${a.token}` };
    const hb = { authorization: `Bearer ${b.token}` };

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: ha,
      payload: {
        title: '甲校公開教案',
        subject: '自然',
        gradeBand: '國中',
        visibility: 'public',
        contentLicense: 'cc_by_sa',
        ast: astBlock('0193f000-0000-7000-8000-0000000000c1'),
      },
    });
    expect(created.statusCode).toBe(201);
    const publicId = created.json().id;
    createdLessonIds.push(publicId);

    // 乙校列表不得含甲校（含公開）教案
    const listB = await app.inject({ method: 'GET', url: '/api/v1/lessons', headers: hb });
    expect(listB.json().map((row: { id: string }) => row.id)).not.toContain(publicId);

    // 乙校直接讀取他校教案 → 404（公開庫另走 /lessons/public）
    const getB = await app.inject({
      method: 'GET',
      url: `/api/v1/lessons/${publicId}`,
      headers: hb,
    });
    expect(getB.statusCode).toBe(404);

    // /duplicate 不得跨校複製（即使公開）
    const dupB = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${publicId}/duplicate`,
      headers: hb,
    });
    expect(dupB.statusCode).toBe(404);

    // /sessions 不得用他校公開教案開課
    const sessB = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: hb,
      payload: { lessonId: publicId, startMode: 'live' },
    });
    expect(sessB.statusCode).toBe(404);

    // admin/overview 只計自家教案（乙校 public 計數為 0）
    const overviewB = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/overview',
      headers: hb,
    });
    expect(overviewB.statusCode).toBe(200);
    expect(overviewB.json().lessonCounts.public).toBe(0);

    // /public 仍看得到（RLS public policy 的合法用途）
    const pubB = await app.inject({ method: 'GET', url: '/api/v1/lessons/public', headers: hb });
    expect(pubB.json().some((row: { id: string }) => row.id === publicId)).toBe(true);

    // PATCH 授權洗白：乙校先 fork（BY-SA），改成 CC BY → 403；持平原授權 → 200
    const fork = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${publicId}/fork`,
      headers: hb,
      payload: {},
    });
    expect(fork.statusCode).toBe(201);
    const forkId = fork.json().id;
    createdLessonIds.push(forkId);

    const wash = await app.inject({
      method: 'PATCH',
      url: `/api/v1/lessons/${forkId}`,
      headers: hb,
      payload: { contentLicense: 'cc_by' },
    });
    expect(wash.statusCode).toBe(403);

    const keep = await app.inject({
      method: 'PATCH',
      url: `/api/v1/lessons/${forkId}`,
      headers: hb,
      payload: { contentLicense: 'cc_by_sa', title: '乙校衍生（改名）' },
    });
    expect(keep.statusCode).toBe(200);
    expect(keep.json().contentLicense).toBe('cc_by_sa');
  });

  it('empty vector search falls back to lexical mode', async () => {
    const stamp = Date.now();
    const reg = await fakeEmbeddingApp.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '向量降級學校',
        orgSlug: `vec-${stamp}`,
        email: `vec-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '向量老師',
      },
    });
    const token = reg.json().token;
    const search = await fakeEmbeddingApp.inject({
      method: 'GET',
      url: '/api/v1/curriculum/search?q=%E6%B0%B4%E5%BE%AA%E7%92%B0&limit=3',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().mode).toBe('lexical');
  });
});
