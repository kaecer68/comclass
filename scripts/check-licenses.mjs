#!/usr/bin/env node
// 授權白名單檢查器（紅線 1：AGPL-3.0-only 相容套件白名單）
// 禁止引入 tldraw / SSPL / BSL 或任何專有授權套件。
import { execSync } from 'node:child_process';

export const ALLOWED_LICENSES = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0',
  'MPL-2.0', 'LGPL-3.0', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'GPL-3.0', 'GPL-3.0-only',
  'AGPL-3.0', 'AGPL-3.0-only', 'Unlicense', 'CC0-1.0', 'CC-BY-4.0', '0BSD', 'BlueOak-1.0.0',
  // ESLint 9 透過 js-yaml 間接帶入 argparse；Python-2.0 為 AGPL 相容的寬鬆授權。
  'Python-2.0',
  '(MIT OR Apache-2.0)', '(MIT OR CC0-1.0)', '(BSD-2-Clause OR MIT OR Apache-2.0)',
  '(MPL-2.0 OR Apache-2.0)', '(MIT AND Zlib)', '(Apache-2.0 AND BSD-3-Clause)'
]);

export const PACKAGE_LICENSE_OVERRIDES = new Map([
  ['khroma', 'MIT'],
  // Hocuspocus Redis extension 的傳遞依賴；套件內 LICENSE.md 為 MIT，
  // 但 npm metadata 誤標為 UNLICENSED。
  ['@sesamecare-oss/redlock', 'MIT'],
  // livekit-client 的 WebRTC 統計依賴；package.json 的 license 欄位為 MIT，
  // 舊式 licenses 陣列另列 GPL-2.0，實際可選 MIT。
  ['machina', 'MIT'],
]);

export function validateLicenseList(items) {
  const violations = items.filter((item) => {
    const license = PACKAGE_LICENSE_OVERRIDES.get(item.name) ?? item.license;
    return !ALLOWED_LICENSES.has(String(license).trim());
  });
  return { total: items.length, violations };
}

/**
 * pnpm `licenses list --json` 的輸出格式在不同 pnpm 版本間略有差異：
 * - `{ "MIT": [ { name, version, ... } ] }`
 * - `{ "MIT": { "pkg-name": { ... } } }`
 * 此處統一壓平為 `{ name, license }` 陣列，避免因格式差異誤判授權。
 */
export function flattenLicenseOutput(parsed) {
  return Object.entries(parsed).flatMap(([license, value]) => {
    if (Array.isArray(value)) {
      return value.map((pkg) => ({
        name: typeof pkg === 'string' ? pkg : (pkg?.name ?? '<unknown>'),
        license,
      }));
    }
    if (value && typeof value === 'object') {
      return Object.keys(value).map((name) => ({ name, license }));
    }
    return [];
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const raw = execSync('pnpm licenses list --json', { encoding: 'utf8' });
  const parsed = JSON.parse(raw);
  const flat = flattenLicenseOutput(parsed);
  const result = validateLicenseList(flat);
  if (result.violations.length > 0) {
    console.error('License policy violations:', result.violations);
    process.exit(1);
  }
  console.log(`License check passed (${result.total} packages).`);
}
