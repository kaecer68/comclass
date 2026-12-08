import { describe, expect, it } from 'vitest';
import { getWhiteboardAccess } from '../whiteboard-auth.js';

describe('whiteboard access policy', () => {
  it('allows lead to write the matching session whiteboard', () => {
    expect(
      getWhiteboardAccess({
        sessionId: 'session-1',
        nodeRole: 'lead',
        documentName: 'session-1',
      }),
    ).toEqual({ allowed: true, readOnly: false });
  });

  it('forces observer and projector to read-only in the matching session whiteboard', () => {
    expect(
      getWhiteboardAccess({
        sessionId: 'session-1',
        nodeRole: 'observer',
        documentName: 'session-1',
      }),
    ).toEqual({ allowed: true, readOnly: true });
    expect(
      getWhiteboardAccess({
        sessionId: 'session-1',
        nodeRole: 'projector',
        documentName: 'session-1',
      }),
    ).toEqual({ allowed: true, readOnly: true });
  });

  it('rejects a token for a different whiteboard session', () => {
    expect(
      getWhiteboardAccess({
        sessionId: 'session-1',
        nodeRole: 'lead',
        documentName: 'session-2',
      }),
    ).toEqual({ allowed: false, readOnly: true });
  });
});
