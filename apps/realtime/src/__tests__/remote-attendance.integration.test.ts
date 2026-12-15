import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('遠距出席 WS 區間', () => {
  const opened: Array<{ sessionId: string; userId: string }> = [];
  const closed: Array<{ sessionId: string; userId: string }> = [];
  const app = buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: new InMemoryEventBus(),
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
          title: '開場',
          curriculumCodes: [],
          payload: { slides: [{ title: 'A', markdown: 'A' }] },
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
        stu1: {
          participantId: 'stu1',
          userId: 'u1',
          displayName: '遠距生',
          anonAlias: 'S-01',
          role: 'student',
          inPhysicalRoom: false,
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
    openRemoteAttendance: async ({ sessionId, userId }) => {
      opened.push({ sessionId, userId });
      return true;
    },
    closeRemoteAttendance: async ({ sessionId, userId }) => {
      closed.push({ sessionId, userId });
    },
  });

  let address = '';
  beforeAll(async () => {
    address = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await app.close();
  });

  it('遠距學生 WS 開啟時補開、最後一條斷線時關閉', async () => {
    const token = await signWsToken({
      sub: 'u1',
      orgId: 'org-1',
      sessionId: 's1',
      participantId: 'stu1',
      nodeRole: 'student',
      inPhysicalRoom: false,
    });
    const wsBase = address.replace('http://', 'ws://');
    const socket = new WebSocket(
      `${wsBase}/ws/sessions/s1?session=s1&token=${encodeURIComponent(token)}`,
    );
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(opened).toEqual([{ sessionId: 's1', userId: 'u1' }]);
    socket.close();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(closed).toEqual([{ sessionId: 's1', userId: 'u1' }]);
  });
});
