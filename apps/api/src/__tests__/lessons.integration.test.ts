import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';

describe('API auth & lessons CRUD', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: 'test-secret-must-be-at-least-32-chars!!' });

  beforeAll(async () => {
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('registers a teacher, creates a lesson, and enforces standard JSON error format on invalid AST', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '測試國中',
        orgSlug: `test-org-${Date.now()}`,
        email: `t-${Date.now()}@edu.tw`,
        password: 'Password123!',
        displayName: '陳老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token } = reg.json();

    const badLesson = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: { title: '', subject: '自然', gradeBand: '國中', ast: { schemaVersion: 1, blocks: [] } },
    });
    expect(badLesson.statusCode).toBe(400);
    expect(badLesson.json().error.code).toBe('VALIDATION_ERROR');
    expect(typeof badLesson.json().error.requestId).toBe('string');

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '浮力探索',
        subject: '自然',
        gradeBand: '國中',
        contentLicense: 'cc_by_sa',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000001',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '引言',
              curriculumCodes: ['自-J-A1'],
              payload: { slides: [{ title: '為什麼船會浮？', markdown: '觀察看看' }] },
            },
          ],
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().title).toBe('浮力探索');
  });

  it('logs in and supports lesson read, update, and delete', async () => {
    const stamp = Date.now();
    const email = `crud-${stamp}@edu.tw`;
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '測試高中',
        orgSlug: `crud-org-${stamp}`,
        email,
        password: 'Password123!',
        displayName: '林老師',
      },
    });
    expect(reg.statusCode).toBe(201);

    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'Password123!' },
    });
    expect(login.statusCode).toBe(200);
    const token = login.json().token as string;
    const headers = { authorization: `Bearer ${token}` };

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers,
      payload: {
        title: '光合作用',
        subject: '生物',
        gradeBand: '高中',
        ast: { schemaVersion: 1, blocks: [] },
      },
    });
    expect(created.statusCode).toBe(201);
    const lessonId = created.json().id as string;

    const list = await app.inject({ method: 'GET', url: '/api/v1/lessons', headers });
    expect(list.statusCode).toBe(200);
    expect(list.json().some((row: { id: string }) => row.id === lessonId)).toBe(true);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/lessons/${lessonId}`,
      headers,
    });
    expect(detail.statusCode).toBe(200);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/lessons/${lessonId}`,
      headers,
      payload: { title: '光合作用（修訂）' },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().title).toBe('光合作用（修訂）');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/lessons/${lessonId}`,
      headers,
    });
    expect(deleted.statusCode).toBe(204);
  });
});
