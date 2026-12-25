import { afterAll, describe, expect, it } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';

const JWT_SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('Whiteboard documents and session groups', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: JWT_SECRET });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('creates groups and lists only a student own group document', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `白板分組 ${stamp}`,
        orgSlug: `wb-groups-${stamp}`,
        email: `wb-groups-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '白板老師',
      },
    });
    const token = reg.json().token as string;
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '分組白板',
        subject: '自然',
        gradeBand: '國中',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f600-0000-7000-8000-000000000001',
              type: 'whiteboard',
              phase: 'in_class',
              order: 0,
              title: '小組共筆',
              curriculumCodes: [],
              payload: { mode: 'group' },
            },
          ],
        },
      },
    });
    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId: lessonRes.json().id },
    });
    const session = sessionRes.json();
    const studentA = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode: session.joinCode, displayName: '甲', inPhysicalRoom: true },
    });
    const studentB = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode: session.joinCode, displayName: '乙', inPhysicalRoom: true },
    });
    const a = studentA.json();
    const b = studentB.json();

    const groupsRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/sessions/${session.sessionId}/groups`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: {
        groups: [
          { name: '第 1 組', participantIds: [a.participantId] },
          { name: '第 2 組', participantIds: [b.participantId] },
        ],
      },
    });
    expect(groupsRes.statusCode).toBe(200);
    expect(groupsRes.json().groups).toHaveLength(2);

    const teacherDocs = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${session.sessionId}/whiteboards`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(teacherDocs.statusCode).toBe(200);
    expect(
      teacherDocs.json().documents.filter((document: { scope: string }) => document.scope === 'group'),
    ).toHaveLength(2);

    const studentDocs = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${session.sessionId}/whiteboards`,
      headers: { authorization: `Bearer ${a.wsToken}` },
    });
    expect(studentDocs.statusCode).toBe(200);
    const groupDocs = studentDocs
      .json()
      .documents.filter((document: { scope: string }) => document.scope === 'group');
    expect(groupDocs).toHaveLength(1);
    expect(groupDocs[0].scopeId).toBe(groupsRes.json().groups[0].id);
    expect(studentDocs.json().myGroupId).toBe(groupsRes.json().groups[0].id);
  });
});
