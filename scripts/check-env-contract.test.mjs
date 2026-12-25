import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  liveKitTurnTlsPortMapping,
  missingEditionContract,
  missingEnvironmentKeys,
  missingLiveKitTurnContract,
  missingServiceEnvironmentKeys,
  serviceEnvironmentKeys,
  serviceExists,
  validateEnvironmentContract,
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

if (serviceExists(compose, 'hub-api')) {
  assert.deepEqual(
    missingEnvironmentKeys(compose, 'hub-api', [
      'PORT',
      'HUB_DATABASE_URL',
      'HUB_JWT_SECRET',
      'HUB_BRIDGE_HMAC_SECRET',
      'HUB_S3_BUCKET',
    ]),
    [],
  );
  assert.ok(serviceEnvironmentKeys(compose, 'worker').includes('HUB_DATABASE_URL'));
  assert.ok(serviceEnvironmentKeys(compose, 'worker').includes('HUB_S3_BUCKET'));
  assert.ok(serviceEnvironmentKeys(compose, 'api').includes('HUB_BRIDGE_HMAC_SECRET'));
  assert.ok(serviceEnvironmentKeys(compose, 'api').includes('HUB_API_URL'));
  assert.match(envExample, /^HUB_JWT_SECRET=/m);
  assert.match(envExample, /^HUB_BRIDGE_HMAC_SECRET=/m);
  assert.match(envExample, /^HUB_S3_BUCKET=comclass-hub$/m);
}

assert.ok(serviceEnvironmentKeys(compose, 'api').includes('COMCLASS_EDITION'));
assert.deepEqual(missingEnvironmentKeys(compose, 'api', ['COMCLASS_EDITION']), []);
assert.match(envExample, /^COMCLASS_EDITION=ce$/m);
assert.deepEqual(missingEditionContract(compose, envExample), []);
assert.deepEqual(missingEditionContract(compose.replaceAll('${COMCLASS_EDITION', '${MISSING_EDITION'), envExample), [
  'compose:COMCLASS_EDITION',
]);
assert.deepEqual(missingEditionContract(compose, envExample.replace(/^COMCLASS_EDITION=.*$/m, '')), [
  'example:COMCLASS_EDITION',
]);

if (serviceExists(compose, 'platform-bridge')) {
  assert.ok(serviceEnvironmentKeys(compose, 'api').includes('BRIDGE_PLATFORM_URL'));
  assert.ok(serviceEnvironmentKeys(compose, 'api').includes('BRIDGE_PLATFORM_HMAC_SECRET'));
  assert.deepEqual(
    missingEnvironmentKeys(compose, 'platform-bridge', [
      'NODE_ENV',
      'PORT',
      'BRIDGE_PLATFORM_HMAC_SECRET',
      'BRIDGE_DATABASE_URL',
    ]),
    [],
  );
  assert.deepEqual(missingEnvironmentKeys(compose, 'platform-bridge', ['MISSING_BRIDGE_KEY']), [
    'MISSING_BRIDGE_KEY',
  ]);
  assert.match(envExample, /^# BRIDGE_PLATFORM_URL=/m);
  assert.match(envExample, /^# BRIDGE_PLATFORM_HMAC_SECRET=/m);
}

assert.equal(serviceExists(compose, 'api'), true);
assert.equal(serviceExists(compose, 'realtime'), true);
assert.equal(serviceExists(compose, 'worker'), true);
assert.deepEqual(validateEnvironmentContract(compose, envExample), []);

function withoutService(source, service) {
  const pattern = new RegExp(
    String.raw`\n {2}${service}:\n[\s\S]*?(?=\n {2}[a-zA-Z0-9_-]+:\n|\nvolumes:\n|$)`,
  );
  return source.replace(pattern, '\n');
}

const mirrorCompose = withoutService(withoutService(compose, 'hub-api'), 'platform-bridge');
assert.equal(serviceExists(mirrorCompose, 'hub-api'), false);
assert.equal(serviceExists(mirrorCompose, 'platform-bridge'), false);
assert.deepEqual(validateEnvironmentContract(mirrorCompose, envExample), []);

// 缺 service 時，api/worker 上相依該 service 的必填金鑰一併略過。
const strippedMirrorCompose = mirrorCompose
  .replace(/^ {6}HUB_API_URL:.*\n/m, '')
  .replace(/^ {6}HUB_BRIDGE_HMAC_SECRET:.*\n/m, '')
  .replace(/^ {6}BRIDGE_PLATFORM_URL:.*\n/m, '')
  .replace(/^ {6}BRIDGE_PLATFORM_HMAC_SECRET:.*\n/m, '')
  .replace(/^ {6}BRIDGE_DEPLOYMENT_ID:.*\n/m, '')
  .replace(/^ {6}HUB_DATABASE_URL:.*\n/m, '')
  .replace(/^ {6}HUB_S3_BUCKET:.*\n/m, '');
assert.deepEqual(validateEnvironmentContract(strippedMirrorCompose, envExample), []);

// service 存在時仍強制檢查必填金鑰（合成 Compose 片段，避免依賴母倉是否含 hub-api）。
const syntheticCompose = [
  'services:',
  '  hub-api:',
  '    image: test',
  '    environment:',
  '      NODE_ENV: test',
  '      PORT: 3005',
  '      HUB_JWT_SECRET: secret',
  '  api:',
  '    environment:',
  '      PORT: 3001',
  'volumes:',
  '',
].join('\n');
assert.deepEqual(
  missingServiceEnvironmentKeys(syntheticCompose, 'hub-api', ['NODE_ENV', 'PORT', 'HUB_JWT_SECRET']),
  [],
);
assert.deepEqual(
  missingServiceEnvironmentKeys(syntheticCompose, 'hub-api', ['NODE_ENV', 'PORT', 'MISSING_KEY']),
  ['MISSING_KEY'],
);
assert.deepEqual(missingServiceEnvironmentKeys(syntheticCompose, 'platform-bridge', ['PORT']), []);
const brokenMirror = mirrorCompose.replace('      PORT: 3001\n', '');
assert.ok(
  validateEnvironmentContract(brokenMirror, envExample).some(
    (message) => message.startsWith('api missing Compose env:') && message.includes('PORT'),
  ),
);

// 核心 service（api/realtime/worker）缺少時必須失敗。
const noApiCompose = withoutService(compose, 'api');
assert.ok(
  validateEnvironmentContract(noApiCompose, envExample).includes('missing Compose service: api'),
);

console.log('env contract test passed');
