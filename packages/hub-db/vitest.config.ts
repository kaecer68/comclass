import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    env: {
      HUB_TEST_DATABASE_URL:
        process.env.HUB_TEST_DATABASE_URL ??
        'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test',
    },
  },
});
