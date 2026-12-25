import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import WebSocket from 'ws';
import { buildRealtimeApp, InMemoryEventBus } from '../ws-gateway.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

async function signToken(payload: Record<string, unknown>): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
}

type WsMessage = Record<string, unknown>;
type WsPredicate = (message: WsMessage) => boolean;

function createMessageCollector(socket: WebSocket) {
  const messages: WsMessage[] = [];
  const waiters: Array<{
    predicate: WsPredicate;
    resolve: (message: WsMessage) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  socket.on('message', (raw) => {
    const message = JSON.parse(raw.toString()) as WsMessage;
    const waiterIndex = waiters.findIndex((waiter) => waiter.predicate(message));
    if (waiterIndex < 0) {
      messages.push(message);
      return;
    }
    const waiter = waiters.splice(waiterIndex, 1)[0];
    if (!waiter) return;
    clearTimeout(waiter.timer);
    waiter.resolve(message);
  });

  return function waitForMessage(
    predicate: WsPredicate,
    timeoutMs = 5000,
  ): Promise<WsMessage> {
    const queuedIndex = messages.findIndex(predicate);
    if (queuedIndex >= 0) {
      const message = messages.splice(queuedIndex, 1)[0];
      if (message) return Promise.resolve(message);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.findIndex((waiter) => waiter.timer === timer);
        if (index >= 0) waiters.splice(index, 1);
        reject(new Error('timeout waiting for websocket message'));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };
}

describe('WebSocket persistence failure and idempotent retry', () => {
  let failNextPersist = false;
  let persistCalls = 0;
  let submissionCalls = 0;
  const persistedEvents: unknown[] = [];
  const bus = new InMemoryEventBus();

  const app = buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: bus,
    loadInitialSession: async (sessionId) => ({
      sessionId,
      orgId: 'org-persist',
      status: 'live',
    deliveryMode: 'online',
    auditPolicy: 'code_required',
      version: 1,
      activeBlockId: 'quiz-1',
      blocks: [
        {
          id: 'quiz-1',
          type: 'quiz',
          phase: 'in_class',
          order: 0,
          title: '測驗',
          curriculumCodes: [],
          payload: {
            showResultAfterSubmit: true,
            questions: [
              {
                id: 'q1',
                kind: 'single_choice',
                prompt: '1+1',
                options: ['1', '2'],
                correctIndex: 1,
              },
            ],
          },
        },
      ],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlightSubmissionId: null,
      timer: null,
      pairingCode: '111222',
      joinCode: 'ABC234',
      observerCount: 0,
      participants: {
        stu1: {
          participantId: 'stu1',
          userId: null,
          displayName: '學生',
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
    persistEvent: async (input) => {
      persistCalls += 1;
      if (failNextPersist) {
        failNextPersist = false;
        throw new Error('simulated persistence failure');
      }
      persistedEvents.push(input.event);
    },
    persistSubmission: async () => {
      submissionCalls += 1;
    },
    authorizeWhiteboardDocument: async () => null,
  });

  let address = '';
  beforeAll(async () => {
    address = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await app.close();
  });

  it('does not mark a submission as deduplicated until persistence succeeds', async () => {
    const token = await signToken({
      sub: 'guest',
      orgId: 'org-persist',
      sessionId: 'session-persist',
      participantId: 'stu1',
      nodeRole: 'student',
    });
    const wsBase = address.replace('http://', 'ws://');
    const socket = new WebSocket(`${wsBase}/ws/sessions/session-persist?token=${token}`);
    const waitForMessage = createMessageCollector(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    await waitForMessage((message) => message.type === 'state.snapshot');

    const command = {
      type: 'student.submit_quiz',
      requestId: 'submit-1',
      clientMutationId: 'mutation-1',
      payload: { blockId: 'quiz-1', answers: { q1: 1 } },
    };

    failNextPersist = true;
    socket.send(JSON.stringify(command));
    const failed = await waitForMessage(
      (message) => message.type === 'ack' && message.requestId === 'submit-1',
    );
    expect(failed.ok).toBe(false);
    expect(persistCalls).toBe(1);
    expect(submissionCalls).toBe(1);

    socket.send(
      JSON.stringify({
        type: 'session.heartbeat',
        requestId: 'heartbeat-after-failure',
      }),
    );
    const heartbeat = await waitForMessage(
      (message) => message.type === 'ack' && message.requestId === 'heartbeat-after-failure',
    );
    expect(heartbeat.version).toBe(1);

    socket.send(JSON.stringify({ ...command, requestId: 'submit-2' }));
    const retried = await waitForMessage(
      (message) => message.type === 'ack' && message.requestId === 'submit-2',
    );
    expect(retried.ok).toBe(true);
    expect(retried.deduplicated).toBeUndefined();
    expect(persistCalls).toBe(2);
    expect(submissionCalls).toBe(2);
    expect(persistedEvents).toHaveLength(1);

    const snapshot = await waitForMessage(
      (message) => message.type === 'state.snapshot' && 'mySubmission' in (message.state as object),
    );
    expect((snapshot.state as { mySubmission: { answers: { q1: number } } }).mySubmission.answers.q1).toBe(1);

    socket.close();
  });
});
