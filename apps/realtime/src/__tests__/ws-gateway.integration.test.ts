import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import WebSocket from 'ws';
import { SignJWT } from 'jose';
import { buildRealtimeApp, InMemoryEventBus } from '../ws-gateway.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

async function signWsToken(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
}

describe('WebSocket Gateway state sync & reconnect', () => {
  const bus = new InMemoryEventBus();
  const app = buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: bus,
    loadInitialSession: async (sessionId) => ({
      sessionId,
      orgId: 'org-1',
      status: 'live',
    deliveryMode: 'online',
    auditPolicy: 'code_required',
      version: 1,
      activeBlockId: 'b1',
      blocks: [
        {
          id: 'b1',
          type: 'presentation',
          phase: 'in_class',
          order: 0,
          title: '第一幕',
          curriculumCodes: [],
          payload: { slides: [{ title: 'A', markdown: 'A' }] },
        },
        {
          id: 'b2',
          type: 'presentation',
          phase: 'in_class',
          order: 1,
          title: '第二幕',
          curriculumCodes: [],
          payload: { slides: [{ title: 'B', markdown: 'B' }] },
        },
      ],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlightSubmissionId: null,
      timer: null,
      pairingCode: '111222',
      joinCode: 'XYZ789',
      observerCount: 0,
      participants: {
        lead1: {
          participantId: 'lead1',
          userId: 'u1',
          displayName: '師',
          anonAlias: 'T-01',
          role: 'lead',
          inPhysicalRoom: true,
          connected: false,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          lastSeenAtMs: 0,
        },
        stu1: {
          participantId: 'stu1',
          userId: null,
          displayName: '生',
          anonAlias: 'S-01',
          role: 'student',
          inPhysicalRoom: true,
          connected: false,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          lastSeenAtMs: 0,
        },
      },
      submissionsByBlock: {},
      seenMutationIds: {},
      fieldTask: null,
      fieldAssets: [],
    }),
    persistEvent: async () => {},
    authorizeWhiteboardDocument: async () => null,
  });

  let address = '';
  beforeAll(async () => {
    address = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await app.close();
  });

  it('exposes whiteboard metrics for operational monitoring', async () => {
    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('comclass_whiteboard_store_failures_total 0');
    expect(response.body).toContain('comclass_whiteboard_connections 0');
  });

  it('accepts the session-scoped whiteboard websocket path used for sticky routing', async () => {
    const wsBase = address.replace('http://', 'ws://');
    const socket = new WebSocket(`${wsBase}/ws/whiteboard/s1`);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  it('broadcasts goto_block to student and resyncs latest state after reconnect', async () => {
    const wsBase = address.replace('http://', 'ws://');
    const leadToken = await signWsToken({
      sub: 'u1',
      orgId: 'org-1',
      sessionId: 's1',
      participantId: 'lead1',
      nodeRole: 'lead',
    });
    const stuToken = await signWsToken({
      sub: 'guest',
      orgId: 'org-1',
      sessionId: 's1',
      participantId: 'stu1',
      nodeRole: 'student',
    });

    const leadWs = new WebSocket(`${wsBase}/ws/sessions/s1?token=${leadToken}`);
    const stuWs = new WebSocket(`${wsBase}/ws/sessions/s1?token=${stuToken}`);

    await Promise.all([
      new Promise((resolve) => leadWs.once('open', resolve)),
      new Promise((resolve) => stuWs.once('open', resolve)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 100));

    const stuSnapshots: Array<{ state: { activeBlockId: string; version: number } }> = [];
    stuWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'state.snapshot') stuSnapshots.push(msg);
    });

    leadWs.send(
      JSON.stringify({
        type: 'control.goto_block',
        requestId: 'req-1',
        payload: { blockId: 'b2' },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(stuSnapshots.at(-1)?.state.activeBlockId).toBe('b2');

    stuWs.close();
    const stuWs2 = new WebSocket(`${wsBase}/ws/sessions/s1?token=${stuToken}`);
    const reconnectMsg = await new Promise<{ state: { activeBlockId: string } }>((resolve) => {
      stuWs2.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'state.snapshot') resolve(msg);
      });
    });
    expect(reconnectMsg.state.activeBlockId).toBe('b2');

    leadWs.close();
    stuWs2.close();
  });
});
