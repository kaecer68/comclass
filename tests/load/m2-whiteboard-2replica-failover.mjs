import { HocuspocusProvider } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_URL ?? 'ws://127.0.0.1:8080';
const CLIENTS = Number(process.env.CLIENTS ?? 10);
const FAILOVER_DELAY_MS = Number(process.env.FAILOVER_DELAY_MS ?? 12_000);
const RECONNECT_TIMEOUT_MS = Number(process.env.RECONNECT_TIMEOUT_MS ?? 45_000);
const BLOCK_ID = '0193f300-0000-7000-8000-000000000001';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

async function waitFor(label, check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${label}`);
}

function element(id, round) {
  return {
    id,
    type: 'freedraw',
    x: round,
    y: round,
    width: 20,
    height: 10,
    angle: 0,
    isDeleted: false,
    updated: Date.now(),
    version: round,
  };
}

async function connect(documentName, token) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `${WS_URL}/ws/whiteboard/${documentName.split(':')[1]}`,
    WebSocketPolyfill: WebSocket,
    name: documentName,
    token,
    document,
    flushDelay: 10,
  });
  const statuses = [];
  provider.on('status', ({ status }) => statuses.push(status));
  await waitFor('initial provider sync', () => provider.synced, 15_000);
  return { document, provider, statuses };
}

async function main() {
  const stamp = Date.now();
  const auth = process.env.DEMO_EMAIL
    ? await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: process.env.DEMO_EMAIL,
          password: process.env.DEMO_PASSWORD ?? 'Demo1234!',
        }),
      })
    : await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          orgName: '2-replica failover',
          orgSlug: `replica-failover-${stamp}`,
          email: `replica-failover-${stamp}@example.com`,
          password: 'Password123!',
          displayName: 'Failover Teacher',
        }),
      });

  const lesson = await api('/lessons', {
    method: 'POST',
    headers: { authorization: `Bearer ${auth.token}` },
    body: JSON.stringify({
      title: `2-replica failover ${stamp}`,
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: BLOCK_ID,
            type: 'whiteboard',
            phase: 'in_class',
            order: 0,
            title: 'Failover whiteboard',
            curriculumCodes: [],
            payload: { mode: 'class' },
          },
        ],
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
      body: JSON.stringify({
        joinCode: session.joinCode,
        displayName: `Failover-${index}`,
        inPhysicalRoom: true,
      }),
    });
    tokens.push(joined.wsToken);
  }

  const documentName = `wb:${session.sessionId}:${BLOCK_ID}:class:`;
  const clients = [];
  for (const token of tokens) {
    clients.push(await connect(documentName, token));
  }

  for (const [index, client] of clients.entries()) {
    client.document.getMap('elements').set(`before-${index}`, element(`before-${index}`, 1));
  }
  await waitFor(
    'initial 10 elements',
    () => clients.every((client) => client.document.getMap('elements').size === CLIENTS),
    15_000,
  );

  console.log(`READY_FOR_FAILOVER session=${session.sessionId} clients=${CLIENTS}`);
  await sleep(FAILOVER_DELAY_MS);

  await waitFor(
    'disconnect after replica loss',
    () => clients.some((client) => client.statuses.includes('disconnected')),
    15_000,
  );
  await waitFor(
    'reconnect to surviving replica',
    () =>
      clients.every(
        (client) => client.statuses.at(-1) === 'connected' && client.provider.synced,
      ),
    RECONNECT_TIMEOUT_MS,
  );

  clients[0].document.getMap('elements').set('after-failover', element('after-failover', 2));
  await waitFor(
    'post-failover element on every client',
    () =>
      clients.every((client) => client.document.getMap('elements').has('after-failover')),
    RECONNECT_TIMEOUT_MS,
  );
  await waitFor(
    'post-failover state has all elements',
    () => clients.every((client) => client.document.getMap('elements').size === CLIENTS + 1),
    15_000,
  );

  const sizes = clients.map((client) => client.document.getMap('elements').size);
  console.log(
    `FAILOVER_PASS clients=${CLIENTS} sizes=${sizes.join(',')} session=${session.sessionId}`,
  );

  for (const client of clients) {
    client.provider.destroy();
    client.document.destroy();
  }
  await api(`/sessions/${session.sessionId}/end`, {
    method: 'POST',
    headers: { authorization: `Bearer ${auth.token}` },
    body: '{}',
  }).catch(() => {});
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
