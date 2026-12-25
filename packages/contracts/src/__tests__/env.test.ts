import { describe, expect, it } from 'vitest';
import { parseEnv } from '../index.js';

const baseEnv = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/comclass',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
  S3_ENDPOINT: 'http://localhost:3900',
  S3_REGION: 'garage',
  S3_BUCKET: 'comclass',
  S3_ACCESS_KEY_ID: 'GK-test',
  S3_SECRET_ACCESS_KEY: 'secret',
  CORS_ORIGIN: 'http://localhost',
};

describe('COMCLASS_EDITION 環境契約（ADR-026）', () => {
  it('未設定時預設為 ce', () => {
    expect(parseEnv(baseEnv).COMCLASS_EDITION).toBe('ce');
  });

  it('接受明示 platform', () => {
    expect(parseEnv({ ...baseEnv, COMCLASS_EDITION: 'platform' }).COMCLASS_EDITION).toBe('platform');
  });

  it('拒絕非法值', () => {
    expect(() => parseEnv({ ...baseEnv, COMCLASS_EDITION: 'enterprise' })).toThrow();
  });
});


describe('BRIDGE_PLATFORM 環境契約（ADR-026 P3 S1）', () => {
  const URL = 'http://platform-bridge:3007';
  const SECRET = 'b'.repeat(32);

  it('未設定或空字串時皆為 undefined', () => {
    const unset = parseEnv(baseEnv);
    expect(unset.BRIDGE_PLATFORM_URL).toBeUndefined();
    expect(unset.BRIDGE_PLATFORM_HMAC_SECRET).toBeUndefined();
    const empty = parseEnv({ ...baseEnv, BRIDGE_PLATFORM_URL: '', BRIDGE_PLATFORM_HMAC_SECRET: '' });
    expect(empty.BRIDGE_PLATFORM_URL).toBeUndefined();
    expect(empty.BRIDGE_PLATFORM_HMAC_SECRET).toBeUndefined();
  });

  it('只設定 URL 或只設定金鑰 → fail-fast（需成對）', () => {
    expect(() => parseEnv({ ...baseEnv, BRIDGE_PLATFORM_URL: URL })).toThrow('必須成對設定');
    expect(() => parseEnv({ ...baseEnv, BRIDGE_PLATFORM_HMAC_SECRET: SECRET })).toThrow(
      '必須成對設定',
    );
  });

  it('金鑰長度不足 32 → fail-fast', () => {
    expect(() =>
      parseEnv({ ...baseEnv, BRIDGE_PLATFORM_URL: URL, BRIDGE_PLATFORM_HMAC_SECRET: 'short' }),
    ).toThrow('BRIDGE_PLATFORM_HMAC_SECRET');
  });

  it('金鑰不得等於 JWT_SECRET、HUB_BRIDGE_HMAC_SECRET 或 AI_PLATFORM_HMAC_SECRET', () => {
    expect(() =>
      parseEnv({
        ...baseEnv,
        BRIDGE_PLATFORM_URL: URL,
        BRIDGE_PLATFORM_HMAC_SECRET: baseEnv.JWT_SECRET,
      }),
    ).toThrow('不得等於 JWT_SECRET');
    expect(() =>
      parseEnv({
        ...baseEnv,
        BRIDGE_PLATFORM_URL: URL,
        BRIDGE_PLATFORM_HMAC_SECRET: SECRET,
        HUB_BRIDGE_HMAC_SECRET: SECRET,
      }),
    ).toThrow('不得等於 HUB_BRIDGE_HMAC_SECRET');
    expect(() =>
      parseEnv({
        ...baseEnv,
        BRIDGE_PLATFORM_URL: URL,
        BRIDGE_PLATFORM_HMAC_SECRET: SECRET,
        AI_PLATFORM_URL: URL,
        AI_PLATFORM_HMAC_SECRET: SECRET,
      }),
    ).toThrow('不得等於 AI_PLATFORM_HMAC_SECRET');
  });

  it('兩者皆設定且格式合法 → 解析成功（platform 模式另需 BRIDGE_DEPLOYMENT_ID）', () => {
    const env = parseEnv({
      ...baseEnv,
      BRIDGE_PLATFORM_URL: URL,
      BRIDGE_PLATFORM_HMAC_SECRET: SECRET,
      BRIDGE_DEPLOYMENT_ID: 'deploy-alpha-01',
    });
    expect(env.BRIDGE_PLATFORM_URL).toBe(URL);
    expect(env.BRIDGE_PLATFORM_HMAC_SECRET).toBe(SECRET);
    expect(env.BRIDGE_DEPLOYMENT_ID).toBe('deploy-alpha-01');
  });

  it('S2：platform 模式（已設 URL）必須設定 BRIDGE_DEPLOYMENT_ID；未設 URL 不得單獨設定', () => {
    expect(() =>
      parseEnv({ ...baseEnv, BRIDGE_PLATFORM_URL: URL, BRIDGE_PLATFORM_HMAC_SECRET: SECRET }),
    ).toThrow('必須設定 BRIDGE_DEPLOYMENT_ID');
    expect(() =>
      parseEnv({ ...baseEnv, BRIDGE_DEPLOYMENT_ID: 'deploy-alpha-01' }),
    ).toThrow('不得單獨設定');
    // 不透明代號格式：禁校名／網域／統編樣式。
    expect(() =>
      parseEnv({
        ...baseEnv,
        BRIDGE_PLATFORM_URL: URL,
        BRIDGE_PLATFORM_HMAC_SECRET: SECRET,
        BRIDGE_DEPLOYMENT_ID: '台北市立國中',
      }),
    ).toThrow('BRIDGE_DEPLOYMENT_ID');
    expect(() =>
      parseEnv({
        ...baseEnv,
        BRIDGE_PLATFORM_URL: URL,
        BRIDGE_PLATFORM_HMAC_SECRET: SECRET,
        BRIDGE_DEPLOYMENT_ID: 'a'.repeat(65),
      }),
    ).toThrow('BRIDGE_DEPLOYMENT_ID');
  });
});
