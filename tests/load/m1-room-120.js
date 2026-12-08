import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import ws from 'k6/ws';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3001';
const WS_URL = __ENV.WS_URL || 'ws://127.0.0.1:3002';
const CONNECTIONS = Number(__ENV.CONNECTIONS || 120);
const EXPECTED_BROADCASTS = 6;

export const options = {
  scenarios: {
    room_120: {
      executor: 'per-vu-iterations',
      vus: CONNECTIONS,
      iterations: 1,
      maxDuration: '40s',
    },
  },
  thresholds: {
    checks: ['rate==1.0'],
    ws_broadcast_p95_ms: ['p(95)<300'],
  },
};

const studentBroadcastLatency = new Trend('ws_broadcast_p95_ms', true);
const leadSelfLatency = new Trend('lead_self_latency_ms', true);

function post(path, payload, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = http.post(`${BASE_URL}${path}`, JSON.stringify(payload), { headers });
  if (response.status >= 300) {
    throw new Error(`${path} failed: ${response.status} ${response.body}`);
  }
  return response.json();
}

export function setup() {
  const stamp = Date.now();
  const auth = post('/api/v1/auth/register', {
    orgName: '壓測學校',
    orgSlug: `load-${stamp}`,
    email: `load-${stamp}@edu.tw`,
    password: 'Password123!',
    displayName: '壓測教師',
  });
  const blockA = `b-${stamp}-a`;
  const blockB = `b-${stamp}-b`;
  const lesson = post(
    '/api/v1/lessons',
    {
      title: '120 連線壓測',
      subject: '自然',
      gradeBand: '國中',
      ast: {
        schemaVersion: 1,
        blocks: [
          {
            id: blockA,
            type: 'presentation',
            phase: 'in_class',
            order: 0,
            title: '第一幕',
            curriculumCodes: [],
            payload: { slides: [{ title: 'A', markdown: 'A' }] },
          },
          {
            id: blockB,
            type: 'presentation',
            phase: 'in_class',
            order: 1,
            title: '第二幕',
            curriculumCodes: [],
            payload: { slides: [{ title: 'B', markdown: 'B' }] },
          },
        ],
      },
    },
    auth.token,
  );
  const session = post('/api/v1/sessions', { lessonId: lesson.id }, auth.token);
  const tokens = [session.wsToken];
  for (let index = 1; index < CONNECTIONS; index += 1) {
    const joined = post('/api/v1/sessions/join', {
      joinCode: session.joinCode,
      displayName: `學生 ${index}`,
      inPhysicalRoom: true,
    });
    tokens.push(joined.wsToken);
  }
  return { sessionId: session.sessionId, tokens, blockA, blockB };
}

export default function (data) {
  const token = data.tokens[__VU - 1];
  const isLead = __VU === 1;
  let connected = false;
  const receivedBroadcasts = new Set();

  ws.connect(
    `${WS_URL}/ws/sessions/${data.sessionId}?token=${encodeURIComponent(token)}`,
    {},
    (socket) => {
      socket.on('open', () => {
        connected = true;
      });
      socket.on('message', (raw) => {
        const message = JSON.parse(raw);
        if (message.type !== 'state.snapshot' || !message.state.lastCommandAtMs) return;
        if (
          message.state.activeBlockId !== data.blockA &&
          message.state.activeBlockId !== data.blockB
        ) {
          return;
        }
        const latency = Date.now() - message.state.lastCommandAtMs;
        if (isLead) {
          leadSelfLatency.add(latency);
        } else {
          studentBroadcastLatency.add(latency);
        }
        receivedBroadcasts.add(message.state.lastCommandAtMs);
      });
      socket.on('error', (error) => {
        console.error(String(error));
      });

      if (isLead) {
        let index = 0;
        socket.setTimeout(() => {
          socket.send(
            JSON.stringify({
              type: 'control.set_lock',
              requestId: 'load-warmup',
              payload: { locked: false },
            }),
          );
          socket.setInterval(() => {
            if (index >= EXPECTED_BROADCASTS) return;
            socket.send(
              JSON.stringify({
                type: 'control.goto_block',
                requestId: `load-${index}`,
                payload: {
                  blockId: index % 2 === 0 ? data.blockB : data.blockA,
                  sentAtMs: Date.now(),
                },
              }),
            );
            index += 1;
          }, 2000);
        }, 5000);
      }

      socket.setTimeout(() => socket.close(), 18000);
    },
  );

  check(connected, { 'websocket opened': (value) => value === true });
  if (!isLead) {
    check(receivedBroadcasts.size, {
      'received all six goto broadcasts': (value) => value === EXPECTED_BROADCASTS,
    });
  }
}
