import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildWhiteboardDocumentName } from '@comclass/contracts';
import {
  createWhiteboardHocuspocus,
  type WhiteboardContext,
} from '../whiteboard-server.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const REDIS_URL = process.env.TEST_REDIS_URL;

async function destroyHocuspocus(
  instance: ReturnType<typeof createWhiteboardHocuspocus>,
): Promise<void> {
  for (const extension of instance.configuration.extensions) {
    await extension.onDestroy?.({ instance });
  }
}

async function waitFor(check: () => boolean, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('timed out waiting for Redis whiteboard sync');
}

describe.skipIf(!REDIS_URL)('whiteboard Redis cross-replica sync', () => {
  it('propagates edits between two Hocuspocus instances', async () => {
    const sessionId = randomUUID();
    const blockId = randomUUID();
    const documentName = buildWhiteboardDocumentName({
      sessionId,
      blockId,
      scope: 'class',
      scopeId: '',
    });
    const context: WhiteboardContext = {
      orgId: randomUUID(),
      sessionId,
      participantId: randomUUID(),
      nodeRole: 'lead',
      anonAlias: 'T-01',
      documentName,
      blockId,
      scope: 'class',
      scopeId: '',
    };
    const authorize = async () => ({
      allowed: true,
      readOnly: false,
      blockId,
      scope: 'class' as const,
      scopeId: '',
    });
    const first = createWhiteboardHocuspocus({
      jwtSecret: SECRET,
      redisUrl: REDIS_URL,
      authorizeDocument: authorize,
    });
    const second = createWhiteboardHocuspocus({
      jwtSecret: SECRET,
      redisUrl: REDIS_URL,
      authorizeDocument: authorize,
    });

    const firstConnection = await first.openDirectConnection(documentName, context);
    const secondConnection = await second.openDirectConnection(documentName, context);

    await firstConnection.transact((document) => {
      document.getMap('elements').set('cross-replica', {
        id: 'cross-replica',
        type: 'rectangle',
        x: 1,
        y: 2,
        width: 3,
        height: 4,
        angle: 0,
        isDeleted: false,
        updated: Date.now(),
      });
    });

    await waitFor(
      () => secondConnection.document?.getMap('elements').has('cross-replica') === true,
    );
    expect(secondConnection.document?.getMap('elements').get('cross-replica')).toMatchObject({
      width: 3,
    });

    await firstConnection.disconnect();
    await secondConnection.disconnect();
    await destroyHocuspocus(first);
    await destroyHocuspocus(second);
  });
});
