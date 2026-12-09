import { randomUUID } from 'node:crypto';
import { Hocuspocus, type WebSocketLike } from '@hocuspocus/server';
import { Redis } from '@hocuspocus/extension-redis';
import type { FastifyRequest } from 'fastify';
import { jwtVerify } from 'jose';
import type { RawData, WebSocket } from 'ws';
import * as Y from 'yjs';
import { z } from 'zod';
import {
  createMemoryWhiteboardStore,
  type WhiteboardStateStore,
} from './whiteboard-store.js';

const WhiteboardClaimsSchema = z.object({
  sub: z.string().min(1),
  orgId: z.string().min(1),
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: z.enum(['lead', 'co_teacher', 'projector', 'student', 'field', 'observer']),
  anonAlias: z.string().min(1).optional(),
});

export interface WhiteboardContext {
  orgId: string;
  sessionId: string;
  participantId: string;
  nodeRole: z.infer<typeof WhiteboardClaimsSchema>['nodeRole'];
  anonAlias: string;
  documentName: string;
  blockId: string;
  scope: 'class' | 'group' | 'individual';
  scopeId: string;
}

export interface AuthorizedWhiteboardDocument {
  allowed: boolean;
  readOnly: boolean;
  blockId: string;
  scope: 'class' | 'group' | 'individual';
  scopeId: string;
}

export type WhiteboardAuthorizer = (
  claims: z.infer<typeof WhiteboardClaimsSchema>,
  documentName: string,
) => Promise<AuthorizedWhiteboardDocument | null>;

export interface WhiteboardMetrics {
  loads: number;
  loadFailures: number;
  stores: number;
  storeFailures: number;
  lastStoreError: string | null;
}

export function createWhiteboardMetrics(): WhiteboardMetrics {
  return {
    loads: 0,
    loadFailures: 0,
    stores: 0,
    storeFailures: 0,
    lastStoreError: null,
  };
}

export function createWhiteboardHocuspocus(deps: {
  jwtSecret: string;
  store?: WhiteboardStateStore;
  authorizeDocument: WhiteboardAuthorizer;
  metrics?: WhiteboardMetrics;
  redisUrl?: string;
}): Hocuspocus<WhiteboardContext> {
  const store = deps.store ?? createMemoryWhiteboardStore();
  const metrics = deps.metrics ?? createWhiteboardMetrics();
  const extensions = deps.redisUrl
    ? [createWhiteboardRedisExtension(deps.redisUrl)]
    : [];

  return new Hocuspocus<WhiteboardContext>({
    extensions,
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const verified = await jwtVerify(token, new TextEncoder().encode(deps.jwtSecret), { algorithms: ['HS256'] });
      const claims = WhiteboardClaimsSchema.parse(verified.payload);
      const access = await deps.authorizeDocument(claims, documentName);

      if (!access?.allowed) {
        throw new Error('Not authorized');
      }

      connectionConfig.readOnly = access.readOnly;
      return {
        orgId: claims.orgId,
        sessionId: claims.sessionId,
        participantId: claims.participantId,
        nodeRole: claims.nodeRole,
        anonAlias: claims.anonAlias ?? claims.participantId,
        documentName,
        blockId: access.blockId,
        scope: access.scope,
        scopeId: access.scopeId,
      };
    },
    async onLoadDocument({ document, context }) {
      metrics.loads += 1;
      try {
        const state = await store.load({
          orgId: context.orgId,
          sessionId: context.sessionId,
          blockId: context.blockId,
          scope: context.scope,
          scopeId: context.scopeId,
        });
        if (state) {
          Y.applyUpdate(document, state);
        }
      } catch (error) {
        metrics.loadFailures += 1;
        throw error;
      }
    },
    async onStoreDocument({ document, lastContext }) {
      metrics.stores += 1;
      try {
        await store.store({
          orgId: lastContext.orgId,
          sessionId: lastContext.sessionId,
          blockId: lastContext.blockId,
          scope: lastContext.scope,
          scopeId: lastContext.scopeId,
          state: Y.encodeStateAsUpdate(document),
        });
      } catch (error) {
        metrics.storeFailures += 1;
        metrics.lastStoreError = error instanceof Error ? error.message : 'unknown';
        throw error;
      }
    },
    async beforeHandleAwareness({ context, states }) {
      if (!context?.anonAlias) return;
      sanitizeAwarenessStates(states, context.anonAlias);
    },
  });
}

function createWhiteboardRedisExtension(redisUrl: string): Redis {
  const parsed = new URL(redisUrl);
  const options: { username?: string; password?: string; tls?: object } = {};
  if (parsed.username) options.username = decodeURIComponent(parsed.username);
  if (parsed.password) options.password = decodeURIComponent(parsed.password);
  if (parsed.protocol === 'rediss:') options.tls = {};

  return new Redis({
    host: parsed.hostname || '127.0.0.1',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(Object.keys(options).length > 0 ? { options } : {}),
    identifier: `comclass-whiteboard-${randomUUID()}`,
    prefix: 'comclass:whiteboard',
    lockTimeout: 1_000,
    awaitInitialSyncTimeout: 1_000,
  });
}

export function attachWhiteboardSocket(
  hocuspocus: Hocuspocus<WhiteboardContext>,
  socket: WebSocket,
  request: FastifyRequest,
): void {
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  const webRequest = new Request(`http://localhost${request.url}`, { headers });
  const webSocketLike: WebSocketLike = {
    get readyState() {
      return socket.readyState;
    },
    send(data) {
      socket.send(data);
    },
    close(code, reason) {
      socket.close(code, reason);
    },
  };

  const clientConnection = hocuspocus.handleConnection(webSocketLike, webRequest);

  socket.on('message', (data: RawData) => {
    clientConnection.handleMessage(toUint8Array(data));
  });
  socket.on('close', (code, reason) => {
    clientConnection.handleClose({ code, reason: reason.toString() });
  });
  socket.on('pong', () => {
    clientConnection.touch();
  });
}

export function sanitizeAwarenessStates(
  states: Map<number, Record<string, unknown>>,
  anonAlias: string,
): void {
  for (const [clientId, state] of states) {
    const cursor = state.cursor;
    const user = state.user as { color?: unknown } | undefined;
    states.set(clientId, {
      user: {
        name: anonAlias,
        ...(typeof user?.color === 'string' ? { color: user.color } : {}),
      },
      ...(cursor && typeof cursor === 'object' ? { cursor } : {}),
    });
  }
}

function toUint8Array(data: RawData): Uint8Array {
  if (Buffer.isBuffer(data)) {
    return new Uint8Array(data);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(Buffer.concat(data));
}
