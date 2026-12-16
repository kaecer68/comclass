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

const required = {
  api: [
    'NODE_ENV',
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
  ],
};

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
  if (!serviceEnvironmentKeys(source, 'api').includes('LIVEKIT_TURN_TLS_PORT')) {
    missing.push('api:LIVEKIT_TURN_TLS_PORT');
  }
  if (!source.includes('./certs:/etc/livekit/certs:ro')) missing.push('compose-volume:./certs');
  return missing;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failed = false;
  for (const [service, keys] of Object.entries(required)) {
    const missing = missingEnvironmentKeys(compose, service, keys);
    if (missing.length > 0) {
      failed = true;
      console.error(`${service} missing Compose env: ${missing.join(', ')}`);
    }
  }
  const turnMissing = missingLiveKitTurnContract(compose, envExample);
  if (turnMissing.length > 0) {
    failed = true;
    console.error(`livekit turn missing contract: ${turnMissing.join(', ')}`);
  }
  if (failed) process.exit(1);
  console.log('env contract passed');
}
