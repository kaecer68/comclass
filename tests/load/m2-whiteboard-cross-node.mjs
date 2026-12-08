import { HocuspocusProvider } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
const WS_URLS = (process.env.WS_URLS ?? '').split(',').filter(Boolean);
const CLIENTS = Number(process.env.CLIENTS ?? 30);
const ROUNDS = Number(process.env.ROUNDS ?? 5);
const P95_BUDGET_MS = Number(process.env.P95_BUDGET_MS ?? 150);
const BLOCK_ID = '0193f300-0000-7000-8000-000000000001';

async function api(path, init = {}) {
  const response = await fetch(`${BASE_URL}/api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function waitFor(label, check, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await sleep(20);
  }
  throw new Error(`timeout waiting for ${label}`);
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index] ?? 0;
}

function element(index, round) {
  return {
    id: `cross-${index}`,
    type: 'freedraw',
    x: index + round,
    y: index - round,
    width: 20,
    height: 10,
    angle: 0,
    isDeleted: false,
    updated: Date.now(),
    version: round + 1,
  };
}

async function connect(index, documentName, token) {
  const url = WS_URLS[index % WS_URLS.length];
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `${url}/ws/whiteboard/${documentName.split(':')[1]}`,
    WebSocketPolyfill: WebSocket,
    name: documentName,
    token,
    document,
    flushDelay: 10,
  });
  await waitFor('sync', () => provider.synced, 15_000);
  return { index, document, provider, url };
}

async function main() {
  if (WS_URLS.length < 2) throw new Error('WS_URLS must contain at least two replica URLs');
  const stamp = Date.now();
  const auth = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD ?? 'Demo1234!' }),
  });
  const lesson = await api('/lessons', {
    method: 'POST',
    headers: { authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({
      title: `cross-node ${stamp}`,
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [{ id: BLOCK_ID, type: 'whiteboard', phase: 'in_class', order: 0, title: 'Cross node', curriculumCodes: [], payload: { mode: 'class' } }],
      },
    }),
  });
  const session = await api('/sessions', {
    method: 'POST',
    headers: { authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({ lessonId: lesson.id }),
  });
  const tokens = [session.wsToken];
  for (let index = 1; index < CLIENTS; index += 1) {
    const joined = await api('/sessions/join', {
      method: 'POST',
      body: JSON.stringify({ joinCode: session.joinCode, displayName: `Cross-${index}`, inPhysicalRoom: true }),
    });
    tokens.push(joined.wsToken);
  }
  const documentName = `wb:${session.sessionId}:${BLOCK_ID}:class:`;
  const clients = [];
  for (let index = 0; index < CLIENTS; index += 1) {
    clients.push(await connect(index, documentName, tokens[index]));
  }
  const latencies = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const started = Date.now();
    for (const client of clients) {
      client.document.transact(() => {
        client.document.getMap('elements').set(`cross-${client.index}`, element(client.index, round));
      });
    }
    await waitFor(
      `round ${round + 1}`,
      () => clients.every((client) => {
        const values = [...client.document.getMap('elements').values()];
        return values.length === CLIENTS && values.every((value) => value.version >= round + 1);
      }),
      30_000,
    );
    latencies.push(...clients.map(() => Date.now() - started));
  }
  const p95 = percentile(latencies, 0.95);
  console.log(JSON.stringify({
    clients: CLIENTS, rounds: ROUNDS, p95Ms: Math.round(p95), maxMs: Math.max(...latencies),
    budgetMs: P95_BUDGET_MS, urls: WS_URLS, sizes: clients.map((c) => c.document.getMap('elements').size),
    pass: p95 < P95_BUDGET_MS,
  }));
  for (const client of clients) { client.provider.destroy(); client.document.destroy(); }
  await api(`/sessions/${session.sessionId}/end`, { method: 'POST', headers: { authorization: `Bearer ${auth.token}` }, body: '{}' }).catch(() => {});
}

main().catch((error) => { console.error(error); process.exit(1); });
