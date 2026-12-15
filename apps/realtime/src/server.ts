import {
  authorizeWhiteboardDocument as dbAuthorizeWhiteboardDocument,
  closeOpenAttendanceIntervals,
  createDb,
  openRemoteAttendanceInterval,
  withTenantContext,
} from '@comclass/db';
import { parseEnv } from '@comclass/contracts';
import { RedisEventBus } from './pubsub.js';
import { RedisCommunityEventBus } from './community-pubsub.js';
import { createCommunityAuthorizer, createCommunityMessagePersister } from './community-store.js';
import { RedisRoomLease } from './room-lease.js';
import {
  createEventPersister,
  createReadyCheck,
  createSessionLoader,
  createSubmissionPersister,
} from './session-loader.js';
import { createDbWhiteboardStore } from './whiteboard-store.js';
import { buildRealtimeApp } from './ws-gateway.js';

const env = parseEnv(process.env);
const { db, pool } = createDb(env.DATABASE_URL);
const eventBus = new RedisEventBus(env.REDIS_URL);
const communityEventBus = new RedisCommunityEventBus(env.REDIS_URL);
const roomLease = new RedisRoomLease(env.REDIS_URL);
const app = buildRealtimeApp({
  jwtSecret: env.JWT_SECRET,
  eventBus,
  externalSignalUrl: env.REDIS_URL,
  loadInitialSession: createSessionLoader(db),
  persistEvent: createEventPersister(db),
  persistSubmission: createSubmissionPersister(db),
  openRemoteAttendance: async ({ sessionId, orgId, userId, at }) => {
    await withTenantContext(db, { orgId, userId }, (tx) =>
      openRemoteAttendanceInterval(tx, { sessionId, userId, at }),
    );
  },
  closeRemoteAttendance: async ({ sessionId, orgId, userId, at }) => {
    await withTenantContext(db, { orgId, userId }, (tx) =>
      closeOpenAttendanceIntervals(tx, { sessionId, userId, at }),
    );
  },
  readyCheck: createReadyCheck(db),
  roomLease,
  whiteboardStore: createDbWhiteboardStore(db),
  whiteboardRedisUrl: env.WHITEBOARD_REDIS_ENABLED ? env.REDIS_URL : undefined,
  authorizeWhiteboardDocument: (claims, documentName) =>
    dbAuthorizeWhiteboardDocument(
      db,
      {
        orgId: claims.orgId,
        sessionId: claims.sessionId,
        participantId: claims.participantId,
        nodeRole: claims.nodeRole,
      },
      documentName,
    ),
  community: {
    jwtSecret: env.JWT_SECRET,
    eventBus: communityEventBus,
    authorize: createCommunityAuthorizer(db),
    persistMessage: createCommunityMessagePersister(db),
  },
  logger: env.NODE_ENV === 'production',
});

async function shutdown(signal: string) {
  app.log.info({ signal }, '關閉 Realtime 服務');
  await app.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.REALTIME_PORT, host: '0.0.0.0' });
