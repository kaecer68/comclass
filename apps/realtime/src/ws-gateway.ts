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
import {
  InMemoryRoomLease,
  RoomLeaseUnavailableError,
  type RoomLease,
} from './room-lease.js';
import { subscribeExternalSignals } from './external-signal.js';
import {
  attachWhiteboardSocket,
  createWhiteboardHocuspocus,
} from './whiteboard-server.js';
import type { WhiteboardStateStore } from './whiteboard-store.js';
import type { WhiteboardAuthorizer } from './whiteboard-server.js';
import { createWhiteboardMetrics } from './whiteboard-server.js';
import { attachCommunitySocket, type CommunityRealtimeDeps } from './community-ws.js';

export { InMemoryEventBus, RedisEventBus } from './pubsub.js';
export type { EventBus, RoomStateBroadcast } from './pubsub.js';

const LEASE_TTL_MS = 15_000;
const LEASE_RENEW_MS = 5_000;

const WsClaimsSchema = z.object({
  sub: z.string().min(1),
  orgId: z.string().min(1),
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: z.enum(['lead', 'co_teacher', 'projector', 'student', 'field', 'observer']),
  displayName: z.string().min(1).optional(),
  anonAlias: z.string().min(1).optional(),
  inPhysicalRoom: z.boolean().optional(),
  classGroupId: z.string().min(1).optional(),
  memberOrgId: z.string().min(1).optional(),
});

export interface RealtimeDeps {
  jwtSecret: string;
  eventBus: EventBus;
  /** 訂閱 REST 狀態切換外部訊號的 Redis URL；未設定時停用（測試用記憶體模式） */
  externalSignalUrl?: string;
  loadInitialSession: (sessionId: string, orgId: string) => Promise<InternalRoomState>;
  persistEvent: (input: {
    sessionId: string;
    orgId: string;
    event: RoomEvent;
    version: number;
    actorParticipantId: string | null;
  }) => Promise<number | void>;
  persistSubmission?: (input: {
    sessionId: string;
    orgId: string;
    blockId: string;
    participantId: string;
    answers: Record<string, unknown>;
    clientMutationId: string;
  }) => Promise<void>;
  /** 遠距學生 WS 連線時補開出席區間；非遠距或無紀錄時回 false。 */
  openRemoteAttendance?: (input: {
    sessionId: string;
    orgId: string;
    userId: string;
    at: Date;
  }) => Promise<boolean | void>;
  /** 遠距學生最後一條 WS 斷線時關閉出席區間。 */
  closeRemoteAttendance?: (input: {
    sessionId: string;
    orgId: string;
    userId: string;
    at: Date;
  }) => Promise<void>;
  readyCheck?: () => Promise<void>;
  logger?: boolean;
  roomLease?: RoomLease;
  whiteboardStore?: WhiteboardStateStore;
  whiteboardRedisUrl?: string;
  authorizeWhiteboardDocument: WhiteboardAuthorizer;
  community?: CommunityRealtimeDeps;
}

interface Connection {
  socket: WebSocket;
  viewer: InternalParticipant;
}

export function buildRealtimeApp(deps: RealtimeDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });
  const nodeId = randomUUID();
  const roomLease = deps.roomLease ?? new InMemoryRoomLease();
  const whiteboardMetrics = createWhiteboardMetrics();
  const whiteboardHocuspocus = createWhiteboardHocuspocus({
    jwtSecret: deps.jwtSecret,
    store: deps.whiteboardStore,
    redisUrl: deps.whiteboardRedisUrl,
    authorizeDocument: deps.authorizeWhiteboardDocument,
    metrics: whiteboardMetrics,
  });
  app.addHook('onClose', async () => {
    whiteboardHocuspocus.flushPendingStores();
    for (const extension of whiteboardHocuspocus.configuration.extensions) {
      await extension.onDestroy?.({ instance: whiteboardHocuspocus });
    }
  });

  const actors = new Map<string, RoomActor>();
  const actorLoads = new Map<string, Promise<RoomActor>>();
  const connections = new Map<string, Set<Connection>>();
  const unsubscribers = new Map<string, () => Promise<void>>();
  const leaseRenewals = new Map<string, ReturnType<typeof setInterval>>();
  const leaseFailures = new Map<string, number>();
  const commandQueues = new Map<string, Promise<void>>();

  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async () => {
    await deps.readyCheck?.();
    return { status: 'ready' };
  });
  app.get('/metrics', async (_request, reply) => {
    const lines = [
      '# HELP comclass_whiteboard_documents Active Hocuspocus documents',
      '# TYPE comclass_whiteboard_documents gauge',
      `comclass_whiteboard_documents ${whiteboardHocuspocus.getDocumentsCount()}`,
      '# HELP comclass_whiteboard_connections Active whiteboard connections',
      '# TYPE comclass_whiteboard_connections gauge',
      `comclass_whiteboard_connections ${whiteboardHocuspocus.getConnectionsCount()}`,
      '# HELP comclass_whiteboard_loads_total Whiteboard document loads',
      '# TYPE comclass_whiteboard_loads_total counter',
      `comclass_whiteboard_loads_total ${whiteboardMetrics.loads}`,
      '# HELP comclass_whiteboard_load_failures_total Whiteboard load failures',
      '# TYPE comclass_whiteboard_load_failures_total counter',
      `comclass_whiteboard_load_failures_total ${whiteboardMetrics.loadFailures}`,
      '# HELP comclass_whiteboard_stores_total Whiteboard document stores',
      '# TYPE comclass_whiteboard_stores_total counter',
      `comclass_whiteboard_stores_total ${whiteboardMetrics.stores}`,
      '# HELP comclass_whiteboard_store_failures_total Whiteboard store failures',
      '# TYPE comclass_whiteboard_store_failures_total counter',
      `comclass_whiteboard_store_failures_total ${whiteboardMetrics.storeFailures}`,
    ];
    return reply.type('text/plain').send(`${lines.join('\n')}\n`);
  });

  async function ensureActor(sessionId: string, orgId: string): Promise<RoomActor> {
    const existing = actors.get(sessionId);
    if (existing) return existing;
    const pending = actorLoads.get(sessionId);
    if (pending) return pending;

    const load = (async () => {
      const acquired = await roomLease.acquire(sessionId, nodeId, LEASE_TTL_MS);
      if (!acquired) throw new RoomLeaseUnavailableError(sessionId);
      try {
        const state = await deps.loadInitialSession(sessionId, orgId);
        const actor = new RoomActor(state);
        actors.set(sessionId, actor);
        const unsubscribe = await deps.eventBus.subscribe(sessionId, (message) => {
          if (message.originNodeId === nodeId) return;
          actor.replaceState(message.state);
          broadcast(sessionId);
        });
        let unsubscribeExternal: (() => Promise<void>) | null = null;
        if (deps.externalSignalUrl) {
          unsubscribeExternal = await subscribeExternalSignals(
            deps.externalSignalUrl,
            sessionId,
            (signal) => {
              // 與 WS 指令共用序列化管線，保證事件持久化與跨節點同步一致
              enqueueSessionCommand(sessionId, async () => {
                if (signal.bridgeSync) {
                  try {
                    const fresh = await deps.loadInitialSession(sessionId, orgId);
                    const connectedIds = new Set(
                      [...(connections.get(sessionId) ?? [])].map(
                        (connection) => connection.viewer.participantId,
                      ),
                    );
                    for (const participant of Object.values(fresh.participants)) {
                      participant.connected = connectedIds.has(participant.participantId);
                    }
                    actor.replaceState(fresh);
                    rebindViewers(sessionId, fresh);
                    broadcast(sessionId);
                    await deps.eventBus.publish({
                      sessionId,
                      originNodeId: nodeId,
                      state: actor.getState(),
                    });
                  } catch {
                    // 重載失敗時保留現有房間狀態，等待下一次事件同步。
                  }
                  return;
                }
                const result = signal.speaking
                  ? actor.applyExternalSpeaking(
                      signal.speaking.participantId,
                      signal.speaking.allowed,
                    )
                  : signal.fieldAsset
                    ? actor.applyExternalFieldAsset(signal.fieldAsset)
                    : signal.fieldGuest
                      ? actor.applyExternalFieldGuest(signal.fieldGuest)
                      : signal.status
                        ? actor.applyExternalStatus(signal.status)
                        : null;
                if (!result || !result.ok || !result.state) return;
                if (result.event) {
                  try {
                    const persistedVersion = await deps.persistEvent({
                      sessionId,
                      orgId: orgId,
                      event: result.event,
                      version: result.version,
                      actorParticipantId: null,
                    });
                    if (typeof persistedVersion === 'number') {
                      result.state.version = persistedVersion;
                    }
                  } catch {
                    return;
                  }
                }
                actor.replaceState(result.state);
                rebindViewers(sessionId, result.state);
                broadcast(sessionId);
                if (signal.fieldGuest?.status === 'disconnected') {
                  for (const connection of connections.get(sessionId) ?? []) {
                    if (connection.viewer.participantId === signal.fieldGuest.guestId) {
                      connection.socket.close(4403, 'Field guest disconnected');
                    }
                  }
                }
                await deps.eventBus.publish({
                  sessionId,
                  originNodeId: nodeId,
                  state: actor.getState(),
                });
              });
            },
          );
        }
        unsubscribers.set(sessionId, async () => {
          await unsubscribe();
          if (unsubscribeExternal) await unsubscribeExternal();
        });
        const renewal = setInterval(() => {
          void renewLease(sessionId);
        }, LEASE_RENEW_MS);
        leaseRenewals.set(sessionId, renewal);
        return actor;
      } catch (error) {
        await roomLease.release(sessionId, nodeId);
        throw error;
      }
    })();
    actorLoads.set(sessionId, load);
    try {
      return await load;
    } finally {
      actorLoads.delete(sessionId);
    }
  }

  function enqueueSessionCommand(sessionId: string, task: () => Promise<void>): void {
    const previous = commandQueues.get(sessionId) ?? Promise.resolve();
    const next = previous.then(task, task).catch(() => undefined);
    commandQueues.set(sessionId, next);
    void next.then(() => {
      if (commandQueues.get(sessionId) === next) commandQueues.delete(sessionId);
    });
  }

  function rebindViewers(sessionId: string, state: InternalRoomState): void {
    for (const connection of connections.get(sessionId) ?? []) {
      const participant = state.participants[connection.viewer.participantId];
      if (participant) connection.viewer = participant;
    }
  }

  function sendProjection(connection: Connection, state: InternalRoomState): void {
    const projection = projectStateForRole(state, connection.viewer);
    send(connection.socket, {
      type: 'state.snapshot',
      state: ProjectedRoomStateSchema.parse(projection),
    });
  }

  function notifyTeachers(sessionId: string, state: InternalRoomState): void {
    for (const connection of connections.get(sessionId) ?? []) {
      if (connection.viewer.role === 'lead' || connection.viewer.role === 'co_teacher') {
        sendProjection(connection, state);
      }
    }
  }

  function fieldGuestBlocked(actor: RoomActor, viewer: InternalParticipant): boolean {
    if (viewer.role !== 'field') return false;
    const guest = (actor.getState().fieldGuests ?? []).find(
      (candidate) => candidate.guestId === viewer.participantId,
    );
    if (!guest) return false;
    return guest.status === 'disconnected' || guest.expiresAtMs <= Date.now();
  }

  function broadcast(sessionId: string): void {
    const actor = actors.get(sessionId);
    if (!actor) return;
    const state = actor.getState();
    for (const connection of connections.get(sessionId) ?? []) {
      sendProjection(connection, state);
    }
  }

  async function renewLease(sessionId: string): Promise<void> {
    let renewed = false;
    try {
      renewed = await roomLease.renew(sessionId, nodeId, LEASE_TTL_MS);
      if (renewed) {
        leaseFailures.delete(sessionId);
        return;
      }
    } catch {
      const failures = (leaseFailures.get(sessionId) ?? 0) + 1;
      leaseFailures.set(sessionId, failures);
      if (failures < 3) return;
    }

    const renewal = leaseRenewals.get(sessionId);
    if (renewal) clearInterval(renewal);
    leaseRenewals.delete(sessionId);
    leaseFailures.delete(sessionId);
    for (const connection of connections.get(sessionId) ?? []) {
      connection.socket.close(4409, 'Room ownership lost');
    }
    connections.delete(sessionId);
    actors.delete(sessionId);
    const unsubscribe = unsubscribers.get(sessionId);
    if (unsubscribe) {
      await unsubscribe();
      unsubscribers.delete(sessionId);
    }
    await roomLease.release(sessionId, nodeId);
  }

  async function releaseIdleSession(sessionId: string): Promise<void> {
    const remaining = connections.get(sessionId);
    if (remaining && remaining.size > 0) return;
    connections.delete(sessionId);
    const renewal = leaseRenewals.get(sessionId);
    if (renewal) clearInterval(renewal);
    leaseRenewals.delete(sessionId);
    leaseFailures.delete(sessionId);
    actors.delete(sessionId);
    const unsubscribe = unsubscribers.get(sessionId);
    if (unsubscribe) {
      await unsubscribe();
      unsubscribers.delete(sessionId);
    }
    await roomLease.release(sessionId, nodeId);
  }

  app.register(async (scope) => {
    await scope.register(websocket);
    scope.get(
      '/ws/whiteboard',
      { websocket: true },
      (socket, request) => {
        attachWhiteboardSocket(whiteboardHocuspocus, socket, request);
      },
    );

    scope.get(
      '/ws/whiteboard/:sessionId',
      { websocket: true },
      (socket, request) => {
        attachWhiteboardSocket(whiteboardHocuspocus, socket, request);
      },
    );

    scope.get(
      '/ws/community/:groupId',
      { websocket: true },
      (socket, request) => {
        if (!deps.community) {
          socket.close(4404, 'Community disabled');
          return;
        }
        void attachCommunitySocket(socket, request, deps.community);
      },
    );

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
        const verified = await jwtVerify(token, new TextEncoder().encode(deps.jwtSecret), { algorithms: ['HS256'] });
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
      } catch (error) {
        socket.close(
          error instanceof RoomLeaseUnavailableError ? 4409 : 1011,
          error instanceof RoomLeaseUnavailableError ? 'Room owned elsewhere' : 'Room load failed',
        );
        return;
      }

      let state = actor.getState();
      if (!state.participants[claims.participantId]) {
        try {
          const fresh = await deps.loadInitialSession(sessionId, claims.orgId);
          const connectedIds = new Set(
            [...(connections.get(sessionId) ?? [])].map(
              (connection) => connection.viewer.participantId,
            ),
          );
          for (const participant of Object.values(fresh.participants)) {
            participant.connected = connectedIds.has(participant.participantId);
          }
          actor.replaceState(fresh);
          rebindViewers(sessionId, fresh);
          state = actor.getState();
          broadcast(sessionId);
        } catch {
          // 載入失敗時沿用現有房間狀態，必要時以憑證補上參與者。
        }
      }
      const existingViewer = state.participants[claims.participantId];
      let resolvedViewer = existingViewer;
      if (!resolvedViewer && claims.displayName && claims.anonAlias) {
        resolvedViewer = {
          participantId: claims.participantId,
          userId: null,
          displayName: claims.displayName,
          anonAlias: claims.anonAlias,
          role: claims.nodeRole,
          classGroupId: claims.classGroupId ?? null,
          memberOrgId: claims.memberOrgId ?? null,
          inPhysicalRoom: claims.inPhysicalRoom ?? true,
          connected: true,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          lastSeenAtMs: Date.now(),
        };
        state.participants[claims.participantId] = resolvedViewer;
      } else if (resolvedViewer) {
        if (!resolvedViewer.classGroupId && claims.classGroupId) {
          resolvedViewer.classGroupId = claims.classGroupId;
        }
        if (!resolvedViewer.memberOrgId && claims.memberOrgId) {
          resolvedViewer.memberOrgId = claims.memberOrgId;
        }
      }
      if (!resolvedViewer) {
        socket.close(4403, 'Participant not found');
        return;
      }
      const viewer: InternalParticipant = resolvedViewer;
      viewer.connected = true;
      if (fieldGuestBlocked(actor, viewer)) {
        socket.close(4403, 'Field guest expired');
        return;
      }

      const connection: Connection = { socket, viewer };
      const sessionConnections = connections.get(sessionId) ?? new Set();
      sessionConnections.add(connection);
      connections.set(sessionId, sessionConnections);

      const remoteAttendance =
        (claims.nodeRole === 'student' || claims.nodeRole === 'field') &&
        claims.inPhysicalRoom === false;
      let attendanceChain: Promise<unknown> = Promise.resolve();
      if (remoteAttendance && deps.openRemoteAttendance) {
        attendanceChain = deps
          .openRemoteAttendance({
            sessionId,
            orgId: claims.orgId,
            userId: claims.sub,
            at: new Date(),
          })
          .catch(() => undefined);
      }

      sendProjection(connection, state);
      notifyTeachers(sessionId, state);

      socket.on('message', (raw) => {
        enqueueSessionCommand(sessionId, () => handleMessage(raw.toString()));
      });
      socket.on('close', () => {
        sessionConnections.delete(connection);
        const stillConnected = [...sessionConnections].some(
          (candidate) => candidate.viewer.participantId === viewer.participantId,
        );
        const currentState = actors.get(sessionId)?.getState();
        if (remoteAttendance && !stillConnected && deps.closeRemoteAttendance) {
          void attendanceChain
            .then(() =>
              deps.closeRemoteAttendance!({
                sessionId,
                orgId: claims.orgId,
                userId: claims.sub,
                at: new Date(),
              }),
            )
            .catch(() => undefined);
        }
        if (!currentState) return;
        const currentViewer = currentState.participants[viewer.participantId];
        if (currentViewer) currentViewer.connected = stillConnected;
        notifyTeachers(sessionId, currentState);
        if (sessionConnections.size === 0) {
          void enqueueSessionCommand(sessionId, () => releaseIdleSession(sessionId));
        }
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

        if (fieldGuestBlocked(actor, viewer)) {
          sendError(socket, parsed.data.requestId, 'FORBIDDEN', '外景連線已失效');
          socket.close(4403, 'Field guest expired');
          return;
        }
        const command = parsed.data;
        const result = actor.planCommand(viewer, command);
        if (!result.ok) {
          sendError(socket, command.requestId, result.errorCode, result.message);
          return;
        }
        if (!result.state) {
          sendError(socket, command.requestId, 'INTERNAL_ERROR', '狀態規劃失敗');
          return;
        }

        if (!result.event) {
          actor.replaceState(result.state);
          rebindViewers(sessionId, result.state);
          send(socket, {
            type: 'ack',
            requestId: command.requestId,
            ok: true,
            version: result.version,
            ...(result.deduplicated ? { deduplicated: true } : {}),
          });
          return;
        }
        let persistedVersion: number | void;
        try {
          if (command.type === 'student.submit_quiz' && deps.persistSubmission) {
            await deps.persistSubmission({
              sessionId,
              orgId: claims.orgId,
              blockId: command.payload.blockId,
              participantId: viewer.participantId,
              answers: command.payload.answers,
              clientMutationId: command.clientMutationId,
            });
          }
          persistedVersion = await deps.persistEvent({
            sessionId,
            orgId: claims.orgId,
            event: result.event,
            version: result.version,
            actorParticipantId: viewer.participantId,
          });
        } catch {
          sendError(socket, command.requestId, 'INTERNAL_ERROR', '狀態持久化失敗');
          return;
        }
        if (typeof persistedVersion === 'number') {
          result.state.version = persistedVersion;
        }

        actor.replaceState(result.state);
        rebindViewers(sessionId, result.state);
        send(socket, {
          type: 'ack',
          requestId: command.requestId,
          ok: true,
          version: result.state.version,
          ...(result.deduplicated ? { deduplicated: true } : {}),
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
    await deps.community?.eventBus.close().catch(() => undefined);
    for (const renewal of leaseRenewals.values()) clearInterval(renewal);
    leaseRenewals.clear();
    leaseFailures.clear();
    for (const unsubscribe of unsubscribers.values()) {
      await unsubscribe();
    }
    for (const sessionId of actors.keys()) {
      await roomLease.release(sessionId, nodeId);
    }
    await roomLease.close?.();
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
