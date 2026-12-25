import { describe, expect, it } from 'vitest';
import type { Database } from '@comclass/db';
import { SystemCapabilitiesSchema } from '@comclass/contracts';
import { buildApiApp } from '../app.js';
import { deriveSystemCapabilities } from '../modules/system/capabilities.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function makeApp(systemCapabilities?: ReturnType<typeof deriveSystemCapabilities>) {
  return buildApiApp({
    db: {} as Database,
    jwtSecret: SECRET,
    ...(systemCapabilities ? { systemCapabilities } : {}),
  });
}

describe('deriveSystemCapabilities（ADR-026 P1b 推導規則）', () => {
  it('空環境 → ce，learnHub／aiTutor 關閉，橋接與外景恆 true', () => {
    expect(deriveSystemCapabilities({})).toEqual({
      edition: 'ce',
      learnHub: false,
      aiTutor: false,
      crossSchoolBridge: true,
      fieldGuestStream: true,
    });
  });

  it('learnHub 需 HUB_API_URL 與 HUB_BRIDGE_HMAC_SECRET 皆設定', () => {
    expect(
      deriveSystemCapabilities({ HUB_API_URL: 'https://hub.example.com' }).learnHub,
    ).toBe(false);
    expect(
      deriveSystemCapabilities({ HUB_BRIDGE_HMAC_SECRET: 's'.repeat(32) }).learnHub,
    ).toBe(false);
    expect(
      deriveSystemCapabilities({
        HUB_API_URL: 'https://hub.example.com',
        HUB_BRIDGE_HMAC_SECRET: 's'.repeat(32),
      }).learnHub,
    ).toBe(true);
  });

  it('aiTutor 需 AI_BASE_URL 與 LLM_MODEL 皆設定（對齊 createLlmClient 啟用條件）', () => {
    expect(deriveSystemCapabilities({ AI_BASE_URL: 'https://llm.example.com' }).aiTutor).toBe(
      false,
    );
    expect(deriveSystemCapabilities({ LLM_MODEL: 'deepseek-flash' }).aiTutor).toBe(false);
    expect(
      deriveSystemCapabilities({
        AI_BASE_URL: 'https://llm.example.com',
        LLM_MODEL: 'deepseek-flash',
      }).aiTutor,
    ).toBe(true);
  });

  it('aiTutor 亦接受 AI_PLATFORM_URL 與 AI_PLATFORM_HMAC_SECRET 成對設定（ADR-026 P2）', () => {
    expect(
      deriveSystemCapabilities({ AI_PLATFORM_URL: 'http://platform-ai:3006' }).aiTutor,
    ).toBe(false);
    expect(
      deriveSystemCapabilities({ AI_PLATFORM_HMAC_SECRET: 'p'.repeat(32) }).aiTutor,
    ).toBe(false);
    expect(
      deriveSystemCapabilities({
        AI_PLATFORM_URL: 'http://platform-ai:3006',
        AI_PLATFORM_HMAC_SECRET: 'p'.repeat(32),
      }).aiTutor,
    ).toBe(true);
  });

  it('P3 S4：BRIDGE_PLATFORM env（platform 模式）不影響——crossSchoolBridge／fieldGuestStream 恆 true', () => {
    const derived = deriveSystemCapabilities({
      BRIDGE_PLATFORM_URL: 'http://platform-bridge:3007',
      BRIDGE_PLATFORM_HMAC_SECRET: 'b'.repeat(32),
      BRIDGE_DEPLOYMENT_ID: 'deploy-test',
    });
    expect(derived.crossSchoolBridge).toBe(true);
    expect(derived.fieldGuestStream).toBe(true);
  });

  it('edition 沿用 COMCLASS_EDITION', () => {
    expect(deriveSystemCapabilities({ COMCLASS_EDITION: 'platform' }).edition).toBe('platform');
  });
});

describe('GET /api/v1/system/capabilities（公開唯讀）', () => {
  it('未注入 capabilities（預設 env）→ 200 且 ce、learnHub／aiTutor false', async () => {
    const app = makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/system/capabilities' });
    expect(response.statusCode).toBe(200);
    const payload = response.json();
    expect(SystemCapabilitiesSchema.parse(payload)).toEqual(payload);
    expect(payload).toEqual({
      edition: 'ce',
      learnHub: false,
      aiTutor: false,
      crossSchoolBridge: true,
      fieldGuestStream: true,
    });
    await app.close();
  });

  it('設定後（platform＋hub＋ai）→ 200 且能力全開', async () => {
    const app = makeApp(
      deriveSystemCapabilities({
        COMCLASS_EDITION: 'platform',
        HUB_API_URL: 'https://hub.example.com',
        HUB_BRIDGE_HMAC_SECRET: 's'.repeat(32),
        AI_BASE_URL: 'https://llm.example.com',
        LLM_MODEL: 'deepseek-flash',
      }),
    );
    const response = await app.inject({ method: 'GET', url: '/api/v1/system/capabilities' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      edition: 'platform',
      learnHub: true,
      aiTutor: true,
      crossSchoolBridge: true,
      fieldGuestStream: true,
    });
    await app.close();
  });

  it('無需認證：未帶 Authorization 也能取得 200', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/system/capabilities',
      headers: {},
    });
    expect(response.statusCode).toBe(200);
    await app.close();
  });
});
