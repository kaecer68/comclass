#!/usr/bin/env node
// CE 開源邊界防火牆（ADR-026）。
//
// 掃描 CE 原始碼目錄的靜態 import／export-from、動態 import() 與 require，
// 禁止任何指向私有母核心（apps/hub-api、packages/hub-db、@comclass/hub-db、
// platform/、@comclass/platform-*）的相依。CE 與母核心唯一接合是跨程序網路介面，
// 禁止以程式內注入（DI／動態 import／連結）把閉源模組掛進 CE 行程。
//
// 本檢查是原始碼 import 層級；package.json 層級由
// packages/contracts/src/__tests__/dependency-boundaries.test.ts 負責，兩者互補。
//
// 排除 __tests__/ 目錄與 *.test.* 檔案：測試 fixture 合法同時播種雙 DB（CE DB 與
// Hub DB），依 ADR-020／ADR-026 物理隔離設計不得視為邊界違規。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** ADR-026 P3 反向守衛：私有平台服務（platform/*）不得 import CE 套件或 apps/*。
 *  唯一允許的內部相依是 MIT 的 `@comclass/wire` 與第三方套件。 */
export const PLATFORM_CE_PACKAGE_NAMES = [
  '@comclass/contracts',
  '@comclass/db',
  '@comclass/hub-db',
  '@comclass/ui',
  '@comclass/design-tokens',
  '@comclass/whiteboard-sync',
  '@comclass/offline-sync',
];

export const PLATFORM_CE_SPECIFIER_PREFIXES = [
  'apps/',
  'packages/contracts',
  'packages/db',
  'packages/hub-db',
  'packages/ui',
  'packages/design-tokens',
  'packages/whiteboard-sync',
  'packages/offline-sync',
];

export const PLATFORM_CE_PATH_ROOTS = [
  'apps',
  'packages/contracts',
  'packages/db',
  'packages/hub-db',
  'packages/ui',
  'packages/design-tokens',
  'packages/whiteboard-sync',
  'packages/offline-sync',
];

export const CE_SOURCE_DIRS = [
  'apps/api/src',
  'apps/realtime/src',
  'apps/worker/src',
  'apps/web/src',
  'packages/contracts/src',
  'packages/wire/src',
  'packages/db/src',
  'packages/ui/src',
  'packages/design-tokens/src',
  'packages/whiteboard-sync/src',
  'packages/offline-sync/src',
];

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs']);

const FORBIDDEN_PACKAGE_PREFIXES = [
  '@comclass/hub-db',
  '@comclass/platform-',
];

const FORBIDDEN_SPECIFIER_PREFIXES = [
  'apps/hub-api',
  'packages/hub-db',
  'platform/',
];

const FORBIDDEN_PATH_ROOTS = [
  'apps/hub-api',
  'packages/hub-db',
  'platform',
];

function isExcluded(relPath) {
  const segments = relPath.split(/[\\/]/);
  if (segments.includes('__tests__')) return true;
  const base = segments[segments.length - 1];
  return /\.test\.[^.]+$/.test(base);
}

function walkSourceFiles(dir) {
  const files = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'coverage') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(full));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name))) {
      if (!isExcluded(relative(dir, full))) files.push(full);
    }
  }
  return files;
}

export function importSpecifiersWithLines(text) {
  const specs = [];
  const patterns = [
    /(?:^|[^\w$])(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const line = text.slice(0, match.index).split('\n').length;
      specs.push({ spec: match[1], line });
    }
  }
  return specs;
}

function isForbiddenSpecifier(spec) {
  return [...FORBIDDEN_PACKAGE_PREFIXES, ...FORBIDDEN_SPECIFIER_PREFIXES].some(
    (prefix) => spec === prefix || spec.startsWith(prefix),
  );
}

function isForbiddenPath(file, spec, root) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return false;
  const resolved = spec.startsWith('/') ? resolve(spec) : resolve(dirname(file), spec);
  return FORBIDDEN_PATH_ROOTS.some((rootName) => {
    const forbiddenRoot = resolve(root, rootName);
    return resolved === forbiddenRoot || resolved.startsWith(`${forbiddenRoot}${sep}`);
  });
}

export function findBoundaryViolations(root = ROOT) {
  const violations = [];
  for (const sourceDir of CE_SOURCE_DIRS) {
    for (const file of walkSourceFiles(join(root, sourceDir))) {
      const text = readFileSync(file, 'utf8');
      for (const { spec, line } of importSpecifiersWithLines(text)) {
        if (isForbiddenSpecifier(spec) || isForbiddenPath(file, spec, root)) {
          violations.push(`${relative(root, file)}:${line}: ${spec}`);
        }
      }
    }
  }
  return violations;
}

function isPlatformForbiddenSpecifier(spec) {
  return (
    PLATFORM_CE_PACKAGE_NAMES.some((name) => spec === name || spec.startsWith(`${name}/`)) ||
    PLATFORM_CE_SPECIFIER_PREFIXES.some((prefix) => spec === prefix || spec.startsWith(`${prefix}/`))
  );
}

function isPlatformForbiddenPath(file, spec, root) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return false;
  const resolved = spec.startsWith('/') ? resolve(spec) : resolve(dirname(file), spec);
  return PLATFORM_CE_PATH_ROOTS.some((rootName) => {
    const forbiddenRoot = resolve(root, rootName);
    return resolved === forbiddenRoot || resolved.startsWith(`${forbiddenRoot}${sep}`);
  });
}

export function findPlatformBoundaryViolations(root = ROOT) {
  const violations = [];
  const platformDir = join(root, 'platform');
  if (!existsSync(platformDir)) return violations;
  for (const entry of readdirSync(platformDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isDirectory()) continue;
    for (const file of walkSourceFiles(join(platformDir, entry.name, 'src'))) {
      const text = readFileSync(file, 'utf8');
      for (const { spec, line } of importSpecifiersWithLines(text)) {
        if (isPlatformForbiddenSpecifier(spec) || isPlatformForbiddenPath(file, spec, root)) {
          violations.push(`${relative(root, file)}:${line}: ${spec}`);
        }
      }
    }
  }
  return violations;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const violations = [...findBoundaryViolations(ROOT), ...findPlatformBoundaryViolations(ROOT)];
  if (violations.length > 0) {
    for (const violation of violations) console.error(violation);
    process.exit(1);
  }
  console.log('OSS boundary check passed');
}
