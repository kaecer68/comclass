import { describe, expect, it } from 'vitest';
import type { Env } from '@comclass/contracts';
import { createOidcRuntime } from '../modules/auth/oidc.js';

function env(overrides: Partial<Env>): Env {
  return {
    JWT_SECRET: 'test-secret-must-be-at-least-32-chars!!',
    OIDC_DEX_CLIENT_ID: 'comclass',
    OIDC_DEX_ISSUER: 'http://127.0.0.1:5556/dex',
    OIDC_DEFAULT_ROLE: 'student',
    OIDC_ALLOWED_EMAIL_DOMAINS: '',
    ...overrides,
  } as Env;
}

describe('OIDC configuration boundary', () => {
  it('keeps every provider disabled when credentials are absent', () => {
    expect(createOidcRuntime(env({})).providers.size).toBe(0);
  });

  it('fails fast when a provider is enabled without allowed domains', () => {
    expect(() =>
      createOidcRuntime(
        env({
          OIDC_GOOGLE_CLIENT_ID: 'id',
          OIDC_GOOGLE_CLIENT_SECRET: 'secret',
          OIDC_DEFAULT_ORG_SLUG: 'demo',
          OIDC_ALLOWED_EMAIL_DOMAINS: '',
        }),
      ),
    ).toThrow('OIDC_ALLOWED_EMAIL_DOMAINS');
  });

  it('fails fast when a provider is enabled without a default org', () => {
    expect(() =>
      createOidcRuntime(
        env({
          OIDC_GOOGLE_CLIENT_ID: 'id',
          OIDC_GOOGLE_CLIENT_SECRET: 'secret',
          OIDC_ALLOWED_EMAIL_DOMAINS: 'edu.tw',
        }),
      ),
    ).toThrow('OIDC_DEFAULT_ORG_SLUG');
  });
});
