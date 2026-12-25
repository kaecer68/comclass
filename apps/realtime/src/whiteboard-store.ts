import { and, eq } from 'drizzle-orm';
import {
  whiteboardDocuments,
  withTenantContext,
  type Database,
} from '@comclass/db';

export interface WhiteboardStateKey {
  orgId: string;
  sessionId: string;
  blockId: string;
  scope: 'class' | 'group' | 'individual';
  scopeId: string;
}

export interface WhiteboardStateStore {
  load(key: WhiteboardStateKey): Promise<Uint8Array | null>;
  store(key: WhiteboardStateKey & { state: Uint8Array }): Promise<void>;
}

export function createDbWhiteboardStore(db: Database): WhiteboardStateStore {
  return {
    async load({ orgId, sessionId, blockId, scope, scopeId }) {
      let state: Uint8Array | null = null;
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        const rows = await tx
          .select({ stateBase64: whiteboardDocuments.stateBase64 })
          .from(whiteboardDocuments)
          .where(
            and(
              eq(whiteboardDocuments.sessionId, sessionId),
              eq(whiteboardDocuments.blockId, blockId),
              eq(whiteboardDocuments.scope, scope),
              eq(whiteboardDocuments.scopeId, scopeId),
            ),
          );
        const row = rows[0];
        if (row) {
          state = new Uint8Array(Buffer.from(row.stateBase64, 'base64'));
        }
      });
      return state;
    },
    async store({ orgId, sessionId, blockId, scope, scopeId, state }) {
      const stateBase64 = Buffer.from(state).toString('base64');
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx
          .insert(whiteboardDocuments)
          .values({ orgId, sessionId, blockId, scope, scopeId, stateBase64 })
          .onConflictDoUpdate({
            target: [
              whiteboardDocuments.sessionId,
              whiteboardDocuments.blockId,
              whiteboardDocuments.scope,
              whiteboardDocuments.scopeId,
            ],
            set: { stateBase64, updatedAt: new Date() },
          });
      });
    },
  };
}

export function createMemoryWhiteboardStore(): WhiteboardStateStore {
  const states = new Map<string, Uint8Array>();
  const keyOf = ({ orgId, sessionId, blockId, scope, scopeId }: WhiteboardStateKey) =>
    `${orgId}:${sessionId}:${blockId}:${scope}:${scopeId}`;

  return {
    async load(key) {
      return states.get(keyOf(key)) ?? null;
    },
    async store(key) {
      states.set(keyOf(key), key.state);
    },
  };
}
