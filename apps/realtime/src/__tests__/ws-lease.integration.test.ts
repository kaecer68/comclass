import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { SignJWT } from 'jose';
import { InMemoryEventBus, buildRealtimeApp } from '../ws-gateway.js';
import { InMemoryRoomLease } from '../room-lease.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

const state = {
  sessionId: 'lease-room',
  orgId: 'org-1',
  status: 'live' as const,
  deliveryMode: 'online' as const,
  auditPolicy: 'code_required' as const,
  version: 1,
  activeBlockId: 'b1',
  blocks: [
    {
      id: 'b1',
      type: 'presentation' as const,
      phase: 'in_class' as const,
      order: 0,
      title: 'A',
      curriculumCodes: [],
      payload: { slides: [{ title: 'A', markdown: 'A' }] },
    },
  ],
  screenLocked: false,
  projectorAnonymous: true,
  projectorView: 'block' as const,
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
      role: 'lead' as const,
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
};

describe('Room lease ownership', () => {
  const lease = new InMemoryRoomLease();
  const appA = buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: new InMemoryEventBus(),
    roomLease: lease,
    loadInitialSession: async () => structuredClone(state),
    persistEvent: async () => {},
    authorizeWhiteboardDocument: async () => null,
  });
  const appB = buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: new InMemoryEventBus(),
    roomLease: lease,
    loadInitialSession: async () => structuredClone(state),
    persistEvent: async () => {},
    authorizeWhiteboardDocument: async () => null,
  });
  let addressA = '';
  let addressB = '';

  beforeAll(async () => {
    addressA = await appA.listen({ port: 0, host: '127.0.0.1' });
    addressB = await appB.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await appA.close();
    await appB.close();
  });

  it('rejects a second realtime node that does not own the room lease', async () => {
    const token = await new SignJWT({
      sub: 'u1',
      orgId: 'org-1',
      sessionId: 'lease-room',
      participantId: 'lead1',
      nodeRole: 'lead',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET));

    const url = (address: string) =>
      `${address.replace('http://', 'ws://')}/ws/sessions/lease-room?token=${token}`;

    const first = new WebSocket(url(addressA));
    await new Promise<void>((resolve, reject) => {
      first.once('open', () => resolve());
      first.once('error', reject);
    });

    const second = new WebSocket(url(addressB));
    const closeCode = await new Promise<number>((resolve, reject) => {
      second.once('close', (code) => resolve(code));
      second.once('error', reject);
    });
    expect(closeCode).toBe(4409);
    first.close();

    const third = new WebSocket(url(addressB));
    const opened = await new Promise<boolean>((resolve, reject) => {
      third.once('open', () => resolve(true));
      third.once('close', () => resolve(false));
      third.once('error', reject);
    });
    expect(opened).toBe(true);
    third.close();
  });
});
