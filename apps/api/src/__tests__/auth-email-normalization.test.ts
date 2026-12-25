import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from '@comclass/db';
import { buildApiApp } from '../app.js';

describe('email normalization', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const app = buildApiApp({ db, jwtSecret: 'test-secret-must-be-at-least-32-chars!!' });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('lower-cases register and login email', async () => {
    const stamp = Date.now();
    const email = `Mixed-${stamp}@EDU.TW`;
    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'Case Test School',
        orgSlug: `case-${stamp}`,
        email,
        password: 'Password123!',
        displayName: 'Mixed Case',
      },
    });
    expect(registered.statusCode).toBe(201);
    expect(registered.json().user.email).toBe(email.toLowerCase());

    const loggedIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: email.toLowerCase(), password: 'Password123!' },
    });
    expect(loggedIn.statusCode).toBe(200);
    expect(loggedIn.json().user.email).toBe(email.toLowerCase());
  });

  it('returns 409 instead of 500 when the email already exists', async () => {
    const stamp = Date.now();
    const email = `duplicate-${stamp}@edu.tw`;
    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'Duplicate Email School A',
        orgSlug: `dup-a-${stamp}`,
        email,
        password: 'Password123!',
        displayName: 'First Teacher',
      },
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'Duplicate Email School B',
        orgSlug: `dup-b-${stamp}`,
        email,
        password: 'Password123!',
        displayName: 'Second Teacher',
      },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('CONFLICT');
  });
});
