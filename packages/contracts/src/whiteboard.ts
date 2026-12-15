import { z } from 'zod';

export const WhiteboardScopeSchema = z.enum(['class', 'group', 'individual']);
export type WhiteboardScope = z.infer<typeof WhiteboardScopeSchema>;

/** 當教案沒有全班白板區塊時，從工具列開啟的課堂共用白板保留 blockId。 */
export const SESSION_WHITEBOARD_BLOCK_ID = 'session';

export type WhiteboardNodeRole =
  | 'lead'
  | 'co_teacher'
  | 'projector'
  | 'student'
  | 'field'
  | 'observer';

const documentPart = z.string().regex(/^[A-Za-z0-9_-]+$/);

export interface WhiteboardDocumentNameParts {
  sessionId: string;
  blockId: string;
  scope: WhiteboardScope;
  scopeId: string;
}

/**
 * Document names are the Hocuspocus document identity. They are deliberately
 * flat and parseable so the server can authorize a requested document without
 * trusting any client-side group or participant id.
 */
export const WhiteboardDocumentNameSchema = z
  .string()
  .regex(
    /^wb:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:(class|group|individual):[A-Za-z0-9_-]*$/,
    '白板文件名稱格式錯誤',
  );

export function buildWhiteboardDocumentName(
  parts: WhiteboardDocumentNameParts,
): string {
  if (parts.scope === 'class' && parts.scopeId !== '') {
    throw new Error('class 白板的 scopeId 必須是空字串');
  }
  if (parts.scope !== 'class' && parts.scopeId.length === 0) {
    throw new Error('group/individual 白板必須有 scopeId');
  }
  documentPart.parse(parts.sessionId);
  documentPart.parse(parts.blockId);
  WhiteboardScopeSchema.parse(parts.scope);
  if (parts.scopeId.length > 0) documentPart.parse(parts.scopeId);
  return `wb:${parts.sessionId}:${parts.blockId}:${parts.scope}:${parts.scopeId}`;
}

export function parseWhiteboardDocumentName(
  documentName: string,
): WhiteboardDocumentNameParts | null {
  const parsed = WhiteboardDocumentNameSchema.safeParse(documentName);
  if (!parsed.success) return null;
  const [, sessionId, blockId, scope, scopeId] = documentName.split(':');
  if (!sessionId || !blockId || !scope || scopeId === undefined) return null;
  if (scope === 'class' && scopeId !== '') return null;
  if (scope !== 'class' && scopeId.length === 0) return null;
  return {
    sessionId,
    blockId,
    scope: scope as WhiteboardScope,
    scopeId,
  };
}

export function buildWhiteboardSocketPath(documentName: string): string {
  const parsed = parseWhiteboardDocumentName(documentName);
  if (!parsed) throw new Error('白板文件名稱格式錯誤');
  return `/ws/whiteboard/${parsed.sessionId}`;
}

export interface WhiteboardAccessInput {
  nodeRole: WhiteboardNodeRole;
  participantId: string;
  groupId: string | null;
  blockMode: WhiteboardScope;
  requestedScope: WhiteboardScope;
  requestedScopeId: string;
}

export interface WhiteboardAccess {
  allowed: boolean;
  readOnly: boolean;
}

/**
 * Pure authorization policy shared by the API document listing and the
 * Hocuspocus connection path. Database membership is resolved before this
 * function is called; this function never trusts a client-supplied group id.
 */
export function getWhiteboardDocumentAccess(
  input: WhiteboardAccessInput,
): WhiteboardAccess {
  if (input.requestedScope !== input.blockMode) {
    return { allowed: false, readOnly: true };
  }

  if (input.nodeRole === 'lead' || input.nodeRole === 'co_teacher') {
    return { allowed: true, readOnly: false };
  }

  if (input.nodeRole === 'observer' || input.nodeRole === 'projector') {
    return { allowed: true, readOnly: true };
  }

  if (input.requestedScope === 'class') {
    const allowed = input.requestedScopeId === '';
    return { allowed, readOnly: !allowed };
  }

  if (input.requestedScope === 'group') {
    const allowed = Boolean(input.groupId) && input.groupId === input.requestedScopeId;
    return { allowed, readOnly: !allowed };
  }

  const allowed = input.participantId === input.requestedScopeId;
  return { allowed, readOnly: !allowed };
}
