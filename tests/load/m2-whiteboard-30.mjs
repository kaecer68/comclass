import { HocuspocusProvider } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3001';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:3002';
const CLIENTS = Number(process.env.CLIENTS || 30);
const P95_BUDGET_MS = Number(process.env.P95_BUDGET_MS || 150);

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

function makeElement(index) {
  return {
    id: `load-${index}`,
    type: 'rectangle',
    x: index * 12,
    y: index * 8,
    width: 80,
    height: 48,
    angle: 0,
    isDeleted: false,
    updated: Date.now(),
    version: 1,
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

async function main() {
  const stamp = Date.now();
  const auth = await post('/api/v1/auth/register', {
    orgName: '白板壓測學校',
    orgSlug: `wb-load-${stamp}`,
    email: `wb-load-${stamp}@edu.tw`,
    password: 'Password123!',
    displayName: '白板壓測老師',
  });
  const lesson = await post(
    '/api/v1/lessons',
    {
      title: '白板 30 人壓測',
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: '0193f300-0000-7000-8000-000000000001',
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

  const whiteboardUrl = `${WS_URL}/ws/whiteboard`;
  const clients = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const document = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: whiteboardUrl,
      WebSocketPolyfill: WebSocket,
      name: session.sessionId,
      token: tokens[index],
      document,
      flushDelay: 50,
    });
    await waitForSync(provider);
    clients.push({ index, document, provider });
  }

  const start = Date.now();
  const latencies = await Promise.all(
    clients.map(async (client) => {
      const completed = new Promise((resolve) => {
        const check = () => {
          if (activeElementCount(client.document) < CLIENTS) return;
          client.document.getMap('elements').unobserve(check);
          client.document.getArray('order').unobserve(check);
          resolve(Date.now() - start);
        };
        client.document.getMap('elements').observe(check);
        client.document.getArray('order').observe(check);
      });

      client.document.transact(() => {
        client.document.getMap('elements').set(`load-${client.index}`, makeElement(client.index));
      });
      return completed;
    }),
  );

  const finalCounts = clients.map((client) => activeElementCount(client.document));
  const p95 = percentile(latencies, 0.95);
  const max = Math.max(...latencies);
  const missing = finalCounts.filter((count) => count !== CLIENTS).length;

  for (const client of clients) {
    client.provider.destroy();
    client.document.destroy();
  }
  await post(`/api/v1/sessions/${session.sessionId}/end`, {}, auth.token).catch(() => {});

  console.log(
    JSON.stringify(
      {
        clients: CLIENTS,
        checks: '30/30 elements',
        missingClients: missing,
        whiteboard_sync_p95_ms: p95,
        whiteboard_sync_max_ms: max,
        budget_ms: P95_BUDGET_MS,
      },
      null,
      2,
    ),
  );

  if (missing > 0 || p95 >= P95_BUDGET_MS) {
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
