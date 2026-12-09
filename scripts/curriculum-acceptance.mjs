#!/usr/bin/env node
// M5 Exit Gate：20 跨領域主題 × 課綱 Top-3 教師認可率
//
// 用法（Mac Mini，於 deploy/self-hosted/.env 同層 source 後）：
//   BASE_URL=https://comclass.goluck.uk EMAIL=... PASSWORD=... \
//   AI_BASE_URL=... AI_API_KEY=... LLM_MODEL=... \
//     node scripts/curriculum-acceptance.mjs [--strict]
//
// 判準：20 主題中 ≥70% 的 Top-3（向量模式優先）至少含 1 條教師可認可條目。
// 認可判定：以 LLM 扮演臺灣國中教師，依「能否支撐該主題教學」0/1 判定；屬自動化代理指標，非真人教師普查。

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.env.BASE_URL ?? 'https://comclass.goluck.uk';
const email = process.env.EMAIL ?? 'demo-teacher@demo.edu.tw';
const password = process.env.PASSWORD ?? '';
const strict = process.argv.includes('--strict');

const topics = [
  '水循環與水資源',
  '天氣與氣候變遷',
  '空氣與氣壓',
  '電與電路',
  '聲音與光',
  '力與運動',
  '植物生長',
  '食物鏈與生態',
  '一元一次方程式',
  '三角形與幾何推理',
  '機率與統計',
  '臺灣地理與城鄉發展',
  '臺灣歷史與多元族群',
  '公民與法治',
  '經濟與消費',
  '閱讀理解與寫作',
  '英語溝通',
  '視覺藝術與美感',
  '音樂與表演',
  '健康體適能與飲食',
];

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!response.ok) throw new Error(`${url} -> ${response.status}: ${text.slice(0, 160)}`);
  return body;
}

async function login() {
  const body = await request(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return body.token;
}

async function judge(topic, candidates) {
  const body = await request(`${(process.env.AI_BASE_URL ?? '').replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.AI_API_KEY ? { authorization: `Bearer ${process.env.AI_API_KEY}` } : {}),
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL ?? 'MiniMax-M3.1-Flash',
      max_tokens: 400,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            '你是臺灣國中教師。給你一個教學主題與三條課綱條目，判斷任一條目能否支撐該主題的課堂教學（概念對齊、可發展活動）。只回 JSON：{"acceptable":true|false,"bestCode":"代號或空字串","reason":"20字內"}。',
        },
        {
          role: 'user',
          content: JSON.stringify({ topic, candidates }),
        },
      ],
    }),
  });
  const content = body.choices?.[0]?.message?.content ?? '';
  const match = /\{[\s\S]*\}/.exec(content);
  if (!match) throw new Error(`judge 非 JSON：${content.slice(0, 80)}`);
  return JSON.parse(match[0]);
}

const token = await login();
const results = [];
for (const topic of topics) {
  try {
    const search = await request(
      `${base}/api/v1/curriculum/search?q=${encodeURIComponent(topic)}&limit=5`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    const top3 = search.results.slice(0, 3).map((row) => ({ code: row.code, text: row.text }));
    if (top3.length === 0) {
      results.push({ topic, mode: search.mode, acceptable: false, reason: '查無條目' });
      process.stdout.write(`· ${topic}（${search.mode}）→ 查無\n`);
      continue;
    }
    const verdict = await judge(topic, top3);
    results.push({
      topic,
      mode: search.mode,
      acceptable: Boolean(verdict.acceptable),
      bestCode: verdict.bestCode ?? '',
      reason: verdict.reason ?? '',
      top3: top3.map((row) => row.code),
    });
    process.stdout.write(`· ${topic}（${search.mode}）→ ${verdict.acceptable ? '可' : '不可'} ${verdict.bestCode ?? ''}\n`);
  } catch (error) {
    results.push({ topic, acceptable: false, reason: `ERROR: ${String(error.message).slice(0, 120)}` });
    process.stdout.write(`· ${topic} → ERROR ${String(error.message).slice(0, 100)}\n`);
  }
}

const accepted = results.filter((row) => row.acceptable).length;
const ratio = results.length === 0 ? 0 : accepted / results.length;
const summary = {
  generatedAt: new Date().toISOString(),
  base,
  topics: topics.length,
  accepted,
  acceptanceRatio: ratio,
  threshold: 0.7,
  passed: ratio >= 0.7,
  results,
};

console.log('\n== 課綱 Top-3 教師認可率 ==');
console.log(`${(ratio * 100).toFixed(0)}%（${accepted}/${topics.length}）· 判準 ≥70% → ${summary.passed ? 'PASS' : 'FAIL'}`);

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.join(here, '..', 'docs', 'progress', 'curriculum-acceptance.json');
await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(`已寫入 ${outFile}`);
if (strict && !summary.passed) process.exit(1);
