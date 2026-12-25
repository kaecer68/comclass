import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const compose = readFileSync(
  join(root, 'deploy/self-hosted/docker-compose.yml'),
  'utf8',
);
const envExample = readFileSync(
  join(root, 'deploy/self-hosted/.env.self-hosted.example'),
  'utf8',
);

export const requiredLiveKitTurnKeys = [
  'LIVEKIT_TURN_TLS_PORT',
  'LIVEKIT_TURN_TLS_HOST_PORT',
  'LIVEKIT_TURN_EXTERNAL_TLS',
  'LIVEKIT_TURN_CERT_FILE',
  'LIVEKIT_TURN_KEY_FILE',
];

export const requiredLiveKitTurnConfigFields = [
  'tls_port',
  'external_tls',
  'cert_file',
  'key_file',
];

export const requiredEditionKeys = ['COMCLASS_EDITION'];

export const requiredServices = ['api', 'realtime', 'worker'];

/** 跨服務金鑰：只有相依的 service 存在時才要求（公開 CE 鏡像會移除 hub/platform 服務段）。 */
const serviceDependentKeys = {
  api: {
    HUB_API_URL: 'hub-api',
    HUB_BRIDGE_HMAC_SECRET: 'hub-api',
    BRIDGE_PLATFORM_URL: 'platform-bridge',
    BRIDGE_PLATFORM_HMAC_SECRET: 'platform-bridge',
    BRIDGE_DEPLOYMENT_ID: 'platform-bridge',
  },
  worker: {
    HUB_DATABASE_URL: 'hub-api',
    HUB_S3_BUCKET: 'hub-api',
  },
};

const required = {
  api: [
    'NODE_ENV',
    'COMCLASS_EDITION',
    'PORT',
    'DATABASE_URL',
    'REDIS_URL',
    'JWT_SECRET',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'CORS_ORIGIN',
    'ALLOW_REGISTRATION',
    'LIVEKIT_TURN_TLS_PORT',
    'HUB_API_URL',
    'HUB_BRIDGE_HMAC_SECRET',
    'BRIDGE_PLATFORM_URL',
    'BRIDGE_PLATFORM_HMAC_SECRET',
    'BRIDGE_DEPLOYMENT_ID',
  ],
  'platform-bridge': [
    'NODE_ENV',
    'PORT',
    'BRIDGE_PLATFORM_HMAC_SECRET',
    'BRIDGE_DATABASE_URL',
  ],
  'hub-api': [
    'NODE_ENV',
    'PORT',
    'HUB_DATABASE_URL',
    'REDIS_URL',
    'HUB_JWT_SECRET',
    'HUB_BRIDGE_HMAC_SECRET',
    'S3_ENDPOINT',
    'S3_REGION',
    'HUB_S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'CORS_ORIGIN',
  ],
  realtime: [
    'NODE_ENV',
    'REALTIME_PORT',
    'DATABASE_URL',
    'REDIS_URL',
    'JWT_SECRET',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'CORS_ORIGIN',
  ],
  worker: [
    'NODE_ENV',
    'DATABASE_URL',
    'REDIS_URL',
    'JWT_SECRET',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'CORS_ORIGIN',
    'HUB_DATABASE_URL',
    'HUB_S3_BUCKET',
  ],
};

export function serviceExists(source, service) {
  return new RegExp(`(?:^|\\n) {2}${service}:\\n`).test(source);
}

export function serviceEnvironmentKeys(source, service) {
  const block = source.match(
    new RegExp(`\\n  ${service}:\\n([\\s\\S]*?)(?=\\n  [a-zA-Z0-9_-]+:\\n|$)`),
  );
  if (!block) throw new Error(`找不到 Compose service: ${service}`);
  const environment = block[1].match(/\n {4}environment:\n([\s\S]*?)(?=\n {4}[a-zA-Z0-9_-]+:|$)/);
  if (!environment) return [];
  return [...environment[1].matchAll(/(?:^|\n) {6}([A-Z0-9_]+):/g)].map((match) => match[1]);
}

export function missingEnvironmentKeys(source, service, keys = required[service]) {
  const actual = new Set(serviceEnvironmentKeys(source, service));
  return keys.filter((key) => !actual.has(key));
}

export function missingServiceEnvironmentKeys(source, service, keys = required[service]) {
  if (!serviceExists(source, service)) return [];
  const dependent = serviceDependentKeys[service] ?? {};
  const applicable = keys.filter((key) => {
    const dependency = dependent[key];
    return !dependency || serviceExists(source, dependency);
  });
  return missingEnvironmentKeys(source, service, applicable);
}

export function liveKitTurnTlsPortMapping(source) {
  const block = source.match(
    /\n {2}livekit:\n([\s\S]*?)(?=\n {2}[a-zA-Z0-9_-]+:\n|$)/,
  );
  if (!block) return null;
  const mapping = block[1].match(/\n {6}- "([^"]*LIVEKIT_TURN_TLS[^"]*)"/);
  return mapping?.[1] ?? null;
}

export function missingLiveKitTurnContract(source, example) {
  const missing = [];
  for (const key of requiredLiveKitTurnKeys) {
    if (!source.includes(`\${${key}`)) missing.push(`compose:${key}`);
    if (!new RegExp(`^${key}=`, 'm').test(example)) missing.push(`example:${key}`);
  }
  for (const field of requiredLiveKitTurnConfigFields) {
    if (!new RegExp(`^ {10}${field}:`, 'm').test(source)) missing.push(`compose-field:${field}`);
  }
  const portMapping = liveKitTurnTlsPortMapping(source);
  if (!portMapping || !portMapping.includes('LIVEKIT_TURN_TLS_HOST_PORT')) {
    missing.push('compose-port:LIVEKIT_TURN_TLS_HOST_PORT');
  }
  if (portMapping && portMapping.includes('${LIVEKIT_TURN_TLS_PORT')) {
    missing.push('compose-port:unsafe-LIVEKIT_TURN_TLS_PORT');
  }
  if (
    serviceExists(source, 'api') &&
    !serviceEnvironmentKeys(source, 'api').includes('LIVEKIT_TURN_TLS_PORT')
  ) {
    missing.push('api:LIVEKIT_TURN_TLS_PORT');
  }
  if (!source.includes('./certs:/etc/livekit/certs:ro')) missing.push('compose-volume:./certs');
  return missing;
}

export function missingEditionContract(source, example) {
  const missing = [];
  for (const key of requiredEditionKeys) {
    if (!source.includes(`\${${key}`)) missing.push(`compose:${key}`);
    if (!new RegExp(`^${key}=`, 'm').test(example)) missing.push(`example:${key}`);
  }
  return missing;
}

const hubKeys = [
  'HUB_DB_NAME',
  'HUB_APP_DB_USER',
  'HUB_APP_DB_PASSWORD',
  'HUB_JWT_SECRET',
  'HUB_BRIDGE_HMAC_SECRET',
  'HUB_S3_BUCKET',
  'HUB_DOMAIN',
];

const oidcEducloudKeys = [
  'OIDC_EDUCLOUD_CLIENT_ID',
  'OIDC_EDUCLOUD_CLIENT_SECRET',
  'OIDC_EDUCLOUD_ISSUER',
  'OIDC_EDUCLOUD_SCOPES',
  'OIDC_CLAIMS_MAPPING_JSON',
];

const cloudByosKeys = [
  'GOOGLE_DRIVE_CLIENT_ID',
  'GOOGLE_DRIVE_CLIENT_SECRET',
  'ONEDRIVE_CLIENT_ID',
  'ONEDRIVE_CLIENT_SECRET',
];

/**
 * 驗證 Compose 與 .env 範例契約。缺少 hub-api／platform-bridge 服務段（公開 CE 鏡像）
 * 時略過對應 service 的必填檢查；api／realtime／worker 仍必須存在。
 */
export function validateEnvironmentContract(source, example) {
  const errors = [];
  for (const service of requiredServices) {
    if (!serviceExists(source, service)) errors.push(`missing Compose service: ${service}`);
  }
  for (const [service, keys] of Object.entries(required)) {
    const missing = missingServiceEnvironmentKeys(source, service, keys);
    if (missing.length > 0) {
      errors.push(`${service} missing Compose env: ${missing.join(', ')}`);
    }
  }
  const turnMissing = missingLiveKitTurnContract(source, example);
  if (turnMissing.length > 0) {
    errors.push(`livekit turn missing contract: ${turnMissing.join(', ')}`);
  }
  const editionMissing = missingEditionContract(source, example);
  if (editionMissing.length > 0) {
    errors.push(`edition env missing contract: ${editionMissing.join(', ')}`);
  }
  if (serviceExists(source, 'hub-api')) {
    const hubMissing = hubKeys.filter(
      (key) => !new RegExp(`^${key}=`, 'm').test(example) || !source.includes(`\${${key}`),
    );
    if (hubMissing.length > 0) {
      errors.push(`hub env missing contract: ${hubMissing.join(', ')}`);
    }
  }
  const oidcMissing = oidcEducloudKeys.filter(
    (key) => !new RegExp(`^${key}=`, 'm').test(example) || !source.includes(`\${${key}`),
  );
  if (oidcMissing.length > 0) {
    errors.push(`oidc env missing contract: ${oidcMissing.join(', ')}`);
  }
  if (
    !/^INTEGRATION_ALLOWED_HOSTS=/m.test(example) ||
    !source.includes('${INTEGRATION_ALLOWED_HOSTS')
  ) {
    errors.push('integration allowed hosts env missing contract');
  }
  const cloudByosMissing = cloudByosKeys.filter(
    (key) => !new RegExp(`^${key}=`, 'm').test(example) || !source.includes(`\${${key}`),
  );
  if (cloudByosMissing.length > 0) {
    errors.push(`cloud byos env missing contract: ${cloudByosMissing.join(', ')}`);
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const errors = validateEnvironmentContract(compose, envExample);
  if (errors.length > 0) {
    for (const message of errors) console.error(message);
    process.exit(1);
  }
  console.log('env contract passed');
}
