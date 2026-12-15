import { asc, eq } from 'drizzle-orm';
import {
  SESSION_WHITEBOARD_BLOCK_ID,
  buildWhiteboardDocumentName,
  getWhiteboardDocumentAccess,
  parseWhiteboardDocumentName,
  type SessionGroup,
  type WhiteboardDocument,
  type WhiteboardScope,
} from '@comclass/contracts';
import type { Database } from './client.js';
import { sessionGroups, sessionParticipants, sessions } from './schema.js';
import { withTenantContext } from './tenant.js';

export interface WhiteboardClaims {
  orgId: string;
  sessionId: string;
  participantId: string;
  nodeRole: 'lead' | 'co_teacher' | 'projector' | 'student' | 'field' | 'observer';
}

export interface WhiteboardAuthorization {
  allowed: boolean;
  readOnly: boolean;
  blockId: string;
  scope: WhiteboardScope;
  scopeId: string;
}

export interface WhiteboardDocumentList {
  documents: WhiteboardDocument[];
  myGroupId: string | null;
  groups: SessionGroup[];
}

function isTeacher(role: WhiteboardClaims['nodeRole']): boolean {
  return role === 'lead' || role === 'co_teacher';
}

function isReadOnly(role: WhiteboardClaims['nodeRole']): boolean {
  return role === 'observer' || role === 'projector';
}

function blockMode(block: { type: string; payload?: unknown }): WhiteboardScope | null {
  if (block.type !== 'whiteboard') return null;
  const payload = block.payload as { mode?: unknown } | undefined;
  return payload?.mode === 'class' || payload?.mode === 'group' || payload?.mode === 'individual'
    ? payload.mode
    : null;
}

export async function authorizeWhiteboardDocument(
  db: Database,
  claims: WhiteboardClaims,
  documentName: string,
): Promise<WhiteboardAuthorization | null> {
  const parsed = parseWhiteboardDocumentName(documentName);
  if (!parsed || parsed.sessionId !== claims.sessionId) return null;

  return withTenantContext(db, { orgId: claims.orgId, userId: null }, async (tx) => {
    const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, claims.sessionId));
    const session = sessionRows[0];
    if (!session) return null;

    const participantRows = await tx
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.id, claims.participantId));
    const participant = participantRows[0];
    if (!participant || participant.sessionId !== claims.sessionId) return null;

    let mode: WhiteboardScope | null = null;
    if (parsed.blockId === SESSION_WHITEBOARD_BLOCK_ID) {
      if (parsed.scope !== 'class' || parsed.scopeId !== '') return null;
      mode = 'class';
    } else {
      const block = session.lessonSnapshotJson.blocks.find(
        (candidate) => candidate.id === parsed.blockId,
      );
      mode = block ? blockMode(block) : null;
    }
    if (!mode) return null;

    const access = getWhiteboardDocumentAccess({
      nodeRole: participant.nodeRole,
      participantId: participant.id,
      groupId: participant.groupId,
      blockMode: mode,
      requestedScope: parsed.scope,
      requestedScopeId: parsed.scopeId,
    });

    return {
      ...access,
      readOnly: access.readOnly || session.status === 'ended',
      blockId: parsed.blockId,
      scope: parsed.scope,
      scopeId: parsed.scopeId,
    };
  });
}

export async function listWhiteboardDocuments(
  db: Database,
  claims: WhiteboardClaims,
): Promise<WhiteboardDocumentList> {
  return withTenantContext(db, { orgId: claims.orgId, userId: null }, async (tx) => {
    const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, claims.sessionId));
    const session = sessionRows[0];
    if (!session) return { documents: [], myGroupId: null, groups: [] };

    const participantRows = await tx
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, claims.sessionId));
    const participant = participantRows.find((row) => row.id === claims.participantId);
    if (!participant) return { documents: [], myGroupId: null, groups: [] };

    const groupRows = await tx
      .select()
      .from(sessionGroups)
      .where(eq(sessionGroups.sessionId, claims.sessionId))
      .orderBy(asc(sessionGroups.orderIndex), asc(sessionGroups.name));
    const groupNameById = new Map(groupRows.map((group) => [group.id, group.name]));
    const documents: WhiteboardDocument[] = [];
    const role = participant.nodeRole;
    const teacher = isTeacher(role);
    const readOnly = isReadOnly(role) || session.status === 'ended';
    const visibleGroups = teacher || readOnly
      ? groupRows
      : groupRows.filter((group) => group.id === participant.groupId);
    const groups: SessionGroup[] = visibleGroups.map((group) => ({
      id: group.id,
      name: group.name,
      orderIndex: group.orderIndex,
      participantIds: participantRows
        .filter((row) => row.groupId === group.id)
        .map((row) => row.id),
    }));

    const hasClassBlock = session.lessonSnapshotJson.blocks.some(
      (block) => blockMode(block) === 'class',
    );
    if (!hasClassBlock) {
      documents.push({
        blockId: SESSION_WHITEBOARD_BLOCK_ID,
        title: '課堂共用白板',
        mode: 'class',
        scope: 'class',
        scopeId: '',
        documentName: buildWhiteboardDocumentName({
          sessionId: claims.sessionId,
          blockId: SESSION_WHITEBOARD_BLOCK_ID,
          scope: 'class',
          scopeId: '',
        }),
        readOnly,
      });
    }

    for (const block of session.lessonSnapshotJson.blocks) {
      const mode = blockMode(block);
      if (!mode) continue;

      if (mode === 'class') {
        documents.push({
          blockId: block.id,
          title: block.title,
          mode,
          scope: 'class',
          scopeId: '',
          documentName: buildWhiteboardDocumentName({
            sessionId: claims.sessionId,
            blockId: block.id,
            scope: 'class',
            scopeId: '',
          }),
          readOnly,
        });
        continue;
      }

      if (mode === 'group') {
        for (const group of visibleGroups) {
          documents.push({
            blockId: block.id,
            title: `${block.title} · ${group.name}`,
            mode,
            scope: 'group',
            scopeId: group.id,
            documentName: buildWhiteboardDocumentName({
              sessionId: claims.sessionId,
              blockId: block.id,
              scope: 'group',
              scopeId: group.id,
            }),
            readOnly,
            groupId: group.id,
            groupName: groupNameById.get(group.id),
          });
        }
        continue;
      }

      const visibleParticipants = teacher || readOnly
        ? participantRows.filter((row) => row.nodeRole === 'student' || row.nodeRole === 'field')
        : [participant];
      for (const visible of visibleParticipants) {
        documents.push({
          blockId: block.id,
          title: `${block.title} · ${visible.anonAlias}`,
          mode,
          scope: 'individual',
          scopeId: visible.id,
          documentName: buildWhiteboardDocumentName({
            sessionId: claims.sessionId,
            blockId: block.id,
            scope: 'individual',
            scopeId: visible.id,
          }),
          readOnly,
        });
      }
    }

    if (role === 'observer') {
      return {
        documents: documents.filter((document) => document.scope === 'class'),
        myGroupId: null,
        groups: [],
      };
    }

    return { documents, myGroupId: participant.groupId, groups };
  });
}

/**
 * 登入 JWT（教師備課／課後回顧、學生歷史板書）讀取全班白板文件；
 * 不含個人白板，分組名單僅在 canManage 時回傳。
 */
export async function listSessionClassWhiteboards(
  db: Database,
  input: { orgId: string; sessionId: string; canManage: boolean },
): Promise<WhiteboardDocumentList> {
  return withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
    const session = (
      await tx.select().from(sessions).where(eq(sessions.id, input.sessionId))
    )[0];
    if (!session) return { documents: [], myGroupId: null, groups: [] };
    const readOnly = !input.canManage || session.status === 'ended';
    const hasClassBlock = session.lessonSnapshotJson.blocks.some(
      (block) => blockMode(block) === 'class',
    );
    const documents: WhiteboardDocument[] = [];
    if (!hasClassBlock) {
      documents.push({
        blockId: SESSION_WHITEBOARD_BLOCK_ID,
        title: '課堂共用白板',
        mode: 'class',
        scope: 'class',
        scopeId: '',
        documentName: buildWhiteboardDocumentName({
          sessionId: input.sessionId,
          blockId: SESSION_WHITEBOARD_BLOCK_ID,
          scope: 'class',
          scopeId: '',
        }),
        readOnly,
      });
    }
    for (const block of session.lessonSnapshotJson.blocks) {
      if (blockMode(block) !== 'class') continue;
      documents.push({
        blockId: block.id,
        title: block.title,
        mode: 'class',
        scope: 'class',
        scopeId: '',
        documentName: buildWhiteboardDocumentName({
          sessionId: input.sessionId,
          blockId: block.id,
          scope: 'class',
          scopeId: '',
        }),
        readOnly,
      });
    }
    const groupRows = input.canManage
      ? await tx
          .select()
          .from(sessionGroups)
          .where(eq(sessionGroups.sessionId, input.sessionId))
          .orderBy(asc(sessionGroups.orderIndex), asc(sessionGroups.name))
      : [];
    const participantRows = input.canManage
      ? await tx
          .select()
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, input.sessionId))
      : [];
    return {
      documents,
      myGroupId: null,
      groups: groupRows.map((group) => ({
        id: group.id,
        name: group.name,
        orderIndex: group.orderIndex,
        participantIds: participantRows
          .filter((row) => row.groupId === group.id)
          .map((row) => row.id),
      })),
    };
  });
}
