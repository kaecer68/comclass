import { describe, expect, it } from 'vitest';
import {
  buildWhiteboardDocumentName,
  buildWhiteboardSocketPath,
  getWhiteboardDocumentAccess,
  parseWhiteboardDocumentName,
} from '../whiteboard.js';

const base = {
  sessionId: '0193f400-0000-7000-8000-000000000001',
  blockId: '0193f400-0000-7000-8000-000000000002',
};

describe('whiteboard document identity', () => {
  it('builds and parses class, group, and individual document names', () => {
    const classDocument = buildWhiteboardDocumentName({
      ...base,
      scope: 'class',
      scopeId: '',
    });
    expect(parseWhiteboardDocumentName(classDocument)).toEqual({
      ...base,
      scope: 'class',
      scopeId: '',
    });

    const groupDocument = buildWhiteboardDocumentName({
      ...base,
      scope: 'group',
      scopeId: '0193f400-0000-7000-8000-000000000003',
    });
    expect(parseWhiteboardDocumentName(groupDocument)?.scope).toBe('group');
    expect(parseWhiteboardDocumentName(groupDocument)?.scopeId).toBe(
      '0193f400-0000-7000-8000-000000000003',
    );
  });

  it('rejects malformed or ambiguous document names', () => {
    expect(parseWhiteboardDocumentName('wb:session:block:group:')).toBeNull();
    expect(parseWhiteboardDocumentName('wb:session:block:class:group')).toBeNull();
    expect(parseWhiteboardDocumentName('session:block:class:')).toBeNull();
  });

  it('routes every document in a session through the same sticky socket path', () => {
    const classDocument = buildWhiteboardDocumentName({
      ...base,
      scope: 'class',
      scopeId: '',
    });
    const groupDocument = buildWhiteboardDocumentName({
      ...base,
      scope: 'group',
      scopeId: '0193f400-0000-7000-8000-000000000003',
    });
    const individualDocument = buildWhiteboardDocumentName({
      ...base,
      scope: 'individual',
      scopeId: '0193f400-0000-7000-8000-000000000004',
    });
    const otherSessionDocument = buildWhiteboardDocumentName({
      ...base,
      sessionId: '0193f400-0000-7000-8000-000000000099',
      scope: 'class',
      scopeId: '',
    });

    const sessionPath = `/ws/whiteboard/${base.sessionId}`;
    expect(buildWhiteboardSocketPath(classDocument)).toBe(sessionPath);
    expect(buildWhiteboardSocketPath(groupDocument)).toBe(sessionPath);
    expect(buildWhiteboardSocketPath(individualDocument)).toBe(sessionPath);
    expect(buildWhiteboardSocketPath(otherSessionDocument)).not.toBe(sessionPath);
  });

  it('rejects malformed document names when building a socket path', () => {
    expect(() => buildWhiteboardSocketPath('not-a-whiteboard')).toThrow(
      '白板文件名稱格式錯誤',
    );
  });
});

describe('whiteboard access policy', () => {
  const input = {
    nodeRole: 'student' as const,
    participantId: 'student-1',
    groupId: 'group-a',
    blockMode: 'group' as const,
    requestedScope: 'group' as const,
    requestedScopeId: 'group-a',
  };

  it('lets a student write only their own group document', () => {
    expect(getWhiteboardDocumentAccess(input)).toEqual({
      allowed: true,
      readOnly: false,
    });
    expect(
      getWhiteboardDocumentAccess({ ...input, requestedScopeId: 'group-b' }),
    ).toEqual({ allowed: false, readOnly: true });
  });

  it('lets a student write only their own individual document', () => {
    const individual = {
      ...input,
      blockMode: 'individual' as const,
      requestedScope: 'individual' as const,
      requestedScopeId: 'student-1',
    };
    expect(getWhiteboardDocumentAccess(individual).allowed).toBe(true);
    expect(
      getWhiteboardDocumentAccess({ ...individual, requestedScopeId: 'student-2' }),
    ).toEqual({ allowed: false, readOnly: true });
  });

  it('makes observers and projectors read-only and keeps teachers writable', () => {
    expect(
      getWhiteboardDocumentAccess({ ...input, nodeRole: 'observer' }),
    ).toEqual({ allowed: true, readOnly: true });
    expect(
      getWhiteboardDocumentAccess({ ...input, nodeRole: 'projector' }),
    ).toEqual({ allowed: true, readOnly: true });
    expect(
      getWhiteboardDocumentAccess({ ...input, nodeRole: 'lead' }),
    ).toEqual({ allowed: true, readOnly: false });
  });

  it('rejects a scope that does not match the block mode', () => {
    expect(
      getWhiteboardDocumentAccess({
        ...input,
        blockMode: 'class',
        requestedScope: 'group',
      }),
    ).toEqual({ allowed: false, readOnly: true });
  });
});
