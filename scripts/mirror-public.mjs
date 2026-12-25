#!/usr/bin/env node
// 公開 CE 鏡像快照產生器（B2）。
// 預設為 dry-run：只在本機輸出目錄建立快照，不連網、不 push。
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_OUT = '/tmp/comclass-public-snapshot';
export const CE_APPS = ['api', 'realtime', 'worker', 'web'];
export const CE_PACKAGES = [
  'contracts',
  'wire',
  'db',
  'ui',
  'design-tokens',
  'whiteboard-sync',
  'offline-sync',
];
export const CE_DOCKERFILES = [
  'api.Dockerfile',
  'realtime.Dockerfile',
  'worker.Dockerfile',
  'web.Dockerfile',
];
export const REMOVED_SERVICES = ['hub-api', 'platform-ai', 'platform-bridge'];

const INCLUDE_PREFIXES = [
  ...CE_APPS.map((app) => `apps/${app}/`),
  ...CE_PACKAGES.map((pkg) => `packages/${pkg}/`),
  'deploy/self-hosted/',
  'tests/',
  'scripts/',
  'docs/support/',
  '.github/workflows/',
];

const TEMPLATE_DIR = 'scripts/public-templates';
const OUTPUT_ENV_EXAMPLE = 'deploy/self-hosted/.env.self-hosted.example';
const COMPOSE_FILE = 'deploy/self-hosted/docker-compose.yml';
const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const PACKAGE_JSON = 'package.json';
const CI_WORKFLOW = '.github/workflows/ci.yml';
const IMAGES_WORKFLOW = '.github/workflows/images.yml';
const DEPLOY_LOCAL_SCRIPT = 'deploy/self-hosted/scripts/deploy-local.sh';
const RESTORE_SCRIPT = 'deploy/self-hosted/scripts/restore.sh';
const CADDYFILE = 'deploy/self-hosted/Caddyfile';
const DEPLOY_README = 'deploy/self-hosted/README.md';

export const PUBLIC_TEMPLATE_FILES = [
  ['README.md', 'README.md'],
  ['CONTRIBUTING.md', 'CONTRIBUTING.md'],
  ['CLA.md', 'CLA.md'],
];

// 業主裁示留在私有母倉的內部腳本與相關評估測試。
export const MIRROR_EXCLUDED_FILES = [
  'scripts/eval-ai-tutor.ts',
  'scripts/security-audit-m10.mjs',
  'scripts/security-audit-m10.test.mjs',
  'apps/api/src/__tests__/m6-c-eval-dataset.test.ts',
  // 內部營運 workflow（推 support-hub 需要 SUPPORT_INGEST_TOKEN，公開 CI 必失敗）。
  '.github/workflows/support-ingest.yml',
  // 對 live Demo 站的內部全棧冒煙（依賴 Demo 帳號密鑰與 self-hosted runner）。
  '.github/workflows/demo-e2e-smoke.yml',
  // 母倉專用的公開鏡像自動推送 workflow（公開倉不應再鏡像自身）。
  '.github/workflows/public-mirror.yml',
  'playwright.demo.config.ts',
];
export const MIRROR_EXCLUDED_PREFIXES = ['scripts/m7b6-verify/', 'tests/e2e-demo/'];

export function isMirrorIncluded(filePath) {
  const path = filePath.replaceAll('\\', '/');
  if (path === 'AGENTS.md') return false;
  if (path === TEMPLATE_DIR || path.startsWith(`${TEMPLATE_DIR}/`)) return false;
  if (MIRROR_EXCLUDED_FILES.includes(path)) return false;
  if (MIRROR_EXCLUDED_PREFIXES.some((prefix) => path === prefix.slice(0, -1) || path.startsWith(prefix))) {
    return false;
  }
  if (path.startsWith('platform/')) return false;
  if (path.startsWith('apps/hub-api/')) return false;
  if (path.startsWith('packages/hub-db/')) return false;
  if (path.startsWith('docs/') && !path.startsWith('docs/support/')) return false;
  if (path.startsWith('img/')) return false;
  if (/(^|\/)\.git\//.test(path)) return false;
  if (path.startsWith('deploy/self-hosted/.env') && path !== OUTPUT_ENV_EXAMPLE) return false;
  if (/\.bak(?:\.|$)/.test(path) || path.includes('.bak.')) return false;
  if (path.startsWith('deploy/docker/')) {
    return CE_DOCKERFILES.some((name) => path === `deploy/docker/${name}`);
  }
  if (INCLUDE_PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  // 根目錄設定、授權與說明檔（實際存在者）。
  return !path.includes('/');
}

export function collectMirrorFiles(sourceRoot = ROOT) {
  const raw = execFileSync('git', ['ls-files', '-z'], {
    cwd: sourceRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return raw
    .split('\0')
    .filter(Boolean)
    .filter(isMirrorIncluded)
    .sort();
}

function mustReplace(source, pattern, replacement, label) {
  if (!pattern.test(source)) {
    throw new Error(`mirror-public: transformation failed (${label})`);
  }
  return source.replace(pattern, replacement);
}

export function transformWorkspaceYaml(source) {
  const lines = source
    .split('\n')
    .filter((line) => !/^\s*-\s*["']?platform\/\*["']?\s*$/.test(line))
    .filter((line) => !/^\s*-\s*["']?apps\/hub-api["']?\s*$/.test(line))
    .filter((line) => !/^\s*-\s*["']?packages\/hub-db["']?\s*$/.test(line))
    .filter((line) => !/^\s*-\s*["']?scripts\/m7b6-verify["']?\s*$/.test(line));
  return `${lines.join('\n').trimEnd()}\n`;
}

function removeServiceBlock(source, service) {
  const pattern = new RegExp(
    `\\n {2}${service}:\\n[\\s\\S]*?(?=\\n {2}[A-Za-z0-9_-]+:\\n|\\nvolumes:\\n|$)`,
  );
  return source.replace(pattern, '\n');
}

export function transformCompose(source) {
  let out = source;
  for (const service of REMOVED_SERVICES) out = removeServiceBlock(out, service);
  out = out
    .split('\n')
    .filter((line) => !/\.\.\/\.\.\/(?:packages\/hub-db|platform\/)/.test(line))
    .filter((line) => !/^ {6}(?:HUB_|BRIDGE_|AI_PLATFORM_)[A-Z0-9_]*:/.test(line))
    .filter((line) => !/^ {8}(?:hub-api|platform-ai|platform-bridge):\s*$/.test(line))
    .join('\n');
  out = out.replace(/\n{3,}/g, '\n\n').trimEnd();
  for (const service of REMOVED_SERVICES) {
    if (new RegExp(`^ {2}${service}:\\s*$`, 'm').test(out)) {
      throw new Error(`mirror-public: compose still has service ${service}`);
    }
  }
  if (/\.\.\/\.\.\/(?:packages\/hub-db|platform\/)/.test(out)) {
    throw new Error('mirror-public: compose still references absent paths');
  }
  return `${out}\n`;
}

export function transformDeployLocal(source) {
  let out = source
    .split('\n')
    .filter((line) => !/^(?:HUB_API_IMAGE|PLATFORM_AI_IMAGE|PLATFORM_BRIDGE_IMAGE)=/.test(line))
    .join('\n');
  out = mustReplace(
    out,
    /^docker build -f deploy\/docker\/hub-api\.Dockerfile -t "\$HUB_API_IMAGE" \.\n/m,
    '',
    'deploy-local hub build',
  );
  out = mustReplace(
    out,
    /(?:^|\n)if \[\[ "\$platform_profile_enabled" == "1" \]\]; then\n {2}docker build -f deploy\/docker\/platform-ai\.Dockerfile[^\n]*\n {2}docker build -f deploy\/docker\/platform-bridge\.Dockerfile[^\n]*\nfi\n/,
    '\n',
    'deploy-local platform builds',
  );
  out = mustReplace(
    out,
    /(?:^|\n)if \[\[ "\$platform_profile_enabled" == "1" \]\]; then\n {2}printf 'Local build deployment complete:[^\n]*\n(?: {4}[^\n]*\n)+else\n {2}printf 'Local build deployment complete:[^\n]*\n {4}[^\n]*\nfi\n/,
    `\nprintf 'Local build deployment complete: api=%s realtime=%s worker=%s web=%s replicas=%s\\n' \\\n  "$API_IMAGE" "$REALTIME_IMAGE" "$WORKER_IMAGE" "$WEB_IMAGE" "$REALTIME_REPLICAS"\n`,
    'deploy-local summary',
  );
  if (/deploy\/docker\/(?:hub-api|platform-ai|platform-bridge)\.Dockerfile/.test(out)) {
    throw new Error('mirror-public: deploy-local still builds removed image');
  }
  return out;
}

export function transformRestoreScript(source) {
  return mustReplace(
    source,
    /for service in api realtime worker web caddy hub-api platform-bridge; do/,
    'for service in api realtime worker web caddy; do',
    'restore service list',
  );
}

function removeBraceBlock(source, startPattern) {
  const lines = source.split('\n');
  const out = [];
  let index = 0;
  while (index < lines.length) {
    if (startPattern.test(lines[index])) {
      let depth = 0;
      let started = false;
      while (index < lines.length) {
        for (const char of lines[index]) {
          if (char === '{') {
            depth += 1;
            started = true;
          } else if (char === '}') {
            depth -= 1;
          }
        }
        index += 1;
        if (started && depth <= 0) break;
      }
      continue;
    }
    out.push(lines[index]);
    index += 1;
  }
  return out.join('\n');
}

export function transformCaddyfile(source) {
  let out = removeBraceBlock(source, /^\s*handle \/hub-api\/\* \{\s*$/);
  out = removeBraceBlock(out, /^http:\/\/\{\$HUB_DOMAIN[^}]*\} \{\s*$/);
  if (!out.includes('reverse_proxy api:3001')) {
    throw new Error('mirror-public: Caddyfile transform lost api route');
  }
  return `${out.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function transformEnvExample(source) {
  const lines = source.split('\n');
  const out = [];
  for (const line of lines) {
    if (/^# 版本環境契約（ADR-026）/.test(line)) {
      out.push('# 版本環境契約：單校自架部署使用預設 ce。');
      continue;
    }
    if (
      /^# 官方平台部署加 platform/.test(line) ||
      /^# ADR-026 P[23]/.test(line) ||
      /^# 啟用時 docker compose --profile platform/.test(line) ||
      /^# AI_PLATFORM_/.test(line) ||
      /^# role（comclass_bridge_app）/.test(line) ||
      /^# 下列兩者需成對/.test(line) ||
      /^# BRIDGE_/.test(line) ||
      /^# bridge DB 覆寫/.test(line) ||
      /^# Hub-Free Learn Hub/.test(line) ||
      /^HUB_/.test(line)
    ) {
      continue;
    }
    if (line === 'LIVEKIT_API_KEY=') {
      out.push('LIVEKIT_API_KEY=REPLACE_WITH_LIVEKIT_API_KEY');
      continue;
    }
    if (line === 'LIVEKIT_API_SECRET=') {
      out.push('LIVEKIT_API_SECRET=REPLACE_WITH_LIVEKIT_API_SECRET');
      continue;
    }
    out.push(line);
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

export function transformDeployReadme(source) {
  let out = source;
  out = mustReplace(
    out,
    /^`COMCLASS_EDITION` 是版本環境契約（ADR-026）.*$/m,
    '`COMCLASS_EDITION` 預設為 `ce`，並已納入 `pnpm check:env-contract` 檢查。',
    'deploy README edition',
  );
  out = out
    .split('\n')
    .filter((line) => !/^平台部署（`COMCLASS_EDITION=platform`）/.test(line))
    .filter((line) => !/^ADR-026 P3 起/.test(line))
    .join('\n');
  out = mustReplace(
    out,
    /The backup includes `postgres-<stamp>\.dump` \(`POSTGRES_DB`\), `hub-postgres-<stamp>\.dump` \(`HUB_DB_NAME`, default `comclass_hub`, when that database exists\), and `garage-<stamp>\.tar\.gz`/,
    'The backup includes `postgres-<stamp>.dump` (`POSTGRES_DB`) and `garage-<stamp>.tar.gz`',
    'deploy README backup',
  );
  out = mustReplace(
    out,
    /## Restore\n[\s\S]*?(?=## Rollback\n)/,
    `## Restore

Restore is destructive and replaces the current database and Garage metadata/data.

\`\`\`bash
./deploy/self-hosted/scripts/restore.sh \\
  deploy/self-hosted/.env \\
  ~/workspace/comclass-backups \\
  postgres-YYYYMMDDTHHMMSSZ.dump \\
  garage-YYYYMMDDTHHMMSSZ.tar.gz
\`\`\`

Run restore only against a verified backup and never against the production database during drills; use an isolated Compose project for DR testing.

`,
    'deploy README restore',
  );
  return out;
}

export function transformPackageJson(source) {
  const pkg = JSON.parse(source);
  if (pkg.scripts && typeof pkg.scripts === 'object') {
    delete pkg.scripts['verify:m7b6'];
    delete pkg.scripts['test:security-audit'];
  }
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

export function transformCiYaml(source) {
  return mustReplace(
    source,
    /\n {6}- name: 安全稽核腳本單元測試\n {8}run: pnpm test:security-audit\n/,
    '',
    'ci security-audit step',
  );
}

// 公開倉沒有 self-hosted runner，鏡像時把 workflow 的 runner 標籤改回 GitHub-hosted。
export const WORKFLOW_SELF_HOSTED_PATH_TOKENS = [
  'deploy/self-hosted',
  'scripts/smoke-self-hosted.sh',
  'self-hosted-verify.yml',
];

export function transformWorkflowYaml(source) {
  let out = source.replace(
    /^([ \t]*)runs-on:[ \t]*\[[ \t]*["']?self-hosted["']?[ \t]*,[ \t]*["']?macmini["']?[ \t]*\][ \t]*$/gm,
    '$1runs-on: ubuntu-latest',
  );
  out = out.replace(
    /^([ \t]*)- name: 設定 PATH（macOS self-hosted 加入 Docker CLI 與 Homebrew bin）[ \t]*$/gm,
    '$1- name: 設定 PATH',
  );
  out = out.replace(
    /^([ \t]*)# macOS self-hosted runner 不支援 Actions service containers，改以 docker run 起容器；[ \t]*$/gm,
    '$1# 以 docker run 起容器（不依賴 Actions service containers）；',
  );
  if (/^[ \t]*runs-on:.*(?:self-hosted|macmini)/m.test(out)) {
    throw new Error('mirror-public: workflow still targets self-hosted runner');
  }
  const residual = WORKFLOW_SELF_HOSTED_PATH_TOKENS.reduce(
    (text, token) => text.replaceAll(token, ''),
    out,
  );
  if (residual.includes('macmini') || residual.includes('self-hosted')) {
    throw new Error('mirror-public: workflow still references macmini/self-hosted');
  }
  return out;
}

export function transformImagesYaml(source) {
  let out = source;
  if (/^ {10}push: true$/m.test(out)) {
    out = out.replace(
      /^ {10}push: true$/m,
      '          # 公開鏡像不推送 GHCR，映像由自架者本機 compose build；母倉 Images 行為不變。\n          push: false',
    );
  } else if (!/^ {10}push: false$/m.test(out)) {
    throw new Error('mirror-public: transformation failed (images workflow push)');
  }
  if (/^\s*push:\s*true\s*$/m.test(out)) {
    throw new Error('mirror-public: images workflow still pushes to GHCR');
  }
  // 公開鏡像只做 build-only 單架構驗證，避免 QEMU 雙架構建置逾時。
  if (/^ {10}platforms: linux\/amd64,linux\/arm64$/m.test(out)) {
    out = out.replace(
      /^ {10}platforms: linux\/amd64,linux\/arm64$/m,
      '          platforms: linux/amd64',
    );
  } else if (!/^ {10}platforms: linux\/amd64$/m.test(out)) {
    throw new Error('mirror-public: transformation failed (images workflow platforms)');
  }
  if (out.includes('linux/arm64')) {
    throw new Error('mirror-public: images workflow still builds for linux/arm64');
  }
  return out;
}

function listWorkflowFiles(snapshotRoot) {
  const workflowsDir = join(snapshotRoot, '.github/workflows');
  if (!existsSync(workflowsDir)) return [];
  return readdirSync(workflowsDir)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();
}

export function applyTransforms(snapshotRoot) {
  const rewrite = (relPath, transform) => {
    const fullPath = join(snapshotRoot, relPath);
    if (!existsSync(fullPath)) return false;
    const source = readFileSync(fullPath, 'utf8');
    writeFileSync(fullPath, transform(source));
    return true;
  };

  rewrite(COMPOSE_FILE, transformCompose);
  rewrite(WORKSPACE_FILE, transformWorkspaceYaml);
  rewrite(DEPLOY_LOCAL_SCRIPT, transformDeployLocal);
  rewrite(RESTORE_SCRIPT, transformRestoreScript);
  rewrite(CADDYFILE, transformCaddyfile);
  rewrite(OUTPUT_ENV_EXAMPLE, transformEnvExample);
  rewrite(DEPLOY_README, transformDeployReadme);
  rewrite(PACKAGE_JSON, transformPackageJson);
  for (const workflowName of listWorkflowFiles(snapshotRoot)) {
    rewrite(`.github/workflows/${workflowName}`, transformWorkflowYaml);
  }
  rewrite(CI_WORKFLOW, transformCiYaml);
  rewrite(IMAGES_WORKFLOW, transformImagesYaml);

  for (const [from, to] of PUBLIC_TEMPLATE_FILES) {
    const templatePath = join(ROOT, TEMPLATE_DIR, from);
    if (!existsSync(templatePath)) {
      throw new Error(`mirror-public: missing template ${TEMPLATE_DIR}/${from}`);
    }
    writeFileSync(join(snapshotRoot, to), readFileSync(templatePath, 'utf8'));
  }
}

export function validateShellSyntax(snapshotRoot) {
  const scriptPaths = [];
  const scriptsDir = join(snapshotRoot, 'deploy/self-hosted/scripts');
  for (const name of readdirSync(scriptsDir)) {
    if (name.endsWith('.sh')) scriptPaths.push(join(scriptsDir, name));
  }
  scriptPaths.push(join(snapshotRoot, 'scripts/smoke-self-hosted.sh'));
  for (const file of scriptPaths) {
    if (existsSync(file)) execFileSync('bash', ['-n', file], { stdio: 'pipe' });
  }
  return scriptPaths.length;
}

export function walkSnapshotFiles(snapshotRoot, dir = snapshotRoot, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (['node_modules', '.git', 'dist', '.turbo', 'test-results', 'coverage'].includes(entry.name)) {
      continue;
    }
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSnapshotFiles(snapshotRoot, fullPath, acc);
    } else if (entry.isFile()) {
      acc.push(fullPath);
    }
  }
  return acc;
}

export const INTERNAL_REFERENCE_PATTERNS = [
  ['docs/ADR', /docs\/ADR/g],
  ['docs/SSOT', /docs\/SSOT/g],
  ['docs/roadmap', /docs\/roadmap/g],
  ['docs/design', /docs\/design/g],
  ['docs/progress', /docs\/progress/g],
  ['docs/security', /docs\/security/g],
  ['docs/eval', /docs\/eval/g],
  ['ComClass_PRD_v3', /ComClass_PRD_v3/g],
  ['AGENTS.md', /AGENTS\.md/g],
  ['hub-api', /hub-api/g],
  ['hub-db', /hub-db/g],
  ['platform/ai', /platform\/ai/g],
  ['platform/bridge', /platform\/bridge/g],
  ['platform-ai', /platform-ai/g],
  ['platform-bridge', /platform-bridge/g],
  ['kaecer68/comclass-hub', /kaecer68\/comclass-hub/g],
];

const SCAN_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.sh',
  '.sql',
  '.css',
  '.html',
  '.py',
  '.toml',
  '.example',
]);

function shouldScanFile(filePath) {
  const base = filePath.split(sep).pop() ?? '';
  if (['Dockerfile', 'Caddyfile', '.gitignore', '.dockerignore'].includes(base)) return true;
  if (base.includes('.Dockerfile')) return true;
  return SCAN_EXTENSIONS.has(extname(base).toLowerCase());
}

export function scanInternalReferences(snapshotRoot) {
  const files = walkSnapshotFiles(snapshotRoot);
  const skipped = new Set(['scripts/mirror-public.mjs', 'pnpm-lock.yaml']);
  const hits = [];
  for (const fullPath of files) {
    const relPath = fullPath.slice(snapshotRoot.length + 1).replaceAll('\\', '/');
    if (skipped.has(relPath)) continue;
    if (!shouldScanFile(fullPath)) continue;
    if (statSync(fullPath).size > 2 * 1024 * 1024) continue;
    const text = readFileSync(fullPath, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      for (const [name, pattern] of INTERNAL_REFERENCE_PATTERNS) {
        pattern.lastIndex = 0;
        if (pattern.test(line)) {
          hits.push({ file: relPath, line: index + 1, pattern: name, snippet: line.trim().slice(0, 120) });
        }
      }
    });
  }
  const isDoc = (file) => /\.(?:md|txt)$/i.test(file);
  const docs = hits.filter((hit) => isDoc(hit.file));
  const code = hits.filter((hit) => !isDoc(hit.file));
  const codeFiles = [...new Set(code.map((hit) => hit.file))].sort();
  return {
    totalFiles: files.length,
    hits,
    docs,
    code,
    codeFiles,
    skippedScanFiles: [...skipped],
  };
}

function redactRemoteArg(arg) {
  return String(arg).replace(/^(https?:\/\/)[^@/]+@/, '$1***@');
}

function runCommand(command, args, cwd) {
  const logged = args.map(redactRemoteArg).join(' ');
  console.log(`[mirror-public] $ ${command} ${logged}`);
  execFileSync(command, args, { cwd, stdio: 'inherit' });
}

export function parseLsRemoteMainSha(output) {
  const firstLine = String(output).trim().split('\n')[0] ?? '';
  const sha = firstLine.split(/\s+/)[0];
  return /^[0-9a-f]{40}$/i.test(sha) ? sha : null;
}

export function pushArguments(existingMainSha) {
  return existingMainSha
    ? ['push', `--force-with-lease=refs/heads/main:${existingMainSha}`, '-u', 'origin', 'main']
    : ['push', '-u', 'origin', 'main'];
}

export function regenerateLockfile(snapshotRoot) {
  runCommand('pnpm', ['install', '--lockfile-only', '--ignore-scripts'], snapshotRoot);
  runCommand('pnpm', ['install', '--frozen-lockfile'], snapshotRoot);
}

function copySnapshotFiles(sourceRoot, snapshotRoot, files) {
  for (const relPath of files) {
    const sourcePath = join(sourceRoot, relPath);
    const destPath = join(snapshotRoot, relPath);
    mkdirSync(dirname(destPath), { recursive: true });
    copyFileSync(sourcePath, destPath);
    chmodSync(destPath, statSync(sourcePath).mode);
  }
}

export function pushSnapshot(snapshotRoot, remote) {
  if (!remote) throw new Error('mirror-public: --push requires --remote <git-url>');
  const motherRemote = (() => {
    try {
      return execFileSync('git', ['remote', 'get-url', 'origin'], {
        cwd: ROOT,
        encoding: 'utf8',
      }).trim();
    } catch {
      return null;
    }
  })();
  if (motherRemote && remote === motherRemote) {
    throw new Error('mirror-public: refusing to push snapshot to mother repo origin');
  }
  const date = new Date().toISOString().slice(0, 10);
  console.warn(`[mirror-public] --push enabled; target remote = ${redactRemoteArg(remote)}`);
  runCommand('git', ['init', '-b', 'main'], snapshotRoot);
  runCommand('git', ['add', '-A'], snapshotRoot);
  runCommand('git', ['commit', '-s', '-m', `chore: public snapshot ${date}`], snapshotRoot);
  runCommand('git', ['remote', 'add', 'origin', remote], snapshotRoot);
  // 公開倉維持單一 snapshot commit、不帶母倉歷史：main 已存在時，先以 ls-remote
  // 鎖定目前 sha，再用 --force-with-lease 覆寫；首次空倉則一般 push。
  const remoteListing = execFileSync('git', ['ls-remote', 'origin', 'refs/heads/main'], {
    cwd: snapshotRoot,
    encoding: 'utf8',
  });
  const existingMainSha = parseLsRemoteMainSha(remoteListing);
  runCommand('git', pushArguments(existingMainSha), snapshotRoot);
}

export function parseArgs(argv) {
  const options = {
    out: DEFAULT_OUT,
    push: false,
    remote: null,
    install: true,
    report: null,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') options.out = argv[++index];
    else if (arg.startsWith('--out=')) options.out = arg.slice('--out='.length);
    else if (arg === '--push') options.push = true;
    else if (arg === '--remote') options.remote = argv[++index];
    else if (arg.startsWith('--remote=')) options.remote = arg.slice('--remote='.length);
    else if (arg === '--skip-install') options.install = false;
    else if (arg === '--report') options.report = argv[++index];
    else if (arg.startsWith('--report=')) options.report = arg.slice('--report='.length);
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/mirror-public.mjs [--out <dir>] [--skip-install] [--report <file>] [--push --remote <git-url>]',
      );
      process.exit(0);
    } else {
      throw new Error(`mirror-public: unknown argument ${arg}`);
    }
  }
  if (!options.out) throw new Error('mirror-public: --out requires a directory');
  if (options.push && !options.install) {
    throw new Error('mirror-public: --push requires lockfile regeneration/install');
  }
  return options;
}

export function buildSnapshot(options, sourceRoot = ROOT) {
  const out = resolve(options.out);
  if (out === sourceRoot || sourceRoot.startsWith(`${out}${sep}`)) {
    throw new Error(`mirror-public: refusing to clear ${out}`);
  }
  if (existsSync(out)) rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const files = collectMirrorFiles(sourceRoot);
  copySnapshotFiles(sourceRoot, out, files);
  applyTransforms(out);
  const shellScriptsChecked = validateShellSyntax(out);

  if (options.install) regenerateLockfile(out);

  const scan = scanInternalReferences(out);
  const report = {
    out,
    copiedFiles: files.length,
    shellScriptsChecked,
    lockfileRegenerated: options.install,
    scan: {
      totalFiles: scan.totalFiles,
      docHitCount: scan.docs.length,
      codeHitCount: scan.code.length,
      codeFiles: scan.codeFiles,
      docs: scan.docs,
      code: scan.code,
      skippedScanFiles: scan.skippedScanFiles,
    },
  };
  if (options.report) writeFileSync(options.report, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `[mirror-public] snapshot ready: ${files.length} copied files, ${shellScriptsChecked} shell scripts checked, ` +
      `docHits=${scan.docs.length}, codeHits=${scan.code.length} (${scan.codeFiles.length} files)`,
  );
  if (scan.docs.length > 0) {
    for (const hit of scan.docs.slice(0, 50)) {
      console.error(`[mirror-public] doc internal reference: ${hit.file}:${hit.line}: ${hit.pattern}`);
    }
    throw new Error('mirror-public: documentation still contains internal references');
  }
  if (options.push) pushSnapshot(out, options.remote);
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (!options.push) {
      console.log('[mirror-public] dry-run mode: 不連網、不 push（需要 push 請加 --push --remote <git-url>）');
    }
    buildSnapshot(options);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
