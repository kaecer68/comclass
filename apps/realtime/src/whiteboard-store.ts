import { eq } from 'drizzle-orm';
import {
  whiteboardDocuments,
  withTenantContext,
  type Database,
} from '@comclass/db';

export interface WhiteboardStateKey {
  orgId: string;
  sessionId: string;
}

export interface WhiteboardStateStore {
  load(key: WhiteboardStateKey): Promise<Uint8Array | null>;
  store(key: WhiteboardStateKey & { state: Uint8Array }): Promise<void>;
}

export function createDbWhiteboardStore(db: Database): WhiteboardStateStore {
  return {
    async load({ orgId, sessionId }) {
      let state: Uint8Array | null = null;
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        const rows = await tx
          .select({ stateBase64: whiteboardDocuments.stateBase64 })
          .from(whiteboardDocuments)
          .where(eq(whiteboardDocuments.sessionId, sessionId));
        const row = rows[0];
        if (row) {
          state = new Uint8Array(Buffer.from(row.stateBase64, 'base64'));
        }
      });
      return state;
    },
    async store({ orgId, sessionId, state }) {
      const stateBase64 = Buffer.from(state).toString('base64');
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx
          .insert(whiteboardDocuments)
          .values({ orgId, sessionId, stateBase64 })
          .onConflictDoUpdate({
            target: whiteboardDocuments.sessionId,
            set: { stateBase64, updatedAt: new Date() },
          });
      });
    },
  };
}

export function createMemoryWhiteboardStore(): WhiteboardStateStore {
  const states = new Map<string, Uint8Array>();
  const keyOf = ({ orgId, sessionId }: WhiteboardStateKey) => `${orgId}:${sessionId}`;

  return {
    async load(key) {
      return states.get(keyOf(key)) ?? null;
    },
    async store(key) {
      states.set(keyOf(key), key.state);
    },
  };
}
