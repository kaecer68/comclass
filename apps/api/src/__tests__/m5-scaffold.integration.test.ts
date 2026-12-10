import { afterAll, describe, expect, it } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M5-B AI 三階鷹架', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: SECRET });
  const llmApp = buildApiApp({
    db,
    jwtSecret: SECRET,
    llm: {
      model: 'fake-llm',
      chat: async () =>
        JSON.stringify({
          scaffold: '先看課本圖示並圈出關鍵詞。',
          standard: '完成例題並說明每一步的理由。',
          challenge: '設計一個新例子並比較兩種解法。',
          rationale: '依課綱自-J-A1 對齊。',
        }),
      chatWithModel: async () => null,
    },
  });

  afterAll(async () => {
    await app.close();
    await llmApp.close();
    await pool.end();
  });

  async function register(appInstance: typeof app, slug: string) {
    const res = await appInstance.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '鷹架測試學校',
        orgSlug: slug,
        email: `${slug}@edu.tw`,
        password: 'Password123!',
        displayName: '鷹架老師',
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json().token as string;
  }

  it('未設定 LLM 時回傳 template 模式且三階齊備', async () => {
    const token = await register(app, `scaffold-tpl-${Date.now()}`);
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/scaffold',
      headers: { authorization: `Bearer ${token}` },
      payload: { topic: '水循環', subject: '自然', curriculumCodes: ['自-J-A1'] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mode).toBe('template');
    expect(body.tiers.scaffold.length).toBeGreaterThan(0);
    expect(body.tiers.standard.length).toBeGreaterThan(0);
    expect(body.tiers.challenge.length).toBeGreaterThan(0);
  });

  it('LLM 回 JSON 時採用 AI 模式並解析三階', async () => {
    const token = await register(llmApp, `scaffold-ai-${Date.now()}`);
    const res = await llmApp.inject({
      method: 'POST',
      url: '/api/v1/ai/scaffold',
      headers: { authorization: `Bearer ${token}` },
      payload: { topic: '一元一次方程式' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mode).toBe('ai');
    expect(body.tiers.scaffold).toContain('課本圖示');
    expect(body.rationale).toContain('自-J-A1');
  });

  it('同一使用者每分鐘上限 10 次，第 11 次回 429', async () => {
    const token = await register(app, `scaffold-rl-${Date.now()}`);
    const headers = { authorization: `Bearer ${token}` };
    for (let i = 0; i < 10; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/ai/scaffold',
        headers,
        payload: { topic: `水循環 ${i}` },
      });
      expect(res.statusCode).toBe(200);
    }
    const eleventh = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/scaffold',
      headers,
      payload: { topic: '水循環 11' },
    });
    expect(eleventh.statusCode).toBe(429);
  });

  it('未登入回 401；參數錯誤回 400', async () => {
    const anon = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/scaffold',
      payload: { topic: '水循環' },
    });
    expect(anon.statusCode).toBe(401);

    const token = await register(app, `scaffold-bad-${Date.now()}`);
    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/ai/scaffold',
      headers: { authorization: `Bearer ${token}` },
      payload: { topic: '' },
    });
    expect(bad.statusCode).toBe(400);
  });
});
