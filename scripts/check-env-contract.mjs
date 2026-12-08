import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const compose = readFileSync(
  join(root, 'deploy/self-hosted/docker-compose.yml'),
  'utf8',
);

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failed = false;
  for (const [service, keys] of Object.entries(required)) {
    const missing = missingEnvironmentKeys(compose, service, keys);
    if (missing.length > 0) {
      failed = true;
      console.error(`${service} missing Compose env: ${missing.join(', ')}`);
    }
  }
  if (failed) process.exit(1);
  console.log('env contract passed');
}
