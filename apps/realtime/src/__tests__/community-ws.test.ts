import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { SignJWT } from 'jose';
import type { CommunityMessage } from '@comclass/contracts';
import { buildRealtimeApp, InMemoryEventBus } from '../ws-gateway.js';
import { InMemoryCommunityEventBus } from '../community-pubsub.js';
import type { CommunityAuthorizeResult } from '../community-store.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const GROUP_ID = '0193f000-0000-7000-8000-000000008201';
const ORG_ID = '0193f000-0000-7000-8000-000000008202';
const TEACHER_ID = '0193f000-0000-7000-8000-000000008203';
const STUDENT_ID = '0193f000-0000-7000-8000-000000008204';

async function signToken(payload: Record<string, unknown>, expires = '10m') {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expires)
    .sign(new TextEncoder().encode(SECRET));
}

describe('M8.2 社群 WebSocket：短效 token、即時訊息與冪等', () => {
  const communityBus = new InMemoryCommunityEventBus();
  let mode: 'discussion' | 'announcement' = 'discussion';
  let isClosed = false;
  const stored = new Map<string, CommunityMessage>();

  const app = buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: new InMemoryEventBus(),
    loadInitialSession: async (sessionId) => ({
      sessionId,
      orgId: ORG_ID,
      status: 'live',
      deliveryMode: 'online',
      auditPolicy: 'enrolled_only',
      version: 1,
      activeBlockId: 'b1',
      blocks: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlightSubmissionId: null,
      timer: null,
      pairingCode: '111222',
      joinCode: 'XYZ789',
      observerCount: 0,
      participants: {},
      submissionsByBlock: {},
      seenMutationIds: {},
      fieldTask: null,
      fieldAssets: [],
    }),
    persistEvent: async () => {},
    authorizeWhiteboardDocument: async () => null,
    community: {
      jwtSecret: SECRET,
      eventBus: communityBus,
      async authorize(input): Promise<CommunityAuthorizeResult> {
        if (input.orgId !== ORG_ID || input.groupId !== GROUP_ID) {
          return { allowed: false, reason: 'NOT_FOUND' };
        }
        if (input.sub !== TEACHER_ID && input.sub !== STUDENT_ID) {
          return { allowed: false, reason: 'FORBIDDEN' };
        }
        return {
          allowed: true,
          orgId: ORG_ID,
          groupId: GROUP_ID,
          userId: input.sub,
          memberRole: input.sub === TEACHER_ID ? 'teacher' : 'student',
          displayName: input.sub === TEACHER_ID ? '林老師' : '王同學',
          mode,
          isClosed,
        };
      },
      async persistMessage(input) {
        const key = `${input.senderUserId}:${input.clientMutationId}`;
        const existing = stored.get(key);
        if (existing) return { ok: true, message: existing, created: false };
        const message: CommunityMessage = {
          id: crypto.randomUUID(),
          groupId: input.groupId,
          senderUserId: input.senderUserId,
          senderDisplayName: input.senderDisplayName,
          senderRole: input.senderRole,
          kind: 'message',
          content: input.content?.trim() ?? '',
          attachments: [],
          editedAt: null,
          deletedAt: null,
          createdAt: new Date().toISOString(),
          pinId: null,
        };
        stored.set(key, message);
        return { ok: true, message, created: true };
      },
    },
  });

  let address = '';
  beforeAll(async () => {
    address = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await app.close();
  });

  function openSocket(token: string, groupId = GROUP_ID) {
    const wsBase = address.replace('http://', 'ws://');
    return new WebSocket(`${wsBase}/ws/community/${groupId}?token=${encodeURIComponent(token)}`);
  }

  type WsMessage = {
    type?: string;
    groupId?: string;
    deduplicated?: boolean;
    code?: string;
    message?: { id?: string; content?: string; senderDisplayName?: string };
  };

  function waitForMessage(socket: WebSocket, predicate: (msg: WsMessage) => boolean) {
    return new Promise<WsMessage>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('timeout waiting for ws message')), 2000);
      const handler = (raw: WebSocket.RawData) => {
        const msg = JSON.parse(raw.toString()) as WsMessage;
        if (predicate(msg)) {
          clearTimeout(timeout);
          socket.off('message', handler);
          resolve(msg);
        }
      };
      socket.on('message', handler);
    });
  }

  it('拒絕長效登入 JWT 與錯誤群組 token', async () => {
    const longLived = await signToken(
      { sub: STUDENT_ID, orgId: ORG_ID, role: 'student' },
      '12h',
    );
    const socket = openSocket(longLived);
    const closeCode = await new Promise<number>((resolve) => {
      socket.once('close', (code) => resolve(code));
    });
    expect(closeCode).toBe(4401);

    const wrongGroupToken = await signToken({
      sub: STUDENT_ID,
      orgId: ORG_ID,
      role: 'student',
      scope: 'community',
      groupId: GROUP_ID,
    });
    const wrongGroup = openSocket(wrongGroupToken, '0193f000-0000-7000-8000-000000008299');
    const wrongCode = await new Promise<number>((resolve) => {
      wrongGroup.once('close', (code) => resolve(code));
    });
    expect(wrongCode).toBe(4401);
  });

  it('兩成員即時收訊、重送不重複廣播、公告模式學生被拒', async () => {
    const teacherToken = await signToken({
      sub: TEACHER_ID,
      orgId: ORG_ID,
      role: 'teacher',
      scope: 'community',
      groupId: GROUP_ID,
    });
    const studentToken = await signToken({
      sub: STUDENT_ID,
      orgId: ORG_ID,
      role: 'student',
      scope: 'community',
      groupId: GROUP_ID,
    });
    const teacherWs = openSocket(teacherToken);
    const studentWs = openSocket(studentToken);
    const [teacherReady, studentReady] = await Promise.all([
      waitForMessage(teacherWs, (msg) => msg.type === 'community.ready'),
      waitForMessage(studentWs, (msg) => msg.type === 'community.ready'),
    ]);
    expect(teacherReady.groupId).toBe(GROUP_ID);
    expect(studentReady.groupId).toBe(GROUP_ID);

    const studentReceived = waitForMessage(
      studentWs,
      (msg) => msg.type === 'community.message.created' && !msg.deduplicated,
    );
    const teacherReceived = waitForMessage(
      teacherWs,
      (msg) => msg.type === 'community.message.created' && !msg.deduplicated,
    );
    studentWs.send(
      JSON.stringify({
        type: 'community.message.send',
        clientMutationId: 'mut-1',
        content: '即時訊息測試',
      }),
    );
    const [studentEvent, teacherEvent] = await Promise.all([studentReceived, teacherReceived]);
    expect(studentEvent.message?.content).toBe('即時訊息測試');
    expect(teacherEvent.message?.senderDisplayName).toBe('王同學');

    // 重送相同 clientMutationId：只回給寄件者 deduplicated，不再廣播
    let teacherExtra = false;
    teacherWs.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'community.message.created' && !msg.deduplicated) teacherExtra = true;
    });
    const dupEvent = waitForMessage(
      studentWs,
      (msg) => msg.type === 'community.message.created' && msg.deduplicated === true,
    );
    studentWs.send(
      JSON.stringify({
        type: 'community.message.send',
        clientMutationId: 'mut-1',
        content: '重送',
      }),
    );
    const dedup = await dupEvent;
    expect(dedup.message?.id).toBe(studentEvent.message?.id);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(teacherExtra).toBe(false);

    // 公告模式：學生送訊 → community.error
    mode = 'announcement';
    const errorEvent = waitForMessage(studentWs, (msg) => msg.type === 'community.error');
    studentWs.send(
      JSON.stringify({
        type: 'community.message.send',
        clientMutationId: 'mut-2',
        content: '公告模式學生不可發',
      }),
    );
    const error = await errorEvent;
    expect(error.code).toBe('FORBIDDEN');
    mode = 'discussion';

    // 到期唯讀：學生送訊 → CONFLICT
    isClosed = true;
    const closedError = waitForMessage(studentWs, (msg) => msg.type === 'community.error');
    studentWs.send(
      JSON.stringify({
        type: 'community.message.send',
        clientMutationId: 'mut-3',
        content: '關閉後不可發',
      }),
    );
    const closed = await closedError;
    expect(closed.code).toBe('CONFLICT');
    isClosed = false;

    teacherWs.close();
    studentWs.close();
  });
});
