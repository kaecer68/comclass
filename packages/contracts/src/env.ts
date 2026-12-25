import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  COMCLASS_EDITION: z.enum(['ce', 'platform']).default('ce'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  WHITEBOARD_REDIS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  JWT_SECRET: z.string().min(32),
  S3_ENDPOINT: z.string().min(1),
  S3_PUBLIC_ENDPOINT: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  CLAMAV_HOST: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
  MEDIA_RETENTION_DAYS: z.coerce.number().int().positive().default(30),
  MEDIA_REQUIRE_REVIEW: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  CORS_ORIGIN: z.string().min(1),
  ALLOW_REGISTRATION: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  PUBLIC_BASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  OIDC_REDIRECT_BASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  OIDC_DEFAULT_ORG_SLUG: z.string().optional(),
  OIDC_DEFAULT_ROLE: z.enum(['teacher', 'student']).default('student'),
  OIDC_ALLOWED_EMAIL_DOMAINS: z.string().default(''),
  OIDC_GOOGLE_CLIENT_ID: z.string().optional(),
  OIDC_GOOGLE_CLIENT_SECRET: z.string().optional(),
  OIDC_MICROSOFT_CLIENT_ID: z.string().optional(),
  OIDC_MICROSOFT_CLIENT_SECRET: z.string().optional(),
  OIDC_MICROSOFT_ISSUER: z.string().optional(),
  OIDC_GENERIC_CLIENT_ID: z.string().optional(),
  OIDC_GENERIC_CLIENT_SECRET: z.string().optional(),
  OIDC_GENERIC_ISSUER: z.string().optional(),
  OIDC_GENERIC_SCOPES: z.string().optional(),
  OIDC_DEX_CLIENT_ID: z.string().default('comclass'),
  OIDC_DEX_CLIENT_SECRET: z.string().optional(),
  OIDC_DEX_ISSUER: z.string().default('http://127.0.0.1:5556/dex'),
  OIDC_EDUCLOUD_CLIENT_ID: z.string().optional(),
  OIDC_EDUCLOUD_CLIENT_SECRET: z.string().optional(),
  OIDC_EDUCLOUD_ISSUER: z.string().optional(),
  OIDC_EDUCLOUD_SCOPES: z.string().optional(),
  OIDC_CLAIMS_MAPPING_JSON: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().optional(),
  ),
  INTEGRATION_ALLOWED_HOSTS: z.string().optional(),
  GOOGLE_DRIVE_CLIENT_ID: z.string().optional(),
  GOOGLE_DRIVE_CLIENT_SECRET: z.string().optional(),
  ONEDRIVE_CLIENT_ID: z.string().optional(),
  ONEDRIVE_CLIENT_SECRET: z.string().optional(),
  AI_BASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  AI_API_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  LLM_MODEL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  AI_PLATFORM_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  AI_PLATFORM_HMAC_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
  BRIDGE_PLATFORM_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  BRIDGE_PLATFORM_HMAC_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
  /** ADR-026 P3 S2：CE 部署對 platform-bridge 的不透明代號（platform 模式必填）。 */
  BRIDGE_DEPLOYMENT_ID: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/, 'BRIDGE_DEPLOYMENT_ID 必須為不透明代號（英數、_、-，1–64 字元）')
      .optional(),
  ),
  VISION_MODEL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  EMBEDDING_BASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  EMBEDDING_MODEL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  EMBEDDING_API_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  BYOK_MASTER_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().optional(),
  ),
  IMPACT_SIGNING_PRIVATE_KEY_B64: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  LIVEKIT_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  LIVEKIT_API_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  LIVEKIT_API_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  LIVEKIT_TURN_TLS_PORT: z.preprocess(
    (value) => (value === '' || value === undefined ? '0' : value),
    z.coerce.number().int().min(0).max(65535),
  ),
  LIVEKIT_TURN_EXTERNAL_TLS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LIVEKIT_TURN_CERT_FILE: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  LIVEKIT_TURN_KEY_FILE: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  LIVEKIT_EGRESS_LOCAL_PREFIX: z.string().min(1).default('/out'),
  EGRESS_OUTPUT_DIR: z.string().min(1).optional(),
  STT_BASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
  STT_API_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  STT_MODEL: z.string().min(1).default('whisper-1'),
  STT_LANGUAGE: z.string().min(1).default('zh'),
  PORT: z.coerce.number().int().positive().default(3001),
  REALTIME_PORT: z.coerce.number().int().positive().default(3002),
  HUB_DATABASE_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  HUB_S3_BUCKET: z.string().min(1).default('comclass-hub'),
  HUB_BRIDGE_HMAC_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
  HUB_JWT_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
  HUB_API_URL: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url().optional(),
  ),
}).superRefine((env, ctx) => {
  if (Boolean(env.AI_PLATFORM_URL) !== Boolean(env.AI_PLATFORM_HMAC_SECRET)) {
    ctx.addIssue({
      code: 'custom',
      message: 'AI_PLATFORM_URL 與 AI_PLATFORM_HMAC_SECRET 必須成對設定',
      path: [env.AI_PLATFORM_URL ? 'AI_PLATFORM_HMAC_SECRET' : 'AI_PLATFORM_URL'],
    });
  }
  if (env.AI_PLATFORM_HMAC_SECRET) {
    if (env.AI_PLATFORM_HMAC_SECRET === env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        message: 'AI_PLATFORM_HMAC_SECRET 不得等於 JWT_SECRET',
        path: ['AI_PLATFORM_HMAC_SECRET'],
      });
    }
    if (
      env.HUB_BRIDGE_HMAC_SECRET &&
      env.AI_PLATFORM_HMAC_SECRET === env.HUB_BRIDGE_HMAC_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'AI_PLATFORM_HMAC_SECRET 不得等於 HUB_BRIDGE_HMAC_SECRET',
        path: ['AI_PLATFORM_HMAC_SECRET'],
      });
    }
  }
  if (Boolean(env.BRIDGE_PLATFORM_URL) !== Boolean(env.BRIDGE_PLATFORM_HMAC_SECRET)) {
    ctx.addIssue({
      code: 'custom',
      message: 'BRIDGE_PLATFORM_URL 與 BRIDGE_PLATFORM_HMAC_SECRET 必須成對設定',
      path: [env.BRIDGE_PLATFORM_URL ? 'BRIDGE_PLATFORM_HMAC_SECRET' : 'BRIDGE_PLATFORM_URL'],
    });
  }
  if (env.BRIDGE_PLATFORM_URL && !env.BRIDGE_DEPLOYMENT_ID) {
    ctx.addIssue({
      code: 'custom',
      message: 'platform 模式（已設 BRIDGE_PLATFORM_URL）必須設定 BRIDGE_DEPLOYMENT_ID',
      path: ['BRIDGE_DEPLOYMENT_ID'],
    });
  }
  if (env.BRIDGE_DEPLOYMENT_ID && !env.BRIDGE_PLATFORM_URL) {
    ctx.addIssue({
      code: 'custom',
      message: 'BRIDGE_DEPLOYMENT_ID 僅於 platform 模式（已設 BRIDGE_PLATFORM_URL）使用，不得單獨設定',
      path: ['BRIDGE_DEPLOYMENT_ID'],
    });
  }
  if (env.BRIDGE_PLATFORM_HMAC_SECRET) {
    if (env.BRIDGE_PLATFORM_HMAC_SECRET === env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        message: 'BRIDGE_PLATFORM_HMAC_SECRET 不得等於 JWT_SECRET',
        path: ['BRIDGE_PLATFORM_HMAC_SECRET'],
      });
    }
    if (
      env.HUB_BRIDGE_HMAC_SECRET &&
      env.BRIDGE_PLATFORM_HMAC_SECRET === env.HUB_BRIDGE_HMAC_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'BRIDGE_PLATFORM_HMAC_SECRET 不得等於 HUB_BRIDGE_HMAC_SECRET',
        path: ['BRIDGE_PLATFORM_HMAC_SECRET'],
      });
    }
    if (
      env.AI_PLATFORM_HMAC_SECRET &&
      env.BRIDGE_PLATFORM_HMAC_SECRET === env.AI_PLATFORM_HMAC_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'BRIDGE_PLATFORM_HMAC_SECRET 不得等於 AI_PLATFORM_HMAC_SECRET',
        path: ['BRIDGE_PLATFORM_HMAC_SECRET'],
      });
    }
  }
});

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    const fields = result.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new Error(`環境變數驗證失敗：${fields}`);
  }
  return result.data;
}
