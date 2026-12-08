import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import { jwtVerify } from 'jose';
import { z } from 'zod';
import {
  ProjectedRoomStateSchema,
  WsClientCommandSchema,
  createApiError,
} from '@comclass/contracts';
import type { ApiErrorCode, InternalParticipant, InternalRoomState } from '@comclass/contracts';
import type { WebSocket } from 'ws';
import { projectStateForRole } from './projection.js';
import { RoomActor } from './room-actor.js';
import type { RoomEvent } from './room-actor.js';
import type { EventBus } from './pubsub.js';

export { InMemoryEventBus, RedisEventBus } from './pubsub.js';
export type { EventBus, RoomStateBroadcast } from './pubsub.js';

const WsClaimsSchema = z.object({
  sub: z.string().min(1),
  orgId: z.string().min(1),
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: z.enum(['lead', 'co_teacher', 'projector', 'student', 'field', 'observer']),
  displayName: z.string().min(1).optional(),
  anonAlias: z.string().min(1).optional(),
  inPhysicalRoom: z.boolean().optional(),
});

export interface RealtimeDeps {
  jwtSecret: string;
  eventBus: EventBus;
  loadInitialSession: (sessionId: string, orgId: string) => Promise<InternalRoomState>;
  persistEvent: (input: {
    sessionId: string;
    orgId: string;
    event: RoomEvent;
    version: number;
    actorParticipantId: string;
  }) => Promise<void>;
  readyCheck?: () => Promise<void>;
  logger?: boolean;
}

interface Connection {
  socket: WebSocket;
  viewer: InternalParticipant;
}

export function buildRealtimeApp(deps: RealtimeDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });
  const nodeId = randomUUID();
  const actors = new Map<string, RoomActor>();
  const connections = new Map<string, Set<Connection>>();
  const unsubscribers = new Map<string, () => Promise<void>>();

  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async () => {
    await deps.readyCheck?.();
    return { status: 'ready' };
  });

  async function ensureActor(sessionId: string, orgId: string): Promise<RoomActor> {
    const existing = actors.get(sessionId);
    if (existing) return existing;
    const state = await deps.loadInitialSession(sessionId, orgId);
    const actor = new RoomActor(state);
    actors.set(sessionId, actor);
    const unsubscribe = await deps.eventBus.subscribe(sessionId, (message) => {
      if (message.originNodeId === nodeId) return;
      actor.replaceState(message.state);
      broadcast(sessionId);
    });
    unsubscribers.set(sessionId, unsubscribe);
    return actor;
  }

  function broadcast(sessionId: string): void {
    const actor = actors.get(sessionId);
    if (!actor) return;
    const state = actor.getState();
    for (const connection of connections.get(sessionId) ?? []) {
      const projection = projectStateForRole(state, connection.viewer);
      send(connection.socket, {
        type: 'state.snapshot',
        state: ProjectedRoomStateSchema.parse(projection),
      });
    }
  }

  app.register(async (scope) => {
    await scope.register(websocket);
    scope.get(
      '/ws/sessions/:sessionId',
      { websocket: true },
      async (socket, request) => {
      const sessionId = (request.params as { sessionId: string }).sessionId;
      const token = (request.query as { token?: string }).token;
      if (!token) {
        socket.close(4401, 'Missing token');
        return;
      }

      let claims: z.infer<typeof WsClaimsSchema>;
      try {
        const verified = await jwtVerify(token, new TextEncoder().encode(deps.jwtSecret));
        claims = WsClaimsSchema.parse(verified.payload);
      } catch {
        socket.close(4401, 'Invalid token');
        return;
      }
      if (claims.sessionId !== sessionId) {
        socket.close(4401, 'Session mismatch');
        return;
      }

      let actor: RoomActor;
      try {
        actor = await ensureActor(sessionId, claims.orgId);
      } catch {
        socket.close(1011, 'Room load failed');
        return;
      }

      const state = actor.getState();
      const existingViewer = state.participants[claims.participantId];
      let resolvedViewer = existingViewer;
      if (!resolvedViewer && claims.displayName && claims.anonAlias) {
        resolvedViewer = {
          participantId: claims.participantId,
          userId: null,
          displayName: claims.displayName,
          anonAlias: claims.anonAlias,
          role: claims.nodeRole,
          inPhysicalRoom: claims.inPhysicalRoom ?? true,
          connected: true,
          handRaised: false,
          lastSeenAtMs: Date.now(),
        };
        state.participants[claims.participantId] = resolvedViewer;
      }
      if (!resolvedViewer) {
        socket.close(4403, 'Participant not found');
        return;
      }
      const viewer: InternalParticipant = resolvedViewer;
      viewer.connected = true;

      const connection: Connection = { socket, viewer };
      const sessionConnections = connections.get(sessionId) ?? new Set();
      sessionConnections.add(connection);
      connections.set(sessionId, sessionConnections);

      broadcast(sessionId);

      socket.on('message', (raw) => {
        void handleMessage(raw.toString());
      });
      socket.on('close', () => {
        sessionConnections.delete(connection);
        viewer.connected = false;
      });

      async function handleMessage(raw: string): Promise<void> {
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(raw);
        } catch {
          sendError(socket, 'unknown', 'VALIDATION_ERROR', '訊息必須是合法 JSON');
          return;
        }
        const parsed = WsClientCommandSchema.safeParse(parsedJson);
        if (!parsed.success) {
          const requestId =
            typeof parsedJson === 'object' &&
            parsedJson !== null &&
            'requestId' in parsedJson &&
            typeof parsedJson.requestId === 'string'
              ? parsedJson.requestId
              : 'unknown';
          sendError(socket, requestId, 'VALIDATION_ERROR', 'WebSocket 指令格式錯誤', parsed.error.issues);
          return;
        }

        const command = parsed.data;
        const result = actor.applyCommand(viewer, command);
        if (!result.ok) {
          sendError(socket, command.requestId, result.errorCode, result.message);
          return;
        }

        send(socket, {
          type: 'ack',
          requestId: command.requestId,
          ok: true,
          version: result.version,
          ...(result.deduplicated ? { deduplicated: true } : {}),
        });

        if (!result.event) return;
        await deps.persistEvent({
          sessionId,
          orgId: claims.orgId,
          event: result.event,
          version: result.version,
          actorParticipantId: viewer.participantId,
        });
        broadcast(sessionId);
        await deps.eventBus.publish({
          sessionId,
          originNodeId: nodeId,
          state: actor.getState(),
        });
      }
    },
    );
  });

  app.addHook('onClose', async () => {
    for (const unsubscribe of unsubscribers.values()) {
      await unsubscribe();
    }
    await deps.eventBus.close();
  });

  return app;
}

function send(socket: WebSocket, payload: unknown): void {
  if (socket.readyState === 1) socket.send(JSON.stringify(payload));
}

function sendError(
  socket: WebSocket,
  requestId: string,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
): void {
  send(socket, {
    type: 'ack',
    requestId,
    ok: false,
    error: createApiError(code, message, requestId, details).error,
  });
}
