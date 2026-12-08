import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingEnvironmentKeys, serviceEnvironmentKeys } from './check-env-contract.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const compose = readFileSync(join(root, 'deploy/self-hosted/docker-compose.yml'), 'utf8');

assert.ok(serviceEnvironmentKeys(compose, 'api').includes('ALLOW_REGISTRATION'));
assert.deepEqual(missingEnvironmentKeys(compose, 'api', ['ALLOW_REGISTRATION']), []);
assert.deepEqual(missingEnvironmentKeys(compose, 'worker', ['S3_BUCKET', 'REDIS_URL']), []);
assert.deepEqual(missingEnvironmentKeys(compose, 'realtime', ['ALLOW_REGISTRATION']), [
  'ALLOW_REGISTRATION',
]);
console.log('env contract test passed');
