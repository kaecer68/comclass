import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PUBLIC_TEMPLATE_FILES,
  WORKFLOW_SELF_HOSTED_PATH_TOKENS,
  buildSnapshot,
  isMirrorIncluded,
  parseArgs,
  parseLsRemoteMainSha,
  pushArguments,
  transformCaddyfile,
  transformCiYaml,
  transformCompose,
  transformDeployLocal,
  transformEnvExample,
  transformImagesYaml,
  transformPackageJson,
  transformRestoreScript,
  transformWorkflowYaml,
  transformWorkspaceYaml,
} from './mirror-public.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

assert.equal(isMirrorIncluded('apps/api/src/index.ts'), true);
assert.equal(isMirrorIncluded('packages/contracts/package.json'), true);
assert.equal(isMirrorIncluded('packages/hub-db/package.json'), false);
assert.equal(isMirrorIncluded('apps/hub-api/src/index.ts'), false);
assert.equal(isMirrorIncluded('platform/ai/src/index.ts'), false);
assert.equal(isMirrorIncluded('docs/support/faq.md'), true);
assert.equal(isMirrorIncluded('docs/SSOT.md'), false);
assert.equal(isMirrorIncluded('AGENTS.md'), false);
assert.equal(isMirrorIncluded('scripts/public-templates/README.md'), false);
assert.equal(isMirrorIncluded('scripts/public-templates/CLA.md'), false);
assert.equal(isMirrorIncluded('scripts/mirror-public.mjs'), true);
assert.equal(isMirrorIncluded('scripts/eval-ai-tutor.ts'), false);
assert.equal(isMirrorIncluded('scripts/m7b6-verify/run.ts'), false);
assert.equal(isMirrorIncluded('scripts/m7b6-verify'), false);
assert.equal(isMirrorIncluded('scripts/security-audit-m10.mjs'), false);
assert.equal(isMirrorIncluded('scripts/security-audit-m10.test.mjs'), false);
assert.equal(isMirrorIncluded('apps/api/src/__tests__/m6-c-eval-dataset.test.ts'), false);
assert.equal(isMirrorIncluded('.github/workflows/support-ingest.yml'), false);
assert.equal(isMirrorIncluded('.github/workflows/demo-e2e-smoke.yml'), false);
assert.equal(isMirrorIncluded('.github/workflows/public-mirror.yml'), false);
assert.equal(isMirrorIncluded('playwright.demo.config.ts'), false);
assert.equal(isMirrorIncluded('tests/e2e-demo/smoke.spec.ts'), false);
assert.equal(isMirrorIncluded('tests/e2e-demo/'), false);
assert.equal(isMirrorIncluded('.github/workflows/ci.yml'), true);
assert.equal(isMirrorIncluded('deploy/cloud/helm/comclass/Chart.yaml'), false);
assert.equal(isMirrorIncluded('.github/workflows/images.yml'), true);
assert.ok(
  PUBLIC_TEMPLATE_FILES.some(([from, to]) => from === 'CLA.md' && to === 'CLA.md'),
  '公開範本必須包含 CLA.md',
);
assert.equal(isMirrorIncluded('deploy/docker/api.Dockerfile'), true);
assert.equal(isMirrorIncluded('deploy/docker/hub-api.Dockerfile'), false);
assert.equal(isMirrorIncluded('deploy/self-hosted/.env.self-hosted.example'), true);
assert.equal(isMirrorIncluded('deploy/self-hosted/.env'), false);
assert.equal(isMirrorIncluded('README.md'), true);

assert.equal(
  transformWorkspaceYaml(
    'packages:\n  - "apps/*"\n  - "packages/*"\n  - "platform/*"\n  - "scripts/m7b6-verify"\n',
  ),
  'packages:\n  - "apps/*"\n  - "packages/*"\n',
);

const compose = [
  'services:',
  '  api:',
  '    image: api',
  '    environment:',
  '      PORT: 3001',
  '      HUB_API_URL: ${HUB_API_URL:-http://hub-api:3005}',
  '  hub-api:',
  '    image: hub',
  '    environment:',
  '      PORT: 3005',
  '  platform-ai:',
  '    image: ai',
  '  platform-bridge:',
  '    image: bridge',
  '  migrate:',
  '    volumes:',
  '      - ../../packages/db/migrations:/migrations:ro',
  '      - ../../packages/hub-db/migrations:/hub-migrations:ro',
  '      - ../../platform/bridge/migrations:/bridge-migrations:ro',
  'volumes:',
  '  pgdata:',
  '',
].join('\n');
const transformedCompose = transformCompose(compose);
assert.ok(!transformedCompose.includes('hub-api'));
assert.ok(!transformedCompose.includes('platform-ai'));
assert.ok(!transformedCompose.includes('platform-bridge'));
assert.ok(!transformedCompose.includes('../../packages/hub-db'));
assert.ok(!transformedCompose.includes('../../platform/'));
assert.ok(transformedCompose.includes('PORT: 3001'));
assert.ok(transformedCompose.includes('../../packages/db/migrations:/migrations:ro'));

const deployLocal = [
  'HUB_API_IMAGE="${HUB_API_IMAGE:-hub}"',
  'docker build -f deploy/docker/hub-api.Dockerfile -t "$HUB_API_IMAGE" .',
  'if [[ "$platform_profile_enabled" == "1" ]]; then',
  '  docker build -f deploy/docker/platform-ai.Dockerfile -t "$PLATFORM_AI_IMAGE" .',
  '  docker build -f deploy/docker/platform-bridge.Dockerfile -t "$PLATFORM_BRIDGE_IMAGE" .',
  'fi',
  'if [[ "$platform_profile_enabled" == "1" ]]; then',
  "  printf 'Local build deployment complete: api=%s hub-api=%s\\n' \\",
  '    "$API_IMAGE" "$HUB_API_IMAGE"',
  'else',
  "  printf 'Local build deployment complete: api=%s hub-api=%s\\n' \\",
  '    "$API_IMAGE" "$HUB_API_IMAGE"',
  'fi',
  '',
].join('\n');
const transformedDeployLocal = transformDeployLocal(deployLocal);
assert.ok(!transformedDeployLocal.includes('hub-api'));
assert.ok(!transformedDeployLocal.includes('platform-ai'));
assert.ok(!transformedDeployLocal.includes('platform-bridge'));
assert.ok(transformedDeployLocal.includes('api=%s realtime=%s worker=%s web=%s'));

assert.equal(
  transformRestoreScript('for service in api realtime worker web caddy hub-api platform-bridge; do'),
  'for service in api realtime worker web caddy; do',
);

const caddyfile = [
  'example.com {',
  '\thandle /api/* {',
  '\t\treverse_proxy api:3001',
  '\t}',
  '\thandle /hub-api/* {',
  '\t\treverse_proxy hub-api:3005',
  '\t}',
  '}',
  'http://{$HUB_DOMAIN:learn.localhost} {',
  '\thandle {',
  '\t\treverse_proxy web:80',
  '\t}',
  '}',
  '',
].join('\n');
const transformedCaddy = transformCaddyfile(caddyfile);
assert.ok(!transformedCaddy.includes('hub-api'));
assert.ok(!transformedCaddy.includes('HUB_DOMAIN'));
assert.ok(transformedCaddy.includes('reverse_proxy api:3001'));

const envExample = [
  '# 版本環境契約（ADR-026）：平台說明',
  'COMPOSE_PROFILES=scan',
  '# 官方平台部署加 platform',
  'CLAMAV_PLATFORM=linux/amd64',
  '# Hub-Free Learn Hub',
  'HUB_API_URL=http://hub-api:3005',
  'LIVEKIT_API_KEY=',
  'LIVEKIT_API_SECRET=',
  '',
].join('\n');
const transformedEnv = transformEnvExample(envExample);
assert.ok(!transformedEnv.includes('ADR-026'));
assert.ok(!transformedEnv.includes('HUB_API_URL'));
assert.ok(!transformedEnv.includes('platform-ai'));
assert.ok(transformedEnv.includes('CLAMAV_PLATFORM=linux/amd64'));
assert.ok(transformedEnv.includes('LIVEKIT_API_KEY=REPLACE_WITH_LIVEKIT_API_KEY'));
assert.ok(transformedEnv.includes('LIVEKIT_API_SECRET=REPLACE_WITH_LIVEKIT_API_SECRET'));

const packageJson = transformPackageJson(
  JSON.stringify({
    scripts: {
      'verify:m7b6': 'pnpm --filter @comclass/m7b6-verify run verify',
      'test:security-audit': 'node --test scripts/security-audit-m10.test.mjs',
      'check:licenses': 'node scripts/check-licenses.mjs',
    },
  }),
);
const parsedPackageJson = JSON.parse(packageJson);
assert.equal(parsedPackageJson.scripts['verify:m7b6'], undefined);
assert.equal(parsedPackageJson.scripts['test:security-audit'], undefined);
assert.equal(parsedPackageJson.scripts['check:licenses'], 'node scripts/check-licenses.mjs');

const ciYaml = [
  'jobs:',
  '  gates:',
  '    steps:',
  '      - name: 繁體中文檢查',
  '        run: pnpm test:zh-hant && pnpm check:zh-hant',
  '',
  '      - name: 安全稽核腳本單元測試',
  '        run: pnpm test:security-audit',
  '',
  '      - name: 備份與復原腳本測試',
  '        run: pnpm test:backup-restore',
  '',
].join('\n');
const transformedCiYaml = transformCiYaml(ciYaml);
assert.ok(!transformedCiYaml.includes('test:security-audit'));
assert.ok(transformedCiYaml.includes('test:backup-restore'));
assert.ok(transformedCiYaml.includes('test:zh-hant'));

const imagesYaml = [
  'jobs:',
  '  build:',
  '    steps:',
  '      - uses: docker/build-push-action@v6',
  '        with:',
  '          platforms: linux/amd64,linux/arm64',
  '          push: true',
  '',
].join('\n');
const transformedImages = transformImagesYaml(imagesYaml);
assert.ok(transformedImages.includes('push: false'));
assert.ok(!/^\s*push:\s*true\s*$/m.test(transformedImages));
assert.ok(transformedImages.includes('公開鏡像不推送 GHCR'));
assert.ok(transformedImages.includes('platforms: linux/amd64'));
assert.ok(!transformedImages.includes('linux/arm64'));
assert.equal(
  transformImagesYaml(transformedImages),
  transformedImages,
  'images transform 須 idempotent',
);
assert.throws(() => transformImagesYaml('platforms: linux/amd64\npush: true\n'));

assert.deepEqual(parseArgs(['--out', '/tmp/x', '--skip-install']).out, '/tmp/x');
assert.equal(parseArgs(['--out=/tmp/x', '--push', '--remote=git@example.com:x/y.git']).push, true);
assert.throws(() => parseArgs(['--push', '--skip-install']));

assert.equal(parseLsRemoteMainSha(''), null);
assert.equal(parseLsRemoteMainSha('not-a-sha\trefs/heads/main\n'), null);
const existingSha = 'a'.repeat(40);
assert.equal(parseLsRemoteMainSha(`${existingSha}\trefs/heads/main\n`), existingSha);
assert.deepEqual(pushArguments(null), ['push', '-u', 'origin', 'main']);
assert.deepEqual(pushArguments(existingSha), [
  'push',
  `--force-with-lease=refs/heads/main:${existingSha}`,
  '-u',
  'origin',
  'main',
]);

// 公開倉沒有 self-hosted runner：workflow transform 須把 runner 改回 GitHub-hosted。
const selfHostedWorkflow = [
  'jobs:',
  '  build:',
  '    runs-on: [self-hosted, macmini]',
  '    steps:',
  '      - name: 設定 PATH（macOS self-hosted 加入 Docker CLI 與 Homebrew bin）',
  '        run: echo ok',
  '  spaced:',
  '    runs-on: [ self-hosted ,  macmini ]',
  '    steps:',
  '      - run: echo ok',
  '',
].join('\n');
const transformedWorkflow = transformWorkflowYaml(selfHostedWorkflow);
assert.equal(transformedWorkflow.match(/^\s*runs-on: ubuntu-latest$/gm)?.length, 2);
assert.ok(!transformedWorkflow.includes('macmini'));
assert.ok(!transformedWorkflow.includes('self-hosted'));
assert.ok(transformedWorkflow.includes('- name: 設定 PATH'));
assert.equal(transformWorkflowYaml(transformedWorkflow), transformedWorkflow, 'workflow transform 須 idempotent');
const alreadyHostedWorkflow = 'jobs:\n  analyze:\n    runs-on: ubuntu-latest\n    steps: []\n';
assert.equal(transformWorkflowYaml(alreadyHostedWorkflow), alreadyHostedWorkflow);

const snapshotOut = mkdtempSync(join(tmpdir(), 'comclass-mirror-workflows-'));
try {
  buildSnapshot({ out: snapshotOut, install: false });
  const snapshotWorkflowsDir = join(snapshotOut, '.github/workflows');
  for (const name of ['ci.yml', 'secret-scan.yml', 'images.yml', 'self-hosted-verify.yml']) {
    const text = readFileSync(join(snapshotWorkflowsDir, name), 'utf8');
    assert.ok(text.includes('runs-on: ubuntu-latest'), `${name} 的 runner 應為 ubuntu-latest`);
    assert.ok(!/runs-on:.*(?:self-hosted|macmini)/.test(text), `${name} 的 runs-on 不得指向 self-hosted`);
    assert.ok(!text.includes('macmini'), `${name} 不得含 macmini`);
    const residual = WORKFLOW_SELF_HOSTED_PATH_TOKENS.reduce(
      (acc, token) => acc.replaceAll(token, ''),
      text,
    );
    assert.ok(!residual.includes('self-hosted'), `${name} 不得殘留 self-hosted runner 字樣`);
  }
  const snapshotImages = readFileSync(join(snapshotWorkflowsDir, 'images.yml'), 'utf8');
  assert.ok(snapshotImages.includes('push: false'), '快照 images.yml 必須 push: false');
  assert.ok(!/^\s*push:\s*true\s*$/m.test(snapshotImages), '快照 images.yml 不得 push: true');
  assert.ok(snapshotImages.includes('platforms: linux/amd64'), '快照 images.yml 必須單架構 linux/amd64');
  assert.ok(!snapshotImages.includes('linux/arm64'), '快照 images.yml 不得含 linux/arm64');

  // support-ingest.yml 屬內部 workflow（MIRROR_EXCLUDED_FILES），鏡像不含；直接 transform 後亦不得指向 self-hosted。
  assert.equal(existsSync(join(snapshotWorkflowsDir, 'support-ingest.yml')), false);
  // Demo E2E 冒煙屬內部驗證（依賴 Demo 憑證與 self-hosted runner），鏡像不含其 workflow、設定與測試。
  assert.equal(existsSync(join(snapshotWorkflowsDir, 'demo-e2e-smoke.yml')), false);
  // 公開鏡像自動推送 workflow 屬母倉專用，鏡像不含。
  assert.equal(existsSync(join(snapshotWorkflowsDir, 'public-mirror.yml')), false);
  assert.equal(existsSync(join(snapshotOut, 'playwright.demo.config.ts')), false);
  assert.equal(existsSync(join(snapshotOut, 'tests/e2e-demo')), false);
  const supportIngest = transformWorkflowYaml(
    readFileSync(join(REPO_ROOT, '.github/workflows/support-ingest.yml'), 'utf8'),
  );
  assert.ok(supportIngest.includes('runs-on: ubuntu-latest'));
  assert.ok(!supportIngest.includes('macmini'));
  assert.ok(!supportIngest.includes('self-hosted'));

  // ci.yml 的 Playwright 安裝步驟須同時支援 macOS（不加 --with-deps）與 Linux（加 --with-deps）。
  const ciText = readFileSync(join(snapshotWorkflowsDir, 'ci.yml'), 'utf8');
  const playwrightStepStart = ciText.indexOf('- name: 安裝 Playwright Chromium 與 WebKit');
  assert.ok(playwrightStepStart >= 0, 'ci.yml 須有 Playwright 安裝步驟');
  const playwrightStep = ciText.slice(
    playwrightStepStart,
    ciText.indexOf('4-terminal E2E', playwrightStepStart),
  );
  assert.ok(playwrightStep.includes('"$RUNNER_OS" = "macOS"'), 'Playwright 步驟須依 RUNNER_OS 分支');
  const playwrightLines = playwrightStep.split('\n').map((line) => line.trim());
  assert.ok(
    playwrightLines.includes('pnpm exec playwright install chromium webkit'),
    'macOS 分支不得帶 --with-deps',
  );
  assert.ok(
    playwrightLines.includes('pnpm exec playwright install --with-deps chromium webkit'),
    'Linux 分支須帶 --with-deps',
  );
} finally {
  rmSync(snapshotOut, { recursive: true, force: true });
}

console.log('mirror-public test passed');
