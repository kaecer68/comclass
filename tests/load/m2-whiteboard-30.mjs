import { HocuspocusProvider } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3001';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:3002';
const CLIENTS = Number(process.env.CLIENTS || 30);
const ROUNDS = Number(process.env.ROUNDS || 5);
const P95_BUDGET_MS = Number(process.env.P95_BUDGET_MS || 150);
const BLOCK_ID = '0193f300-0000-7000-8000-000000000001';

async function post(path, payload, token) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`${path} failed: ${response.status} ${JSON.stringify(body)}`);
  }
  return body;
}

function percentile(values, ratio) {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function makeElement(index, round) {
  return {
    id: `load-${index}`,
    type: 'freedraw',
    x: index * 12 + round,
    y: index * 8 + round,
    width: 80 + round,
    height: 48 + round,
    angle: 0,
    isDeleted: false,
    updated: Date.now(),
    version: round + 1,
  };
}

function activeElementCount(doc) {
  return [...doc.getMap('elements').values()].filter((element) => !element.isDeleted).length;
}

function waitForSync(provider, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('provider sync timeout')), timeoutMs);
    provider.on('synced', ({ state }) => {
      if (!state) return;
      clearTimeout(timeout);
      resolve();
    });
    provider.on('authenticationFailed', ({ reason }) => {
      clearTimeout(timeout);
      reject(new Error(`authentication failed: ${reason}`));
    });
  });
}

async function createClient(index, tokens, documentName) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `${WS_URL}/ws/whiteboard/${documentName.split(':')[1]}`,
    WebSocketPolyfill: WebSocket,
    name: documentName,
    token: tokens[index],
    document,
    flushDelay: 50,
  });
  await waitForSync(provider);
  return { index, document, provider };
}

async function main() {
  const stamp = Date.now();
  const auth = process.env.DEMO_EMAIL
    ? await post('/api/v1/auth/login', {
        email: process.env.DEMO_EMAIL,
        password: process.env.DEMO_PASSWORD || 'Demo1234!',
      })
    : await post('/api/v1/auth/register', {
        orgName: '白板壓測學校',
        orgSlug: `wb-load-${stamp}`,
        email: `wb-load-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '白板壓測老師',
      });
  const lesson = await post(
    '/api/v1/lessons',
    {
      title: '白板 30 人連續繪圖壓測',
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
            title: '全班共筆',
            curriculumCodes: [],
            payload: { mode: 'class' },
          },
        ],
      },
    },
    auth.token,
  );
  const session = await post('/api/v1/sessions', { lessonId: lesson.id }, auth.token);

  const tokens = [session.wsToken];
  for (let index = 1; index < CLIENTS; index += 1) {
    const joined = await post('/api/v1/sessions/join', {
      joinCode: session.joinCode,
      displayName: `壓測學生 ${index}`,
      inPhysicalRoom: true,
    });
    tokens.push(joined.wsToken);
  }

  const documentName = `wb:${session.sessionId}:${BLOCK_ID}:class:`;
  const clients = [];
  for (let index = 0; index < tokens.length; index += 1) {
    clients.push(await createClient(index, tokens, documentName));
  }

  const latencies = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const start = Date.now();
    const roundLatencies = await Promise.all(
      clients.map(async (client) => {
        const seen = new Promise((resolve) => {
          const check = () => {
            const elements = [...client.document.getMap('elements').values()];
            if (elements.filter((element) => !element.isDeleted).length < CLIENTS) return;
            const complete = elements.every(
              (element) => typeof element.version === 'number' && element.version >= round + 1,
            );
            if (!complete) return;
            client.document.getMap('elements').unobserve(check);
            resolve(Date.now() - start);
          };
          client.document.getMap('elements').observe(check);
          check();
        });
        client.document.transact(() => {
          client.document
            .getMap('elements')
            .set(`load-${client.index}`, makeElement(client.index, round));
        });
        return seen;
      }),
    );
    latencies.push(...roundLatencies);
  }

  const finalCounts = clients.map((client) => activeElementCount(client.document));
  const p95 = percentile(latencies, 0.95);
  const max = Math.max(...latencies);
  const missing = finalCounts.filter((count) => count !== CLIENTS).length;

  const reconnectTargets = clients.slice(0, Math.min(3, clients.length));
  for (const client of reconnectTargets) {
    client.provider.destroy();
    client.document.destroy();
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  const reconnected = [];
  for (const old of reconnectTargets) {
    reconnected.push(await createClient(old.index, tokens, documentName));
  }
  const reconnectMissing = reconnected.filter(
    (client) => activeElementCount(client.document) !== CLIENTS,
  ).length;

  for (const client of [...clients.slice(reconnectTargets.length), ...reconnected]) {
    client.provider.destroy();
    client.document.destroy();
  }
  await post(`/api/v1/sessions/${session.sessionId}/end`, {}, auth.token).catch(() => {});

  console.log(
    JSON.stringify(
      {
        clients: CLIENTS,
        rounds: ROUNDS,
        elements: `${CLIENTS}/${CLIENTS}`,
        missingClients: missing,
        reconnectedClients: reconnected.length,
        reconnectMissingClients: reconnectMissing,
        whiteboard_sync_p95_ms: p95,
        whiteboard_sync_max_ms: max,
        budget_ms: P95_BUDGET_MS,
      },
      null,
      2,
    ),
  );

  if (missing > 0 || reconnectMissing > 0 || p95 >= P95_BUDGET_MS) {
    return 1;
  }
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
