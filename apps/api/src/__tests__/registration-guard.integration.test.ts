import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '@comclass/db';
import { buildApiApp } from '../app.js';

describe('registration guard', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const app = buildApiApp({
    db,
    jwtSecret: 'test-secret-must-be-at-least-32-chars!!',
    allowRegistration: false,
  });

  beforeAll(async () => {
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('rejects public registration when disabled', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '不應建立學校',
        orgSlug: `blocked-${Date.now()}`,
        email: `blocked-${Date.now()}@edu.tw`,
        password: 'Password123!',
        displayName: '不應建立老師',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN');
    expect(response.json().error.message).toContain('公開註冊');
  });
});
