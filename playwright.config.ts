import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// 公開 CE 鏡像不含 apps/hub-api 與 packages/hub-db；缺少時不啟動 Hub webServer，
// 並略過依賴 Hub 種子資料的 E2E 規格（完整母倉行為不變）。
const hasHubApi = existsSync(resolve(__dirname, 'apps/hub-api'));
const hasHubRuntime =
  hasHubApi && existsSync(resolve(__dirname, 'packages/hub-db/scripts/seed-demo.mjs'));
const hubOnlyE2eSpecs = [
  '**/hub-free.spec.ts',
  '**/hub-free-responsive.spec.ts',
  '**/brand-landing-hub-funnel.spec.ts',
  '**/brand-landing-responsive.spec.ts',
  '**/landing-preview-capture.spec.ts',
];

// 預設值即本機開發慣例；CI（macOS self-hosted）以 E2E_* 環境變數改寫 port。
const apiBase = process.env.E2E_API_BASE ?? 'http://127.0.0.1:3001';
const realtimeBase = process.env.E2E_REALTIME_BASE ?? 'http://127.0.0.1:3002';
const hubApiBase = process.env.E2E_HUB_API_BASE ?? 'http://127.0.0.1:3005';
const webBase = process.env.E2E_WEB_BASE ?? 'http://127.0.0.1:5173';
const s3Endpoint = process.env.E2E_S3_ENDPOINT ?? 'http://127.0.0.1:3900';
const portOf = (url: string) => new URL(url).port;
const webUrl = new URL(webBase);

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';

const hubDatabaseUrl =
  process.env.HUB_TEST_DATABASE_URL ??
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const hubBridgeSecret = 'hub-bridge-hmac-secret-at-least-32-chars-1234';
const hubJwtSecret = 'hub-jwt-secret-at-least-32-chars-1234';

const backendEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: databaseUrl,
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379',
  JWT_SECRET: 'test-secret-must-be-at-least-32-chars!!',
  S3_ENDPOINT: s3Endpoint,
  S3_REGION: 'garage',
  S3_BUCKET: 'comclass',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'test-key',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'test-secret',
  CORS_ORIGIN: webBase,
  PORT: portOf(apiBase),
  REALTIME_PORT: portOf(realtimeBase),
  HUB_API_URL: hubApiBase,
  HUB_BRIDGE_HMAC_SECRET: hubBridgeSecret,
  // E2E 驗證的是平台版體驗（system capabilities 全開）。
  // AI_BASE_URL 指向不可達埠號：LLM 連線被拒 → null → 降級模板，
  // 與原本 llm=null 行為完全一致（見 packages/contracts/src/ai-llm.ts catch 分支
  // 與 modules/ai/tutor.ts 的 raw===null 降級分支）。
  COMCLASS_EDITION: 'platform',
  AI_BASE_URL: 'http://127.0.0.1:9/v1',
  LLM_MODEL: 'e2e-degraded-model',
  BYOK_MASTER_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
};

const hubBackendEnv = {
  ...backendEnv,
  PORT: portOf(hubApiBase),
  HUB_DATABASE_URL: hubDatabaseUrl,
  HUB_JWT_SECRET: hubJwtSecret,
  HUB_BRIDGE_HMAC_SECRET: hubBridgeSecret,
  BYOK_MASTER_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
  HUB_S3_BUCKET: 'comclass-hub',
};

export default defineConfig({
  testDir: './tests/e2e',
  ...(hasHubRuntime ? {} : { testIgnore: hubOnlyE2eSpecs }),
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: webBase,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
    },
    {
      name: 'webkit-fcp',
      testMatch: /fcp\.spec\.ts$/,
      use: {
        ...devices['iPad Mini'],
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @comclass/api build && pnpm --filter @comclass/api start',
      url: `${apiBase}/healthz`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: backendEnv,
    },
    {
      command: 'pnpm --filter @comclass/realtime build && pnpm --filter @comclass/realtime start',
      url: `${realtimeBase}/healthz`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: backendEnv,
    },
    ...(hasHubApi
      ? [
          {
            command:
              'pnpm --filter @comclass/hub-api build && pnpm --filter @comclass/hub-api start',
            url: `${hubApiBase}/healthz`,
            reuseExistingServer: false,
            timeout: 60_000,
            env: hubBackendEnv,
          },
        ]
      : []),
    {
      command: `pnpm --filter @comclass/web build && pnpm --filter @comclass/web exec vite preview --host ${webUrl.hostname} --port ${portOf(webBase)}`,
      url: webBase,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
