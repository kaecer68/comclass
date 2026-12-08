import { Hocuspocus, type WebSocketLike } from '@hocuspocus/server';
import type { FastifyRequest } from 'fastify';
import { jwtVerify } from 'jose';
import type { RawData, WebSocket } from 'ws';
import * as Y from 'yjs';
import { z } from 'zod';
import { getWhiteboardAccess } from './whiteboard-auth.js';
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
});

export interface WhiteboardContext {
  orgId: string;
  sessionId: string;
  participantId: string;
  nodeRole: z.infer<typeof WhiteboardClaimsSchema>['nodeRole'];
}

export function createWhiteboardHocuspocus(deps: {
  jwtSecret: string;
  store?: WhiteboardStateStore;
}): Hocuspocus<WhiteboardContext> {
  const store = deps.store ?? createMemoryWhiteboardStore();

  return new Hocuspocus<WhiteboardContext>({
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const verified = await jwtVerify(token, new TextEncoder().encode(deps.jwtSecret));
      const claims = WhiteboardClaimsSchema.parse(verified.payload);
      const access = getWhiteboardAccess({
        sessionId: claims.sessionId,
        nodeRole: claims.nodeRole,
        documentName,
      });

      if (!access.allowed) {
        throw new Error('Not authorized');
      }

      connectionConfig.readOnly = access.readOnly;
      return {
        orgId: claims.orgId,
        sessionId: claims.sessionId,
        participantId: claims.participantId,
        nodeRole: claims.nodeRole,
      };
    },
    async onLoadDocument({ documentName, document, context }) {
      const state = await store.load({ orgId: context.orgId, sessionId: documentName });
      if (state) {
        Y.applyUpdate(document, state);
      }
    },
    async onStoreDocument({ documentName, document, lastContext }) {
      await store.store({
        orgId: lastContext.orgId,
        sessionId: documentName,
        state: Y.encodeStateAsUpdate(document),
      });
    },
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
