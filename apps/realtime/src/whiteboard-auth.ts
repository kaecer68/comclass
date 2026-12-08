export type WhiteboardNodeRole =
  | 'lead'
  | 'co_teacher'
  | 'projector'
  | 'student'
  | 'field'
  | 'observer';

export interface WhiteboardAccessInput {
  sessionId: string;
  nodeRole: WhiteboardNodeRole;
  documentName: string;
}

export interface WhiteboardAccess {
  allowed: boolean;
  readOnly: boolean;
}

export function getWhiteboardAccess(input: WhiteboardAccessInput): WhiteboardAccess {
  const allowed = input.documentName === input.sessionId;
  return {
    allowed,
    readOnly: !allowed || input.nodeRole === 'observer' || input.nodeRole === 'projector',
  };
}
