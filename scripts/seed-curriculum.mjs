#!/usr/bin/env node
/**
 * 課綱語料匯入：node scripts/seed-curriculum.mjs <json-path>
 * JSON: [{ code, subject, stage, domain?, text }]
 * 設定 EMBEDDING_BASE_URL/EMBEDDING_MODEL/EMBEDDING_API_KEY 時同步寫入向量（維度 1024）。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) {
  console.error('用法：node scripts/seed-curriculum.mjs <json-path>');
  process.exit(1);
}
const standards = JSON.parse(readFileSync(path, 'utf8'));
const sqlOut = process.env.SQL_OUT;
const pg = sqlOut ? null : (await import('pg')).default;
const client = sqlOut ? null : new pg.Client({ connectionString: process.env.DATABASE_URL });
if (client) await client.connect();
const statements = [];

async function embed(text) {
  const baseUrl = process.env.EMBEDDING_BASE_URL;
  const model = process.env.EMBEDDING_MODEL;
  if (!baseUrl || !model) return null;
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/embeddings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.EMBEDDING_API_KEY
        ? { authorization: `Bearer ${process.env.EMBEDDING_API_KEY}` }
        : {}),
    },
    body: JSON.stringify({ model, input: text }),
  });
  if (!response.ok) return null;
  const payload = await response.json();
  const vector = payload.data?.[0]?.embedding;
  return Array.isArray(vector) && vector.length === 1024 ? vector : null;
}

let inserted = 0;
for (const standard of standards) {
  const vector = await embed(standard.text);
  const literal = vector ? `[${vector.map((v) => v.toFixed(6)).join(',')}]` : null;
  const values = [standard.code, standard.subject, standard.stage, standard.domain ?? null, standard.text, literal];
  if (sqlOut) {
    const escape = (value) => (value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`);
    statements.push(
      `INSERT INTO curriculum_standards (code, subject, stage, domain, text, embedding)
VALUES (${values.map(escape).join(', ')})
ON CONFLICT (code) DO UPDATE
  SET subject = EXCLUDED.subject,
      stage = EXCLUDED.stage,
      domain = EXCLUDED.domain,
      text = EXCLUDED.text,
      embedding = COALESCE(EXCLUDED.embedding, curriculum_standards.embedding),
      updated_at = now();`,
    );
  } else {
    await client.query(
      `INSERT INTO curriculum_standards (code, subject, stage, domain, text, embedding)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO UPDATE
         SET subject = EXCLUDED.subject,
             stage = EXCLUDED.stage,
             domain = EXCLUDED.domain,
             text = EXCLUDED.text,
             embedding = COALESCE(EXCLUDED.embedding, curriculum_standards.embedding),
             updated_at = now()`,
      values,
    );
  }
  inserted += 1;
}
if (sqlOut) {
  writeFileSync(sqlOut, statements.join('\n'));
  console.log(`課綱語料 SQL 產生完成：${inserted} 條 → ${sqlOut}`);
} else {
  await client.end();
  console.log(`課綱語料匯入完成：${inserted} 條`);
}
