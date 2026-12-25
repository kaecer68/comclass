#!/usr/bin/env node
// 影響力證明離線驗證：簽章（Ed25519）與 PDF 雜湊比對
// 用法：node scripts/verify-impact.mjs <verify-url|attestation-id> [pdf-path]
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const target = process.argv[2];
if (!target) {
  console.error('用法：node scripts/verify-impact.mjs <verify-url|attestation-id> [pdf-path]');
  process.exit(1);
}
const base = process.env.BASE_URL ?? 'https://comclass.goluck.uk';
const verifyUrl = /^https?:\/\//.test(target)
  ? target
  : `${base}/api/v1/impact/attestations/${target}/verify`;

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

const response = await fetch(verifyUrl);
if (!response.ok) {
  console.error(`取得驗證資料失敗：HTTP ${response.status}`);
  process.exit(1);
}
const data = await response.json();
const canonical = stableStringify(data.payload);
const okSignature = cryptoVerify(
  null,
  Buffer.from(canonical, 'utf8'),
  createPublicKey({ key: Buffer.from(data.publicKey, 'base64'), format: 'der', type: 'spki' }),
  Buffer.from(data.signature, 'base64'),
);
console.log(`簽章驗證：${okSignature ? 'PASS' : 'FAIL'}（Ed25519）`);

let okPdf = null;
if (process.argv[3]) {
  const pdf = await readFile(process.argv[3]);
  const hash = createHash('sha256').update(pdf).digest('hex');
  okPdf = hash === data.pdfSha256;
  console.log(`PDF 雜湊：${okPdf ? 'PASS' : 'FAIL'}（${hash.slice(0, 16)}…）`);
}
console.log(`證明編號：${data.attestationId}`);
console.log(`教師／機構：${data.payload.teacher}／${data.payload.organization}`);
console.log(`期間：${data.payload.period.start.slice(0, 10)} 至 ${data.payload.period.end.slice(0, 10)}`);
const m = data.payload.metrics;
console.log(`指標：有效課堂 ${m.countedSessions}、學生 ${m.distinctStudents}、教案 ${m.distinctLessons}、${m.totalMinutes} 分鐘、跨機構 Fork ${m.crossOrgFork ?? m.crossOrgForks}`);

if (!okSignature || okPdf === false) process.exit(1);
