import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  liveKitTurnTlsPortMapping,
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
assert.ok(serviceEnvironmentKeys(compose, 'api').includes('LIVEKIT_TURN_TLS_PORT'));
assert.deepEqual(missingEnvironmentKeys(compose, 'api', ['LIVEKIT_TURN_TLS_PORT']), []);
assert.deepEqual(missingLiveKitTurnContract(compose, envExample), []);
assert.equal(
  liveKitTurnTlsPortMapping(compose),
  '${LIVEKIT_TURN_TLS_HOST_PORT:-5349}:${LIVEKIT_TURN_TLS_HOST_PORT:-5349}/tcp',
);
assert.ok(!liveKitTurnTlsPortMapping(compose).includes('${LIVEKIT_TURN_TLS_PORT'));
assert.ok(
  missingLiveKitTurnContract(
    compose.replaceAll('LIVEKIT_TURN_TLS_PORT', 'MISSING_TURN_PORT'),
    envExample,
  ).includes('compose:LIVEKIT_TURN_TLS_PORT'),
);
assert.ok(
  missingLiveKitTurnContract(
    compose.replace(
      '      LIVEKIT_TURN_TLS_PORT: ${LIVEKIT_TURN_TLS_PORT:-0}\n',
      '',
    ),
    envExample,
  ).includes('api:LIVEKIT_TURN_TLS_PORT'),
);
console.log('env contract test passed');
