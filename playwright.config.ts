import { defineConfig, devices } from '@playwright/test';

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
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_SECRET: 'test-secret-must-be-at-least-32-chars!!',
  S3_ENDPOINT: 'http://127.0.0.1:3900',
  S3_REGION: 'garage',
  S3_BUCKET: 'comclass',
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? 'test-key',
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? 'test-secret',
  CORS_ORIGIN: 'http://127.0.0.1:5173',
  PORT: '3001',
  REALTIME_PORT: '3002',
  HUB_API_URL: 'http://127.0.0.1:3005',
  HUB_BRIDGE_HMAC_SECRET: hubBridgeSecret,
  BYOK_MASTER_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
};

const hubBackendEnv = {
  ...backendEnv,
  PORT: '3005',
  HUB_DATABASE_URL: hubDatabaseUrl,
  HUB_JWT_SECRET: hubJwtSecret,
  HUB_BRIDGE_HMAC_SECRET: hubBridgeSecret,
  BYOK_MASTER_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
  HUB_S3_BUCKET: 'comclass-hub',
};

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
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
      url: 'http://127.0.0.1:3001/healthz',
      reuseExistingServer: false,
      timeout: 60_000,
      env: backendEnv,
    },
    {
      command: 'pnpm --filter @comclass/realtime build && pnpm --filter @comclass/realtime start',
      url: 'http://127.0.0.1:3002/healthz',
      reuseExistingServer: false,
      timeout: 60_000,
      env: backendEnv,
    },
    {
      command: 'pnpm --filter @comclass/hub-api build && pnpm --filter @comclass/hub-api start',
      url: 'http://127.0.0.1:3005/healthz',
      reuseExistingServer: false,
      timeout: 60_000,
      env: hubBackendEnv,
    },
    {
      command:
        'pnpm --filter @comclass/web build && pnpm --filter @comclass/web exec vite preview --host 127.0.0.1 --port 5173',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
