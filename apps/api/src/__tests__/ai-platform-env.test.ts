import { describe, expect, it } from 'vitest';
import { parseEnv } from '@comclass/contracts';

const BASE_ENV: Record<string, string> = {
  DATABASE_URL: 'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test',
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_SECRET: 'j'.repeat(32),
  S3_ENDPOINT: 'http://127.0.0.1:3900',
  S3_REGION: 'garage',
  S3_BUCKET: 'comclass',
  S3_ACCESS_KEY_ID: 'test-key',
  S3_SECRET_ACCESS_KEY: 'test-secret',
  CORS_ORIGIN: 'http://127.0.0.1:5173',
};

const URL = 'http://platform-ai:3006';
const SECRET = 'p'.repeat(32);

describe('AI_PLATFORM 環境變數契約（ADR-026 P2）', () => {
  it('未設定時兩者皆為 undefined', () => {
    const env = parseEnv({ ...BASE_ENV });
    expect(env.AI_PLATFORM_URL).toBeUndefined();
    expect(env.AI_PLATFORM_HMAC_SECRET).toBeUndefined();
  });

  it('空字串視為未設定', () => {
    const env = parseEnv({ ...BASE_ENV, AI_PLATFORM_URL: '', AI_PLATFORM_HMAC_SECRET: '' });
    expect(env.AI_PLATFORM_URL).toBeUndefined();
    expect(env.AI_PLATFORM_HMAC_SECRET).toBeUndefined();
  });

  it('只設定 URL 或只設定金鑰 → fail-fast（需成對）', () => {
    expect(() => parseEnv({ ...BASE_ENV, AI_PLATFORM_URL: URL })).toThrow('必須成對設定');
    expect(() => parseEnv({ ...BASE_ENV, AI_PLATFORM_HMAC_SECRET: SECRET })).toThrow(
      '必須成對設定',
    );
  });

  it('金鑰長度不足 32 → fail-fast', () => {
    expect(() =>
      parseEnv({ ...BASE_ENV, AI_PLATFORM_URL: URL, AI_PLATFORM_HMAC_SECRET: 'short' }),
    ).toThrow('AI_PLATFORM_HMAC_SECRET');
  });

  it('AI_PLATFORM_HMAC_SECRET 不得等於 JWT_SECRET 或 HUB_BRIDGE_HMAC_SECRET', () => {
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        AI_PLATFORM_URL: URL,
        AI_PLATFORM_HMAC_SECRET: BASE_ENV.JWT_SECRET,
      }),
    ).toThrow('不得等於 JWT_SECRET');
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        AI_PLATFORM_URL: URL,
        AI_PLATFORM_HMAC_SECRET: SECRET,
        HUB_BRIDGE_HMAC_SECRET: SECRET,
      }),
    ).toThrow('不得等於 HUB_BRIDGE_HMAC_SECRET');
  });

  it('兩者皆設定且格式合法 → 解析成功', () => {
    const env = parseEnv({
      ...BASE_ENV,
      AI_PLATFORM_URL: URL,
      AI_PLATFORM_HMAC_SECRET: SECRET,
    });
    expect(env.AI_PLATFORM_URL).toBe(URL);
    expect(env.AI_PLATFORM_HMAC_SECRET).toBe(SECRET);
  });
});
