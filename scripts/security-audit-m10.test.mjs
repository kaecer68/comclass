import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GLOBAL_RLS_WHITELIST,
  evaluateRlsRows,
  isCorsOriginBlocked,
  sanitizeAuditError,
} from './security-audit-m10.mjs';

test('RLS 稽核：全部業務表強制 RLS 時通過', () => {
  const result = evaluateRlsRows([
    { table_name: 'users', row_security: true, force_row_security: true },
    { table_name: 'sessions', row_security: true, force_row_security: true },
  ]);
  assert.equal(result.passed, true);
  assert.equal(result.totalTables, 2);
  assert.equal(result.forcedRlsTables, 2);
  assert.deepEqual(result.unexpectedMissing, []);
});

test('RLS 稽核：白名單例外須明列理由，未報備漏網會失敗', () => {
  const result = evaluateRlsRows([
    { table_name: 'users', row_security: true, force_row_security: true },
    { table_name: 'curriculum_standards', row_security: false, force_row_security: false },
    { table_name: 'organizations', row_security: false, force_row_security: false },
    { table_name: 'ai_task_registry', row_security: false, force_row_security: false },
  ]);
  assert.equal(result.passed, true);
  assert.equal(result.exceptions.length, 3);
  assert.ok(result.exceptions.every((item) => item.reason.length > 0));
  assert.ok('curriculum_standards' in GLOBAL_RLS_WHITELIST);
  assert.ok('organizations' in GLOBAL_RLS_WHITELIST);
  assert.ok('ai_task_registry' in GLOBAL_RLS_WHITELIST);

  const failed = evaluateRlsRows([
    { table_name: 'users', row_security: true, force_row_security: true },
    { table_name: 'mystery_business_table', row_security: false, force_row_security: false },
  ]);
  assert.equal(failed.passed, false);
  assert.equal(failed.unexpectedMissing.length, 1);
  assert.equal(failed.unexpectedMissing[0].table, 'mystery_business_table');
});

test('CORS 稽核：邪惡來源不得取得對應 ACAO', () => {
  assert.equal(isCorsOriginBlocked('https://evil.example.com', 'https://evil.example.com'), false);
  assert.equal(isCorsOriginBlocked('https://evil.example.com', null), true);
  assert.equal(isCorsOriginBlocked('https://evil.example.com', 'https://comclass.org'), true);
});

test('稽核錯誤訊息會遮蔽密碼／token 等敏感欄位', () => {
  assert.equal(sanitizeAuditError({ code: '42501' }), '42501');
  const sanitized = sanitizeAuditError(new Error('connect failed password=secret token=abc123'));
  assert.ok(!sanitized.includes('secret'));
  assert.ok(!sanitized.includes('abc123'));
});


test('Caddyfile 主站與 Hub 站點皆套用 security_headers 與 CSP-Report-Only 白名單', () => {
  const caddyfile = readFileSync(
    new URL('../deploy/self-hosted/Caddyfile', import.meta.url),
    'utf8',
  );
  assert.match(caddyfile, /\(security_headers\)\s*\{/);
  assert.match(caddyfile, /X-Content-Type-Options "nosniff"/);
  assert.match(caddyfile, /Referrer-Policy "strict-origin-when-cross-origin"/);
  assert.match(
    caddyfile,
    /Permissions-Policy "camera=\(self\), microphone=\(self\), display-capture=\(self\), geolocation=\(self\)"/,
  );
  assert.match(caddyfile, /Content-Security-Policy-Report-Only/);
  assert.match(caddyfile, /https:\/\/www\.youtube-nocookie\.com/);
  assert.match(caddyfile, /https:\/\/www\.canva\.com/);
  assert.match(caddyfile, /https:\/\/phet\.colorado\.edu/);
  assert.match(caddyfile, /blob:/);
  assert.match(caddyfile, /data:/);
  const mainSite = caddyfile.slice(caddyfile.indexOf('{$DOMAIN:localhost}'));
  const hubSite = caddyfile.slice(caddyfile.indexOf('http://{$HUB_DOMAIN:learn.localhost}'));
  assert.match(mainSite, /import security_headers/);
  assert.match(hubSite, /import security_headers/);
});

test('Helm ClamAV 記憶體上限已對齊為 2Gi', () => {
  const values = readFileSync(
    new URL('../deploy/cloud/helm/comclass/values.yaml', import.meta.url),
    'utf8',
  );
  assert.match(values, /limits: \{ cpu: 500m, memory: 2Gi \}/);
});
