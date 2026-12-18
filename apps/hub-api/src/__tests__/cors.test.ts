import { describe, expect, it } from 'vitest';
import { buildHubApiApp } from '../app.js';

const SECRET = 'hub-jwt-secret-at-least-32-chars-1234';
const BRIDGE = 'hub-bridge-hmac-secret-at-least-32-1234';

function makeApp(corsOrigin: string | boolean) {
  return buildHubApiApp({
    db: { query: async () => ({ rows: [] }) },
    jwtSecret: SECRET,
    bridgeHmacSecret: BRIDGE,
    corsOrigin,
  });
}

describe('Hub API CORS 多來源', () => {
  it('單一來源與多來源 preflight 回傳正確 Access-Control-Allow-Origin', async () => {
    const single = makeApp('https://comclass.org');
    const singlePreflight = await single.inject({
      method: 'OPTIONS',
      url: '/hub-api/v1/resources',
      headers: {
        origin: 'https://comclass.org',
        'access-control-request-method': 'GET',
      },
    });
    expect(singlePreflight.statusCode).toBe(204);
    expect(singlePreflight.headers['access-control-allow-origin']).toBe('https://comclass.org');
    await single.close();

    const multi = makeApp('https://comclass.org, https://learn.comclass.org, https://comclass.goluck.uk');
    for (const origin of ['https://comclass.org', 'https://learn.comclass.org', 'https://comclass.goluck.uk']) {
      const preflight = await multi.inject({
        method: 'OPTIONS',
        url: '/hub-api/v1/resources',
        headers: {
          origin,
          'access-control-request-method': 'GET',
        },
      });
      expect(preflight.statusCode).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(origin);
    }
    const denied = await multi.inject({
      method: 'OPTIONS',
      url: '/hub-api/v1/resources',
      headers: {
        origin: 'https://evil.example.com',
        'access-control-request-method': 'GET',
      },
    });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    await multi.close();
  });
});
