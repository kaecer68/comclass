#!/usr/bin/env node
// M5-C 舊教案回歸：10 份跨學科樣本 → 匯入 → 草案 → 量測解析率與耗時
//
// 用法：
//   BASE_URL=https://comclass.goluck.uk EMAIL=demo-teacher@demo.edu.tw PASSWORD='Demo1234!' \
//     node scripts/import-regression.mjs [--strict]
//
// 判準（M5 Exit Gate）：
//   1) 10 份樣本中 ≥80% 頁面由 AI 解析（未解析頁以「待校對」降級仍屬結構有效草案）
//   2) 15 頁 PPT 轉檔＋切片 < 120 秒
//   3) 全部草案通過伺服器端 LessonASTSchema（不合則 API 不會產出草案）

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const email = process.env.EMAIL ?? 'demo-teacher@demo.edu.tw';
const password = process.env.PASSWORD ?? '';
const strict = process.argv.includes('--strict');

const here = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.join(here, '..', 'docs', 'seed', 'import-samples');

const MIME_BY_EXT = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

async function api(pathname, options = {}, token) {
  const response = await fetch(`${base}${pathname}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!response.ok) {
    const error = new Error(`API ${pathname} -> ${response.status}: ${text.slice(0, 200)}`);
    error.status = response.status;
    throw error;
  }
  return body;
}

async function login() {
  const result = await api('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return result.token;
}

async function importFile(token, filename, buffer) {
  const ext = filename.split('.').pop().toLowerCase();
  const mimeType = MIME_BY_EXT[ext];
  const started = Date.now();
  const init = await api(
    '/api/v1/lessons/imports',
    { method: 'POST', body: JSON.stringify({ filename, mimeType, sizeBytes: buffer.length }) },
    token,
  );
  let offset = 0;
  while (offset < buffer.length) {
    const chunk = buffer.subarray(offset, Math.min(offset + init.chunkSize, buffer.length));
    await api(
      `/api/v1/lessons/imports/${init.id}/chunks/${offset}`,
      { method: 'PUT', body: chunk, headers: { 'content-type': 'application/octet-stream' } },
      token,
    );
    offset += chunk.length;
  }
  await api(`/api/v1/lessons/imports/${init.id}/finalize`, { method: 'POST', body: '{}' }, token);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const status = await api(`/api/v1/lessons/imports/${init.id}`, {}, token);
    if (status.status === 'draft' || status.status === 'failed') {
      return { ...status, elapsedMs: Date.now() - started };
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return { id: init.id, filename, status: 'timeout', elapsedMs: Date.now() - started };
}

function parseNotes(notes) {
  const match = /共 (\d+) 頁，AI 解析 (\d+) 頁/.exec(notes ?? '');
  return match ? { pages: Number(match[1]), aiPages: Number(match[2]) } : { pages: 0, aiPages: 0 };
}

const token = await login();
const entries = (await readdir(samplesDir)).filter((name) => !name.startsWith('.')).sort();
const results = [];

for (const filename of entries) {
  const buffer = await readFile(path.join(samplesDir, filename));
  process.stdout.write(`匯入 ${filename} … `);
  try {
    const status = await importFile(token, filename, buffer);
    const stats = parseNotes(status.draft?.notes);
    const blocks = status.draft?.ast?.blocks?.length ?? 0;
    results.push({
      filename,
      status: status.status,
      elapsedMs: status.elapsedMs,
      pages: status.pageCount ?? stats.pages,
      aiPages: stats.aiPages,
      blocks,
      mode: status.draft?.mode ?? null,
      notes: status.draft?.notes ?? status.error ?? null,
    });
    console.log(
      `${status.status} · ${((status.elapsedMs ?? 0) / 1000).toFixed(1)}s · ${blocks} 積木 · AI ${stats.aiPages}/${status.pageCount ?? stats.pages} 頁`,
    );
  } catch (error) {
    results.push({ filename, status: 'error', error: String(error.message), elapsedMs: 0 });
    console.log(`ERROR: ${String(error.message).slice(0, 160)}`);
  }
}

const okDrafts = results.filter((row) => row.status === 'draft');
const totalPages = okDrafts.reduce((sum, row) => sum + (row.pages ?? 0), 0);
const aiPages = okDrafts.reduce((sum, row) => sum + (row.aiPages ?? 0), 0);
const aiRatio = totalPages === 0 ? 0 : aiPages / totalPages;
const longPpt = results.find((row) => row.filename.includes('15頁'));
const longPptSeconds = longPpt ? (longPpt.elapsedMs ?? 0) / 1000 : Number.POSITIVE_INFINITY;
const draftRate = entries.length === 0 ? 0 : okDrafts.length / entries.length;

const summary = {
  generatedAt: new Date().toISOString(),
  base,
  files: entries.length,
  drafts: okDrafts.length,
  draftRate,
  pages: totalPages,
  aiPages,
  aiRatio,
  longPptSeconds,
  thresholds: { draftRate: 0.8, aiRatio: 0.8, longPptSeconds: 120 },
  passed:
    draftRate >= 0.8 && aiRatio >= 0.8 && longPptSeconds < 120,
  results,
};

console.log('\n== 回歸摘要 ==');
console.log(`草案率 ${(draftRate * 100).toFixed(0)}%（${okDrafts.length}/${entries.length}）`);
console.log(`AI 解析頁比 ${(aiRatio * 100).toFixed(0)}%（${aiPages}/${totalPages}）`);
console.log(`15 頁 PPT 耗時 ${Number.isFinite(longPptSeconds) ? longPptSeconds.toFixed(1) : '?'}s（門檻 <120s）`);
console.log(`判準：${summary.passed ? 'PASS' : 'FAIL'}`);

const outFile = path.join(here, '..', 'docs', 'progress', 'import-regression.json');
await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`已寫入 ${outFile}`);

if (strict && !summary.passed) process.exit(1);
