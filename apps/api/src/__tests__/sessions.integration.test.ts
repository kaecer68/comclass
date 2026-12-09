import { describe, expect, it, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb, quizSubmissions, withTenantContext } from '@comclass/db';

describe('Session lifecycle & 6-digit pairing', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const app = buildApiApp({ db, jwtSecret: 'test-secret-must-be-at-least-32-chars!!' });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('freezes lesson snapshot, pairs projector, and joins student with anonAlias', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '中正國小',
        orgSlug: `zzes-${Date.now()}`,
        email: `lead-${Date.now()}@edu.tw`,
        password: 'Password123!',
        displayName: '林老師',
      },
    });
    const { token } = reg.json();

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '水循環',
        subject: '自然',
        gradeBand: '國小',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000011',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '蒸發與凝結',
              curriculumCodes: [],
              payload: { slides: [{ title: '水循環', markdown: '看圖說故事' }] },
            },
          ],
        },
      },
    });
    const lessonId = lessonRes.json().id;

    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId },
    });
    expect(sessionRes.statusCode).toBe(201);
    const { sessionId, joinCode, pairingCode, wsToken: leadToken } = sessionRes.json();
    expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(pairingCode).toMatch(/^[0-9]{6}$/);
    expect(leadToken).toBeTruthy();

    const pairRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/pair-projector',
      payload: { pairingCode },
    });
    expect(pairRes.statusCode).toBe(200);
    expect(pairRes.json().nodeRole).toBe('projector');

    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode, displayName: '王小明', inPhysicalRoom: true },
    });
    expect(joinRes.statusCode).toBe(200);
    expect(joinRes.json().nodeRole).toBe('student');
    expect(joinRes.json().anonAlias).toBe('S-01');
    expect(joinRes.json().sessionId).toBe(sessionId);
  });

  it('assigns a unique anonAlias under concurrent student joins', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '併發進班國中',
        orgSlug: `race-${stamp}`,
        email: `race-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '併發老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const token = reg.json().token as string;

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '併發進班',
        subject: '測試',
        gradeBand: '國中',
        ast: { schemaVersion: 1, blocks: [] },
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    const lessonId = lessonRes.json().id as string;

    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId },
    });
    expect(sessionRes.statusCode).toBe(201);
    const joinCode = sessionRes.json().joinCode as string;

    const joins = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/sessions/join',
          payload: { joinCode, displayName: `學生 ${index}` },
        }),
      ),
    );

    const aliases = joins.map((join) => {
      expect(join.statusCode).toBe(200);
      return join.json().anonAlias as string;
    });
    expect(new Set(aliases).size).toBe(12);
  });

  it('creates scheduled and pre-class sessions without leaking in-class content', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '課前國小',
        orgSlug: `pre-${stamp}`,
        email: `pre-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '課前老師',
      },
    });
    const token = reg.json().token as string;

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        title: '課前預習',
        subject: '自然',
        gradeBand: '國小',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-0000000000a1',
              type: 'quiz',
              phase: 'pre_class',
              order: 0,
              title: '課前小測',
              curriculumCodes: [],
              payload: {
                showResultAfterSubmit: true,
                questions: [
                  {
                    id: 'q1',
                    kind: 'single_choice',
                    prompt: '水加熱會？',
                    options: ['結冰', '蒸發'],
                    correctIndex: 1,
                  },
                ],
              },
            },
            {
              id: '0193f000-0000-7000-8000-0000000000a2',
              type: 'presentation',
              phase: 'in_class',
              order: 1,
              title: '課中主講',
              curriculumCodes: [],
              payload: { slides: [{ title: '上課', markdown: '課中內容' }] },
            },
          ],
        },
      },
    });
    const lessonId = lessonRes.json().id as string;

    const preClass = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId, startMode: 'pre_class' },
    });
    expect(preClass.statusCode).toBe(201);
    expect(preClass.json().status).toBe('pre_class');
    expect(preClass.json().activeBlockId).toBe('0193f000-0000-7000-8000-0000000000a1');

    const join = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode: preClass.json().joinCode, displayName: '課前學生' },
    });
    expect(join.statusCode).toBe(200);
    await withTenantContext(
      db,
      { orgId: reg.json().user.orgId, userId: reg.json().user.id },
      async (tx) => {
        await tx.insert(quizSubmissions).values({
          sessionId: preClass.json().sessionId,
          orgId: reg.json().user.orgId,
          blockId: '0193f000-0000-7000-8000-0000000000a1',
          participantId: join.json().participantId,
          answersJson: { q1: 1 },
          clientMutationId: `pre-class-summary-${stamp}`,
        });
      },
    );
    const summary = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${preClass.json().sessionId}/pre-class-summary`,
      headers: { authorization: `Bearer ${preClass.json().wsToken}` },
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().studentCount).toBe(1);
    expect(summary.json().submittedStudentCount).toBe(1);
    expect(summary.json().blocks[0].questions[0].responseCount).toBe(1);
    expect(summary.json().blocks[0].questions[0].correctCount).toBe(1);
    expect(summary.json().blocks[0].questions[0].optionCounts[1].count).toBe(1);

    const scheduled = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId, startMode: 'scheduled' },
    });
    expect(scheduled.statusCode).toBe(201);
    expect(scheduled.json().status).toBe('scheduled');
    expect(scheduled.json().activeBlockId).toBeNull();

    const live = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${token}` },
      payload: { lessonId },
    });
    expect(live.statusCode).toBe(201);
    expect(live.json().status).toBe('live');
    expect(live.json().activeBlockId).toBe('0193f000-0000-7000-8000-0000000000a2');
  });

});
