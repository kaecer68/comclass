import { describe, expect, it, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';

describe('Session lifecycle & 6-digit pairing', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: 'test-secret-must-be-at-least-32-chars!!' });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('freezes lesson snapshot, pairs projector, and joins student with anonAlias', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '中正國小',
        orgSlug: `zzes-${Date.now()}`,
        email: `lead-${Date.now()}@edu.tw`,
        password: 'Password123!',
        displayName: '林老師',
      },
    });
    const { token } = reg.json();

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '水循環',
        subject: '自然',
        gradeBand: '國小',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000011',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '蒸發與凝結',
              curriculumCodes: [],
              payload: { slides: [{ title: '水循環', markdown: '看圖說故事' }] },
            },
          ],
        },
      },
    });
    const lessonId = lessonRes.json().id;

    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId },
    });
    expect(sessionRes.statusCode).toBe(201);
    const { sessionId, joinCode, pairingCode, wsToken: leadToken } = sessionRes.json();
    expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(pairingCode).toMatch(/^[0-9]{6}$/);
    expect(leadToken).toBeTruthy();

    const pairRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/pair-projector',
      payload: { pairingCode },
    });
    expect(pairRes.statusCode).toBe(200);
    expect(pairRes.json().nodeRole).toBe('projector');

    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode, displayName: '王小明', inPhysicalRoom: true },
    });
    expect(joinRes.statusCode).toBe(200);
    expect(joinRes.json().nodeRole).toBe('student');
    expect(joinRes.json().anonAlias).toBe('S-01');
    expect(joinRes.json().sessionId).toBe(sessionId);
  });
});
