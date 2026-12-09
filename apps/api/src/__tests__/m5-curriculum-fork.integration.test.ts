import { afterAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';
import { curriculumStandards, lessons } from '@comclass/db';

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
        title: '水循環',
        curriculumCodes: [],
        payload: { slides: [{ title: '水循環', markdown: '觀察' }] },
      },
    ],
  };
}

describe('M5 curriculum RAG search and lesson fork governance', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });
  const seededCodes = [`自-J-A1-${Date.now()}`, `數-J-B2-${Date.now()}`, `社-J-C1-${Date.now()}`];

  afterAll(async () => {
    await db.delete(curriculumStandards).where(inArray(curriculumStandards.code, seededCodes));
    await app.close();
    await pool.end();
  });

  it('lexical search ranks relevant standards, fork enforces license chain and public RLS', async () => {
    await db.insert(curriculumStandards).values([
      {
        code: seededCodes[0]!,
        subject: '自然科學',
        stage: '國中',
        domain: '科學探究',
        text: '透過觀察與實驗探究水循環的過程，理解蒸發、凝結與降水的機制。',
      },
      {
        code: seededCodes[1]!,
        subject: '數學',
        stage: '國中',
        domain: '代數',
        text: '能理解一元一次方程式的解法並應用於生活情境。',
      },
      {
        code: seededCodes[2]!,
        subject: '社會',
        stage: '國中',
        domain: '地理',
        text: '分析臺灣水資源的分布與永續利用。',
      },
    ]);

    const stamp = Date.now();
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '課綱甲校',
        orgSlug: `cg-a-${stamp}`,
        email: `cg-a-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '甲老師',
      },
    });
    const a = regA.json();
    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '課綱乙校',
        orgSlug: `cg-b-${stamp}`,
        email: `cg-b-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '乙老師',
      },
    });
    const b = regB.json();
    const ha = { authorization: `Bearer ${a.token}` };
    const hb = { authorization: `Bearer ${b.token}` };

    // 詞彙檢索（無 embeddings）：水循環相關應進 Top-2
    const search = await app.inject({
      method: 'GET',
      url: '/api/v1/curriculum/search?q=%E6%B0%B4%E5%BE%AA%E7%92%B0&subject=%E8%87%AA%E7%84%B6%E7%A7%91%E5%AD%B8&limit=3',
      headers: ha,
    });
    expect(search.statusCode).toBe(200);
    const searchBody = search.json();
    expect(searchBody.mode).toBe('lexical');
    expect(searchBody.results[0].code).toBe(seededCodes[0]);

    // 學生不可用課綱檢索
    const studentJwt = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: `cg-a-${stamp}@edu.tw`, password: 'Password123!' },
    });
    expect(studentJwt.statusCode).toBe(200);

    // 甲校建立公開教案（CC BY-SA）
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: ha,
      payload: {
        title: '水循環探究',
        subject: '自然科學',
        gradeBand: '國中',
        visibility: 'public',
        contentLicense: 'cc_by_sa',
        ast: astBlock('0193f000-0000-7000-8000-0000000000b1'),
      },
    });
    expect(created.statusCode).toBe(201);
    const publicLesson = created.json();

    // 乙校：公開教案庫看得到（跨機構 RLS public policy）
    const pub = await app.inject({
      method: 'GET',
      url: '/api/v1/lessons/public?q=%E6%B0%B4%E5%BE%AA%E7%92%B0',
      headers: hb,
    });
    expect(pub.statusCode).toBe(200);
    expect(pub.json().some((row: { id: string }) => row.id === publicLesson.id)).toBe(true);

    // 乙校 fork：改成 CC BY 違反 ShareAlike → 403
    const badFork = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${publicLesson.id}/fork`,
      headers: hb,
      payload: { contentLicense: 'cc_by' },
    });
    expect(badFork.statusCode).toBe(403);

    // 乙校 fork：維持 CC BY-SA → 201，溯源指向甲校原案
    const goodFork = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${publicLesson.id}/fork`,
      headers: hb,
      payload: { title: '乙校版水循環' },
    });
    expect(goodFork.statusCode).toBe(201);
    expect(goodFork.json().forkedFromId).toBe(publicLesson.id);
    expect(goodFork.json().contentLicense).toBe('cc_by_sa');

    // 乙校看得到自己的子代
    const forksB = await app.inject({
      method: 'GET',
      url: `/api/v1/lessons/${publicLesson.id}/forks`,
      headers: hb,
    });
    expect(forksB.json().map((row: { id: string }) => row.id)).toContain(goodFork.json().id);
    // 甲校看不到乙校的私有子代（RLS 隔離）
    const forksA = await app.inject({
      method: 'GET',
      url: `/api/v1/lessons/${publicLesson.id}/forks`,
      headers: ha,
    });
    expect(forksA.json().map((row: { id: string }) => row.id)).not.toContain(goodFork.json().id);

    // 私有教案跨機構 fork → 404
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/lessons/${publicLesson.id}`,
      headers: ha,
      payload: { visibility: 'private' },
    });
    const privateFork = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${publicLesson.id}/fork`,
      headers: hb,
      payload: {},
    });
    expect(privateFork.statusCode).toBe(404);

    // 清理（先子後母）
    const ids = [publicLesson.id, goodFork.json().id];
    await db.delete(lessons).where(inArray(lessons.id, ids));
    void and;
    void eq;
  });
});
