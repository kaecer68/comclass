import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  HocuspocusProvider,
  type HocuspocusProviderConfiguration,
} from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { SignJWT } from 'jose';
import { buildWhiteboardDocumentName, type InternalRoomState } from '@comclass/contracts';
import { buildRealtimeApp, InMemoryEventBus } from '../ws-gateway.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const REDIS_URL = process.env.TEST_REDIS_URL;
const CLIENTS = 30;
const ROUNDS = 5;

async function signToken(sessionId: string) {
  return new SignJWT({
    sub: randomUUID(),
    orgId: randomUUID(),
    sessionId,
    participantId: randomUUID(),
    nodeRole: 'lead',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(SECRET));
}

function makeApp() {
  return buildRealtimeApp({
    jwtSecret: SECRET,
    eventBus: new InMemoryEventBus(),
    loadInitialSession: async (sessionId, orgId) => ({
      sessionId,
      orgId,
      status: 'live',
    deliveryMode: 'online',
    auditPolicy: 'code_required',
      version: 1,
      activeBlockId: '',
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
    }) as InternalRoomState,
    persistEvent: async () => {},
    whiteboardRedisUrl: REDIS_URL,
    authorizeWhiteboardDocument: async (_claims, _documentName) => ({
      allowed: true,
      readOnly: false,
      blockId: 'block',
      scope: 'class',
      scopeId: '',
    }),
  });
}

function waitForSync(provider: HocuspocusProvider, timeoutMs = 15_000) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('provider sync timeout')), timeoutMs);
    provider.on('synced', () => {
      clearTimeout(timer);
      resolve();
    });
    provider.on('authenticationFailed', (payload: { reason?: string }) => {
      clearTimeout(timer);
      reject(new Error(`authentication failed: ${payload.reason ?? 'unknown'}`));
    });
  });
}

async function waitFor(check: () => boolean, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('timed out waiting for 2-replica whiteboard sync');
}

async function connect(address: string, documentName: string, token: string) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({
    url: `${address.replace('http://', 'ws://')}/ws/whiteboard/${documentName.split(':')[1]}`,
    WebSocketPolyfill: WebSocket,
    name: documentName,
    token,
    document,
    flushDelay: 50,
  } as HocuspocusProviderConfiguration);
  await waitForSync(provider);
  return { document, provider };
}

describe.skipIf(!REDIS_URL)('2-replica whiteboard load and failover', () => {
  it(
    'syncs 30 clients across two replicas and recovers after one replica closes',
    { timeout: 45_000 },
    async () => {
      const sessionId = randomUUID();
      const blockId = randomUUID();
      const documentName = buildWhiteboardDocumentName({
        sessionId,
        blockId,
        scope: 'class',
        scopeId: '',
      });
      const token = await signToken(sessionId);
      const firstApp = makeApp();
      const secondApp = makeApp();
      const firstAddress = await firstApp.listen({ port: 0, host: '127.0.0.1' });
      const secondAddress = await secondApp.listen({ port: 0, host: '127.0.0.1' });

      const clients: Array<{
        address: string;
        document: Y.Doc;
        provider: HocuspocusProvider;
      }> = [];
      for (let index = 0; index < CLIENTS; index += 1) {
        const address = index % 2 === 0 ? firstAddress : secondAddress;
        const client = await connect(address, documentName, token);
        clients.push({ address, ...client });
      }

      for (let round = 0; round < ROUNDS; round += 1) {
        for (const [index, client] of clients.entries()) {
          client.document.transact(() => {
            client.document.getMap('elements').set(`load-${index}`, {
              id: `load-${index}`,
              type: 'freedraw',
              x: index + round,
              y: index - round,
              width: 20,
              height: 10,
              angle: 0,
              isDeleted: false,
              updated: Date.now(),
              version: round + 1,
            });
          });
        }
        await waitFor(() =>
          clients.every((client) => {
            const elements = [...client.document.getMap<{ version: number }>('elements').values()];
            return (
              elements.length === CLIENTS &&
              elements.every((element) => element.version >= round + 1)
            );
          }),
        );
      }

      const lostReplicaClients = clients.filter(
        (client) => client.address === firstAddress,
      );
      await firstApp.close();
      for (const client of lostReplicaClients) {
        client.provider.destroy();
        client.document.destroy();
      }

      const recovered: Array<Awaited<ReturnType<typeof connect>>> = [];
      for (let index = 0; index < lostReplicaClients.length; index += 1) {
        recovered.push(await connect(secondAddress, documentName, token));
      }
      await waitFor(() =>
        recovered.every((client) => client.document.getMap('elements').size === CLIENTS),
      );

      expect(recovered).toHaveLength(lostReplicaClients.length);
      expect(recovered.every((client) => client.document.getMap('elements').size === CLIENTS)).toBe(
        true,
      );

      for (const client of [...clients.filter((client) => client.address === secondAddress), ...recovered]) {
        client.provider.destroy();
        client.document.destroy();
      }
      await secondApp.close();
    },
  );
});
