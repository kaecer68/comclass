import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildWhiteboardDocumentName, type LessonAST } from '@comclass/contracts';
import { createDb } from '../client.js';
import {
  organizations,
  sessionGroups,
  sessionParticipants,
  sessions,
} from '../schema.js';
import { authorizeWhiteboardDocument, listWhiteboardDocuments } from '../whiteboard.js';
import { withTenantContext } from '../tenant.js';

const ORG_ID = '0193f500-0000-7000-8000-000000000001';
const SESSION_ID = '0193f500-0000-7000-8000-000000000002';
const LESSON_ID = '0193f500-0000-7000-8000-000000000003';
const CLASS_BLOCK_ID = '0193f500-0000-7000-8000-000000000004';
const GROUP_BLOCK_ID = '0193f500-0000-7000-8000-000000000005';
const INDIVIDUAL_BLOCK_ID = '0193f500-0000-7000-8000-000000000006';
const GROUP_A = '0193f500-0000-7000-8000-000000000007';
const GROUP_B = '0193f500-0000-7000-8000-000000000008';
const LEAD_ID = '0193f500-0000-7000-8000-000000000009';
const STUDENT_A = '0193f500-0000-7000-8000-00000000000a';
const STUDENT_B = '0193f500-0000-7000-8000-00000000000b';
const OBSERVER_ID = '0193f500-0000-7000-8000-00000000000c';

const ast: LessonAST = {
  schemaVersion: 1,
  blocks: [
    {
      id: CLASS_BLOCK_ID,
      type: 'whiteboard',
      phase: 'in_class',
      order: 0,
      title: '全班白板',
      curriculumCodes: [],
      payload: { mode: 'class' },
    },
    {
      id: GROUP_BLOCK_ID,
      type: 'whiteboard',
      phase: 'in_class',
      order: 1,
      title: '分組白板',
      curriculumCodes: [],
      payload: { mode: 'group' },
    },
    {
      id: INDIVIDUAL_BLOCK_ID,
      type: 'whiteboard',
      phase: 'in_class',
      order: 2,
      title: '個人白板',
      curriculumCodes: [],
      payload: { mode: 'individual' },
    },
  ],
};

describe('whiteboard document access', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: ORG_ID,
      slug: 'wb-access-org',
      name: 'WB Access',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(sessions).values({
      id: SESSION_ID,
      orgId: ORG_ID,
      lessonId: LESSON_ID,
      lessonSnapshotJson: ast,
      leadTeacherId: LEAD_ID,
      status: 'live',
        joinCode: 'WBA001',
        pairingCode: '910001',
        pairingExpiresAt: new Date(Date.now() + 60_000),
      });
      await tx.insert(sessionParticipants).values([
      {
        id: LEAD_ID,
        sessionId: SESSION_ID,
        orgId: ORG_ID,
        displayName: '教師',
        anonAlias: 'T-01',
        nodeRole: 'lead',
      },
      {
        id: STUDENT_A,
        sessionId: SESSION_ID,
        orgId: ORG_ID,
        displayName: '學生 A',
        anonAlias: 'S-01',
        nodeRole: 'student',
        groupId: GROUP_A,
      },
      {
        id: STUDENT_B,
        sessionId: SESSION_ID,
        orgId: ORG_ID,
        displayName: '學生 B',
        anonAlias: 'S-02',
        nodeRole: 'student',
        groupId: GROUP_B,
      },
      {
        id: OBSERVER_ID,
        sessionId: SESSION_ID,
        orgId: ORG_ID,
        displayName: '觀察者',
        anonAlias: 'O-01',
        nodeRole: 'observer',
        },
      ]);
      await tx.insert(sessionGroups).values([
        { id: GROUP_A, sessionId: SESSION_ID, orgId: ORG_ID, name: '第 1 組', orderIndex: 0 },
        { id: GROUP_B, sessionId: SESSION_ID, orgId: ORG_ID, name: '第 2 組', orderIndex: 1 },
      ]);
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.delete(sessionGroups).where(eq(sessionGroups.sessionId, SESSION_ID));
      await tx.delete(sessionParticipants).where(eq(sessionParticipants.sessionId, SESSION_ID));
      await tx.delete(sessions).where(eq(sessions.id, SESSION_ID));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await pool.end();
  });

  it('lists every class and group document for the teacher', async () => {
    const result = await listWhiteboardDocuments(db, {
      orgId: ORG_ID,
      sessionId: SESSION_ID,
      participantId: LEAD_ID,
      nodeRole: 'lead',
    });
    expect(result.documents.filter((document) => document.scope === 'class')).toHaveLength(1);
    expect(result.documents.filter((document) => document.scope === 'group')).toHaveLength(2);
    expect(result.groups).toHaveLength(2);
  });

  it('lists only the student class, own group, and own individual documents', async () => {
    const result = await listWhiteboardDocuments(db, {
      orgId: ORG_ID,
      sessionId: SESSION_ID,
      participantId: STUDENT_A,
      nodeRole: 'student',
    });
    expect(result.myGroupId).toBe(GROUP_A);
    expect(result.documents.map((document) => document.scope).sort()).toEqual([
      'class',
      'group',
      'individual',
    ]);
    expect(
      result.documents.find((document) => document.scope === 'group')?.scopeId,
    ).toBe(GROUP_A);
    expect(
      result.documents.find((document) => document.scope === 'individual')?.scopeId,
    ).toBe(STUDENT_A);
  });

  it('allows own group but rejects another group document', async () => {
    const own = buildWhiteboardDocumentName({
      sessionId: SESSION_ID,
      blockId: GROUP_BLOCK_ID,
      scope: 'group',
      scopeId: GROUP_A,
    });
    const other = buildWhiteboardDocumentName({
      sessionId: SESSION_ID,
      blockId: GROUP_BLOCK_ID,
      scope: 'group',
      scopeId: GROUP_B,
    });
    await expect(
      authorizeWhiteboardDocument(
        db,
        {
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          participantId: STUDENT_A,
          nodeRole: 'student',
        },
        own,
      ),
    ).resolves.toMatchObject({ allowed: true, readOnly: false });
    await expect(
      authorizeWhiteboardDocument(
        db,
        {
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          participantId: STUDENT_A,
          nodeRole: 'student',
        },
        other,
      ),
    ).resolves.toMatchObject({ allowed: false });
  });

  it('makes every whiteboard read-only after the session ends', async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.update(sessions).set({ status: 'ended' }).where(eq(sessions.id, SESSION_ID));
    });
    const document = buildWhiteboardDocumentName({
      sessionId: SESSION_ID,
      blockId: CLASS_BLOCK_ID,
      scope: 'class',
      scopeId: '',
    });
    await expect(
      authorizeWhiteboardDocument(
        db,
        {
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          participantId: LEAD_ID,
          nodeRole: 'lead',
        },
        document,
      ),
    ).resolves.toMatchObject({ allowed: true, readOnly: true });
  });

  it('makes the observer read-only on group documents', async () => {
    const document = buildWhiteboardDocumentName({
      sessionId: SESSION_ID,
      blockId: GROUP_BLOCK_ID,
      scope: 'group',
      scopeId: GROUP_B,
    });
    await expect(
      authorizeWhiteboardDocument(
        db,
        {
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          participantId: OBSERVER_ID,
          nodeRole: 'observer',
        },
        document,
      ),
    ).resolves.toMatchObject({ allowed: true, readOnly: true });
  });
});
