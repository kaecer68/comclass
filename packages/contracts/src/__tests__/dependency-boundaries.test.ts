import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const SHARED_PACKAGES = [
  'packages/contracts',
  'packages/design-tokens',
  'packages/ui',
  'packages/wire',
] as const;
const APP_PACKAGE_NAMES = [
  '@comclass/api',
  '@comclass/hub-api',
  '@comclass/realtime',
  '@comclass/worker',
  '@comclass/web',
] as const;
const SHARED_FORBIDDEN_PACKAGES = ['@comclass/db', '@comclass/hub-db', ...APP_PACKAGE_NAMES];

function readPackageJson(packageDir: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(ROOT, packageDir, 'package.json'), 'utf8')) as Record<string, unknown>;
}

function dependencyEntries(pkg: Record<string, unknown>): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const value = pkg[section];
    if (!value || typeof value !== 'object') continue;
    for (const [name, spec] of Object.entries(value as Record<string, unknown>)) {
      entries.push([name, String(spec)]);
    }
  }
  return entries;
}

function walkSourceFiles(dir: string): string[] {
  const files: string[] = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'coverage') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(full));
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name))) {
      files.push(full);
    }
  }
  return files;
}

function importSpecifiers(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs: string[] = [];
  const patterns = [
    /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /import\(\s*['"]([^'"]+)['"]\s*\)/g,
    /require\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match[1]) specs.push(match[1]);
    }
  }
  return specs;
}

function assertNoForbiddenImports(packageDir: string, forbiddenPackages: string[], forbiddenResolvedPrefixes: string[]) {
  const packageRoot = resolve(ROOT, packageDir);
  const violations: string[] = [];
  for (const file of walkSourceFiles(join(packageRoot, 'src'))) {
    for (const spec of importSpecifiers(file)) {
      if (forbiddenPackages.some((name) => spec === name || spec.startsWith(`${name}/`))) {
        violations.push(`${relative(ROOT, file)} imports ${spec}`);
        continue;
      }
      if (spec.startsWith('.')) {
        const resolved = resolve(dirname(file), spec);
        const outsidePackage = !resolved.startsWith(`${packageRoot}/`) && resolved !== packageRoot;
        const forbiddenTarget = forbiddenResolvedPrefixes.some(
          (prefix) => resolved === prefix || resolved.startsWith(`${prefix}/`),
        );
        if (outsidePackage || forbiddenTarget) {
          violations.push(`${relative(ROOT, file)} imports relative path outside boundary: ${spec}`);
        }
      }
    }
  }
  return violations;
}

describe('工作區依賴邊界守衛（ADR-024 三 Repo 前置）', () => {
  it('共享積木套件不得依賴 apps/*、@comclass/db 或 @comclass/hub-db', () => {
    const violations: string[] = [];
    for (const packageDir of SHARED_PACKAGES) {
      const pkg = readPackageJson(packageDir);
      for (const [name, spec] of dependencyEntries(pkg)) {
        if (SHARED_FORBIDDEN_PACKAGES.includes(name)) {
          violations.push(`${packageDir}/package.json depends on ${name}`);
        }
        if (/(^|\/)(apps|packages\/db|packages\/hub-db)(\/|$)/.test(spec)) {
          violations.push(`${packageDir}/package.json references forbidden path in ${name}: ${spec}`);
        }
      }
      const pkgViolations = assertNoForbiddenImports(
        packageDir,
        SHARED_FORBIDDEN_PACKAGES,
        [resolve(ROOT, 'apps'), resolve(ROOT, 'packages/db'), resolve(ROOT, 'packages/hub-db')],
      );
      violations.push(...pkgViolations);
    }
    expect(violations).toEqual([]);
  });

  it('共享套件內部相依受限：wire／design-tokens 零內部相依，contracts 僅 wire，ui 僅 design-tokens', () => {
    const internalOf = (packageDir: string) =>
      dependencyEntries(readPackageJson(packageDir))
        .map(([name]) => name)
        .filter((name) => name.startsWith('@comclass/'));
    expect(internalOf('packages/wire'), 'packages/wire').toEqual([]);
    expect(internalOf('packages/design-tokens'), 'packages/design-tokens').toEqual([]);
    expect(internalOf('packages/contracts'), 'packages/contracts').toEqual(['@comclass/wire']);
    expect(internalOf('packages/ui'), 'packages/ui').toEqual(['@comclass/design-tokens']);
  });

  it('@comclass/wire 授權為 MIT 且零內部依賴（僅 zod）', () => {
    const pkg = readPackageJson('packages/wire');
    expect(pkg.license).toBe('MIT');
    const deps = Object.keys((pkg.dependencies ?? {}) as Record<string, unknown>).sort();
    expect(deps).toEqual(['zod']);
    const internal = dependencyEntries(pkg)
      .map(([name]) => name)
      .filter((name) => name.startsWith('@comclass/'));
    expect(internal).toEqual([]);
  });

  it('apps/hub-api 與 packages/hub-db 不得依賴 @comclass/db', () => {
    const violations: string[] = [];
    for (const packageDir of ['apps/hub-api', 'packages/hub-db']) {
      // 公開 CE 鏡像不含私有母核心套件。
      if (!existsSync(join(ROOT, packageDir, 'package.json'))) continue;
      const pkg = readPackageJson(packageDir);
      for (const [name, spec] of dependencyEntries(pkg)) {
        if (name === '@comclass/db') violations.push(`${packageDir}/package.json depends on @comclass/db`);
        if (/(^|\/)packages\/db(\/|$)/.test(spec)) {
          violations.push(`${packageDir}/package.json references packages/db in ${name}: ${spec}`);
        }
      }
      violations.push(
        ...assertNoForbiddenImports(packageDir, ['@comclass/db'], [resolve(ROOT, 'packages/db')]),
      );
    }
    expect(violations).toEqual([]);
  });

  it('platform/ai 執行期相依僅 wire／fastify／zod，零 @comclass/db 與 apps/*', () => {
    // 公開 CE 鏡像不含 platform/ai。
    if (!existsSync(join(ROOT, 'platform/ai/package.json'))) return;
    const pkg = readPackageJson('platform/ai');
    const runtimeDeps = Object.keys((pkg.dependencies ?? {}) as Record<string, unknown>).sort();
    expect(runtimeDeps).toEqual(['@comclass/wire', 'fastify', 'zod']);

    const violations: string[] = [];
    for (const [name, spec] of dependencyEntries(pkg)) {
      if (name === '@comclass/db' || name === '@comclass/hub-db') {
        violations.push(`platform/ai/package.json depends on ${name}`);
      }
      if (APP_PACKAGE_NAMES.includes(name as (typeof APP_PACKAGE_NAMES)[number])) {
        violations.push(`platform/ai/package.json depends on app package ${name}`);
      }
      if (/(^|\/)(apps|packages\/db|packages\/hub-db)(\/|$)/.test(spec)) {
        violations.push(`platform/ai/package.json references forbidden path in ${name}: ${spec}`);
      }
    }
    expect(violations).toEqual([]);
    expect(existsSync(join(ROOT, 'platform/ai/package.json'))).toBe(true);
  });

  it('platform/bridge 執行期相依白名單（wire／fastify／zod／drizzle-orm／pg）與零 CE import', () => {
    // 公開 CE 鏡像不含 platform/bridge。
    if (!existsSync(join(ROOT, 'platform/bridge/package.json'))) return;
    const pkg = readPackageJson('platform/bridge');
    const runtimeDeps = Object.keys((pkg.dependencies ?? {}) as Record<string, unknown>).sort();
    expect(runtimeDeps).toEqual(['@comclass/wire', 'drizzle-orm', 'fastify', 'pg', 'zod']);

    const forbiddenPackages = [
      '@comclass/contracts',
      '@comclass/db',
      '@comclass/hub-db',
      '@comclass/ui',
      '@comclass/design-tokens',
      '@comclass/whiteboard-sync',
      '@comclass/offline-sync',
      ...APP_PACKAGE_NAMES,
    ];
    const violations: string[] = [];
    for (const [name, spec] of dependencyEntries(pkg)) {
      if (forbiddenPackages.includes(name)) {
        violations.push(`platform/bridge/package.json depends on ${name}`);
      }
      if (/(^|\/)(apps|packages\/(?:contracts|db|hub-db|ui|design-tokens|whiteboard-sync|offline-sync))(\/|$)/.test(spec)) {
        violations.push(`platform/bridge/package.json references forbidden path in ${name}: ${spec}`);
      }
    }
    violations.push(
      ...assertNoForbiddenImports(
        'platform/bridge',
        forbiddenPackages,
        [
          resolve(ROOT, 'apps'),
          resolve(ROOT, 'packages/contracts'),
          resolve(ROOT, 'packages/db'),
          resolve(ROOT, 'packages/hub-db'),
          resolve(ROOT, 'packages/ui'),
          resolve(ROOT, 'packages/design-tokens'),
          resolve(ROOT, 'packages/whiteboard-sync'),
          resolve(ROOT, 'packages/offline-sync'),
        ],
      ),
    );
    expect(violations).toEqual([]);
    expect(existsSync(join(ROOT, 'platform/bridge/package.json'))).toBe(true);
  });

  it('邊界掃描根目錄與檔案存在（避免檔案系統路徑 flake）', () => {
    expect(statSync(ROOT).isDirectory()).toBe(true);
    for (const packageDir of SHARED_PACKAGES) {
      expect(existsSync(join(ROOT, packageDir, 'package.json')), packageDir).toBe(true);
    }
    for (const optionalPackageDir of [
      'apps/hub-api',
      'packages/hub-db',
      'platform/ai',
      'platform/bridge',
    ]) {
      if (existsSync(join(ROOT, optionalPackageDir))) {
        expect(
          existsSync(join(ROOT, optionalPackageDir, 'package.json')),
          optionalPackageDir,
        ).toBe(true);
      }
    }
  });
});
