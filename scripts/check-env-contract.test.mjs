import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  missingEnvironmentKeys,
  missingLiveKitTurnContract,
  serviceEnvironmentKeys,
} from './check-env-contract.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const compose = readFileSync(join(root, 'deploy/self-hosted/docker-compose.yml'), 'utf8');
const envExample = readFileSync(
  join(root, 'deploy/self-hosted/.env.self-hosted.example'),
  'utf8',
);

assert.ok(serviceEnvironmentKeys(compose, 'api').includes('ALLOW_REGISTRATION'));
assert.deepEqual(missingEnvironmentKeys(compose, 'api', ['ALLOW_REGISTRATION']), []);
assert.deepEqual(missingEnvironmentKeys(compose, 'worker', ['S3_BUCKET', 'REDIS_URL']), []);
assert.deepEqual(missingEnvironmentKeys(compose, 'realtime', ['ALLOW_REGISTRATION']), [
  'ALLOW_REGISTRATION',
]);
assert.deepEqual(missingLiveKitTurnContract(compose, envExample), []);
assert.ok(
  missingLiveKitTurnContract(
    compose.replaceAll('LIVEKIT_TURN_TLS_PORT', 'MISSING_TURN_PORT'),
    envExample,
  ).includes('compose:LIVEKIT_TURN_TLS_PORT'),
);
console.log('env contract test passed');
