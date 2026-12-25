import { z } from 'zod';

export const HubEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3005),
  HUB_DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).optional(),
  HUB_JWT_SECRET: z.string().min(32),
  HUB_BRIDGE_HMAC_SECRET: z.string().min(32),
  S3_ENDPOINT: z.string().min(1).optional(),
  S3_REGION: z.string().min(1).default('garage'),
  HUB_S3_BUCKET: z.string().min(1).default('comclass-hub'),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  CORS_ORIGIN: z.string().min(1).default('http://localhost'),
  CLAMAV_HOST: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
  HUB_API_URL: z.string().optional(),
  PUBLIC_BASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
});

export function parseHubEnv(source: Record<string, string | undefined>) {
  const env = HubEnvSchema.parse(source);
  if (source.JWT_SECRET && source.JWT_SECRET === env.HUB_JWT_SECRET) {
    throw new Error('HUB_JWT_SECRET 不可與校內 JWT_SECRET 相同（ADR-020 隔離）');
  }
  return env;
}
export type HubEnv = z.infer<typeof HubEnvSchema>;

// 相容層：canonicalHubJson 移至 @comclass/wire，這裡保留原匯出。
export { canonicalHubJson } from '@comclass/wire';
