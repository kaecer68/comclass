import { describe, expect, it } from 'vitest';
import type { Database } from '@comclass/db';
import { buildApiApp } from '../app.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function makeApp(corsOrigin: string | boolean) {
  return buildApiApp({
    db: {} as Database,
    jwtSecret: SECRET,
    corsOrigin,
  });
}

describe('API CORS 多來源', () => {
  it('單一來源與多來源 preflight 回傳正確 Access-Control-Allow-Origin', async () => {
    const single = makeApp('https://comclass.org');
    const singlePreflight = await single.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/login',
      headers: {
        origin: 'https://comclass.org',
        'access-control-request-method': 'POST',
      },
    });
    expect(singlePreflight.statusCode).toBe(204);
    expect(singlePreflight.headers['access-control-allow-origin']).toBe('https://comclass.org');
    await single.close();

    const multi = makeApp('https://comclass.org, https://learn.comclass.org, https://comclass.goluck.uk');
    for (const origin of ['https://comclass.org', 'https://learn.comclass.org', 'https://comclass.goluck.uk']) {
      const preflight = await multi.inject({
        method: 'OPTIONS',
        url: '/api/v1/auth/login',
        headers: {
          origin,
          'access-control-request-method': 'POST',
        },
      });
      expect(preflight.statusCode).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(origin);
      const actual = await multi.inject({
        method: 'GET',
        url: '/healthz',
        headers: { origin },
      });
      expect(actual.statusCode).toBe(200);
      expect(actual.headers['access-control-allow-origin']).toBe(origin);
    }
    const denied = await multi.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/login',
      headers: {
        origin: 'https://evil.example.com',
        'access-control-request-method': 'POST',
      },
    });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    await multi.close();
  });
});
