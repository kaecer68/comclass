import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  aiArtifacts,
  aiAuditEvents,
  aiTaskRegistry,
  createDb,
  lessons,
  mediaAssets,
  moduleFlags,
  organizations,
  quizSubmissions,
  sessionEvents,
  sessionParticipants,
  sessions,
  users,
  videoMakeupAssignments,
  videoRecordings,
  withTenantContext,
} from '@comclass/db';
import type { LessonAST, LlmClient } from '@comclass/contracts';
import { findMissingEndedSessions, runArtifactGeneration } from '../artifacts.js';

const dbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';

function makeStubLlm(): LlmClient & { calls: number } {
  const stub = {
    model: 'stub',
    calls: 0,
    chat: async () => null,
    chatWithModel: async (model: string, messages: Array<{ role: string; content: string }>) => {
      stub.calls += 1;
      const system = messages[0]?.content ?? '';
      void model;
      if (system.includes('家長白話')) {
        return JSON.stringify({
          weekTheme: '磁場探究',
          inquiryTopics: ['磁場方向觀察'],
          growthHighlights: ['完成 1 次課堂作答'],
        });
      }
      if (system.includes('規準評量')) {
        return JSON.stringify({
          criteria: [
            {
              code: 'Je-Ⅳ-1',
              label: '磁場觀察',
              evidence: '完成反思紀錄',
              descriptiveLevel: 'developing',
            },
          ],
          summary: '完成一項觀察整理。',
        });
      }
      return JSON.stringify({
        summary: '課堂中完成磁場探究。',
        inquiryTopics: ['磁場方向觀察'],
      });
    },
  };
  return stub;
}

const ast = {
  schemaVersion: 1,
  blocks: [
    {
      id: '01970000-0000-7000-8000-0000000000a1',
      type: 'presentation',
      phase: 'in_class',
      order: 0,
      title: '電與磁導入',
      curriculumCodes: ['Je-Ⅳ-1'],
      payload: { slides: [{ title: '電與磁', markdown: '內容' }] },
    },
    {
      id: '01970000-0000-7000-8000-0000000000a2',
      type: 'quiz',
      phase: 'in_class',
      order: 1,
      title: '小測驗',
      curriculumCodes: ['Je-Ⅳ-1'],
      payload: { showResultAfterSubmit: false, questions: [{ id: 'q1', type: 'single_choice', prompt: '磁鐵哪端吸力較強？', options: ['中間', '兩端'], correctIndex: 1 }] },
    },
    {
      id: '01970000-0000-7000-8000-0000000000a3',
      type: 'reflection',
      phase: 'in_class',
      order: 2,
      title: '觀察反思',
      curriculumCodes: [],
      payload: { prompts: ['你觀察到什麼？'], aiSocraticEnabled: false, includeInPortfolio: true },
    },
  ],
} as unknown as LessonAST;

describe('M8A worker 事件彙整與草稿生成（Task 4）', () => {
  const { db, pool } = createDb(dbUrl);
  const registryIds: string[] = [];
  const createdOrgIds: string[] = [];
  afterAll(async () => {
    for (const id of registryIds) {
      await db.delete(aiTaskRegistry).where(eq(aiTaskRegistry.id, id)).catch(() => undefined);
    }
    for (const orgId of createdOrgIds) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  async function seedSessionContext(
    options: { flags?: Record<string, boolean> | null } = {},
  ) {
    const ids = {
      org: randomUUID(),
      teacher: randomUUID(),
      student1: randomUUID(),
      student2: randomUUID(),
      guestParticipant: randomUUID(),
      participant1: randomUUID(),
      participant2: randomUUID(),
      lesson: randomUUID(),
      session: randomUUID(),
      recording: randomUUID(),
    };
    const stamp = ids.org.slice(0, 8);
    createdOrgIds.push(ids.org);
    await db.insert(organizations).values({
      id: ids.org,
      slug: `m8a-w-${stamp}`,
      name: 'M8A Worker 測試校',
      plan: 'free_edu',
      settingsJson: {},
    });
    await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, async (tx) => {
      await tx.insert(users).values([
        { id: ids.teacher, orgId: ids.org, email: `${ids.teacher}@m8a.w`, displayName: '老師', role: 'teacher' },
        { id: ids.student1, orgId: ids.org, email: `${ids.student1}@m8a.w`, displayName: '小華', role: 'student' },
        { id: ids.student2, orgId: ids.org, email: `${ids.student2}@m8a.w`, displayName: '小明', role: 'student' },
      ]);
      await tx.insert(lessons).values({
        id: ids.lesson,
        orgId: ids.org,
        authorId: ids.teacher,
        title: '電與磁',
        subject: '自然科學',
        gradeBand: '國中',
        astJson: ast,
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
      });
      await tx.insert(sessions).values({
        id: ids.session,
        orgId: ids.org,
        lessonId: ids.lesson,
        lessonSnapshotJson: ast,
        leadTeacherId: ids.teacher,
        status: 'ended',
        joinCode: `W${ids.session.slice(0, 5)}`.toUpperCase(),
        pairingCode: `P${ids.session.slice(0, 5)}`.toUpperCase(),
        pairingExpiresAt: new Date(Date.now() + 3600_000),
        endedAt: new Date(),
      });
      await tx.insert(sessionParticipants).values([
        {
          id: ids.participant1,
          orgId: ids.org,
          sessionId: ids.session,
          userId: ids.student1,
          displayName: '小華',
          anonAlias: 'S-01',
          nodeRole: 'student',
          isGuest: false,
        },
        {
          id: ids.participant2,
          orgId: ids.org,
          sessionId: ids.session,
          userId: ids.student2,
          displayName: '小明',
          anonAlias: 'S-02',
          nodeRole: 'student',
          isGuest: false,
        },
        {
          id: ids.guestParticipant,
          orgId: ids.org,
          sessionId: ids.session,
          userId: null,
          displayName: '匿名訪客',
          anonAlias: 'S-03',
          nodeRole: 'student',
          isGuest: true,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ]);
      await tx.insert(sessionEvents).values([
        {
          orgId: ids.org,
          sessionId: ids.session,
          version: 1,
          actorParticipantId: ids.participant1,
          verb: 'submit_quiz',
          objectType: 'quiz_submission',
          objectId: randomUUID(),
          payloadJson: { blockId: '01970000-0000-7000-8000-0000000000a2' },
        },
        {
          orgId: ids.org,
          sessionId: ids.session,
          version: 2,
          actorParticipantId: ids.participant1,
          verb: 'submit_quiz',
          objectType: 'quiz_submission',
          objectId: randomUUID(),
          payloadJson: { blockId: '01970000-0000-7000-8000-0000000000a2' },
        },
        {
          orgId: ids.org,
          sessionId: ids.session,
          version: 3,
          actorParticipantId: ids.participant1,
          verb: 'submit_quiz',
          objectType: 'quiz_submission',
          objectId: randomUUID(),
          payloadJson: { blockId: '01970000-0000-7000-8000-0000000000a3' },
        },
      ]);
      await tx.insert(quizSubmissions).values([
        {
          orgId: ids.org,
          sessionId: ids.session,
          blockId: '01970000-0000-7000-8000-0000000000a2',
          participantId: ids.participant1,
          answersJson: { q1: 1 },
          clientMutationId: randomUUID(),
        },
        {
          orgId: ids.org,
          sessionId: ids.session,
          blockId: '01970000-0000-7000-8000-0000000000a3',
          participantId: ids.participant1,
          answersJson: { 'reflection-0': '我觀察到磁鐵兩端吸力不同。' },
          clientMutationId: randomUUID(),
        },
      ]);
      await tx.insert(mediaAssets).values([
        {
          orgId: ids.org,
          sessionId: ids.session,
          uploaderParticipantId: ids.participant1,
          originalKey: `quarantine/${ids.session}/field.png`,
          s3Key: `media/${ids.session}/field.png`,
          origin: 'field',
          purpose: 'attachment',
          mimeType: 'image/png',
          sizeBytes: 512,
          status: 'ready',
          moderationStatus: 'approved',
          caption: '磁鐵照片',
          exifStripped: true,
        },
        {
          orgId: ids.org,
          sessionId: ids.session,
          originalKey: `quarantine/${ids.session}/board.png`,
          s3Key: `media/${ids.session}/board.png`,
          origin: 'whiteboard',
          purpose: 'whiteboard_export',
          mimeType: 'image/png',
          sizeBytes: 2048,
          status: 'ready',
          moderationStatus: 'approved',
          caption: '第 1 頁板書',
        },
      ]);
      await tx.insert(videoRecordings).values({
        id: ids.recording,
        orgId: ids.org,
        sessionId: ids.session,
        createdBy: ids.teacher,
        title: '課堂錄影',
        status: 'ready',
        durationSeconds: 600,
      });
      await tx.insert(videoMakeupAssignments).values({
        orgId: ids.org,
        recordingId: ids.recording,
        studentId: ids.student1,
        status: 'completed',
        requiredSeconds: 300,
        watchedSeconds: 300,
        completedAt: new Date(),
      });
      await tx.insert(aiAuditEvents).values([
        { orgId: ids.org, userId: ids.student1, sessionId: ids.session, eventType: 'ai_tutor_chat', taskKey: 'tutor_socratic', decision: 'allowed', reason: 'ok', inputHash: 'h', outputHash: 'h' },
        { orgId: ids.org, userId: ids.student1, sessionId: ids.session, eventType: 'ai_tutor_chat', taskKey: 'tutor_socratic', decision: 'allowed', reason: 'ok', inputHash: 'h', outputHash: 'h' },
        { orgId: ids.org, userId: ids.student1, sessionId: ids.session, eventType: 'ai_tutor_chat', taskKey: 'tutor_socratic', decision: 'blocked', reason: 'precheck', inputHash: 'h', outputHash: 'h' },
      ]);
      const flags = options.flags === undefined ? { portfolio_draft: true, parent_digest: true } : options.flags;
      if (flags !== null) {
        await tx.insert(moduleFlags).values({
          orgId: ids.org,
          scope: 'org',
          flags,
        });
      }
    });
    return ids;
  }

  async function seedRegistry() {
    const model = `m8a-stub-${randomUUID().slice(0, 8)}`;
    for (const taskKey of ['portfolio_draft', 'parent_digest']) {
      const inserted = await db
        .insert(aiTaskRegistry)
        .values({
          taskKey,
          provider: 'test',
          model,
          displayName: 'M8A Stub 模型',
          minStage: 'junior',
          maxStage: 'high',
          enabled: true,
          approvalStatus: 'approved',
          costTier: 'medium',
        })
        .returning({ id: aiTaskRegistry.id });
      registryIds.push(inserted[0]!.id);
    }
    return model;
  }

  it('草稿 ≤180 秒、guest 排除、AI 加值、透明度口徑、冪等與補償掃描', async () => {
    await seedRegistry();
    const ids = await seedSessionContext();
    const llm = makeStubLlm();
    const startedAt = Date.now();
    const result = await runArtifactGeneration({ db, llm }, { orgId: ids.org, sessionId: ids.session });
    expect(Date.now() - startedAt).toBeLessThan(180_000);
    expect(result.skipped).toBeUndefined();
    expect(result.students).toBe(2);
    expect(result.created).toBe(6);
    expect(result.aiEnhanced).toBe(6);
    expect(llm.calls).toBe(6);

    const artifacts = await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.sessionId, ids.session)),
    );
    expect(artifacts).toHaveLength(6);
    expect(artifacts.every((row) => row.status === 'draft')).toBe(true);
    expect(artifacts.every((row) => row.generationMode === 'ai')).toBe(true);
    expect(new Set(artifacts.map((row) => row.studentUserId))).toEqual(
      new Set([ids.student1, ids.student2]),
    );

    const s1 = artifacts.filter((row) => row.studentUserId === ids.student1);
    expect(s1.map((row) => row.artifactType).sort()).toEqual([
      'parent_report',
      'portfolio_draft',
      'rubric_assessment',
    ]);

    const portfolio = s1.find((row) => row.artifactType === 'portfolio_draft')!;
    const pcontent = portfolio.contentJson as Record<string, unknown>;
    expect(pcontent.summary).toBe('課堂中完成磁場探究。');
    expect(pcontent.inquiryTopics).toEqual(['磁場方向觀察']);
    expect(Array.isArray(pcontent.representativeWorks)).toBe(true);
    expect((pcontent.representativeWorks as Array<{ kind: string }>).map((w) => w.kind)).toEqual(
      expect.arrayContaining(['reflection', 'field_asset']),
    );
    expect((pcontent.sharedClassWorks as Array<{ title: string }>)[0]?.title).toBe('第 1 頁板書');
    expect((pcontent.makeupCompletion as Array<{ status: string }>)[0]?.status).toBe('completed');

    const rubric = s1.find((row) => row.artifactType === 'rubric_assessment')!;
    expect((rubric.contentJson as { summary: string }).summary).toBe('完成一項觀察整理。');

    const parent = s1.find((row) => row.artifactType === 'parent_report')!;
    const transparency = parent.transparencyJson as {
      aiDialogueCount: number;
      guidedCount: number;
      selfRevisionCount: number;
      explanations: { dialogue: string };
    };
    expect(transparency.aiDialogueCount).toBe(3);
    expect(transparency.guidedCount).toBe(2);
    expect(transparency.selfRevisionCount).toBe(1);
    expect(transparency.explanations.dialogue).toContain('3 次');

    const audits = await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, (tx) =>
      tx.select().from(aiAuditEvents).where(eq(aiAuditEvents.eventType, 'portfolio_generated')),
    );
    expect(audits.length).toBeGreaterThan(0);

    // 冪等：重跑不重複建立
    const again = await runArtifactGeneration({ db, llm }, { orgId: ids.org, sessionId: ids.session });
    expect(again.created).toBe(0);
    const total = await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.sessionId, ids.session)),
    );
    expect(total).toHaveLength(6);

    // 補償掃描不再回傳已有 artifacts 的課堂
    const missing = await findMissingEndedSessions({ db });
    expect(missing.some((item) => item.sessionId === ids.session)).toBe(false);
  });

  it('模組開關 OFF 時不生成任何 artifacts（skipped disabled）', async () => {
    const ids = await seedSessionContext({ flags: null });
    const llm = makeStubLlm();
    const result = await runArtifactGeneration({ db, llm }, { orgId: ids.org, sessionId: ids.session });
    expect(result.skipped).toBe('disabled');
    expect(result.created).toBe(0);
    expect(llm.calls).toBe(0);

    // 雙旗標關閉屬無資格課堂：掃描端不重複入列
    const missing = await findMissingEndedSessions({ db });
    expect(missing.some((item) => item.sessionId === ids.session)).toBe(false);
  });

  it('無 LLM 時仍以模板降級產出 draft', async () => {
    const ids = await seedSessionContext();
    const result = await runArtifactGeneration({ db, llm: null }, { orgId: ids.org, sessionId: ids.session });
    expect(result.created).toBe(6);
    expect(result.aiEnhanced).toBe(0);
    const artifacts = await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.sessionId, ids.session)),
    );
    expect(artifacts.every((row) => row.generationMode === 'template_fallback')).toBe(true);
    expect(artifacts.every((row) => row.status === 'draft')).toBe(true);
    const fallbackAudits = await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, (tx) =>
      tx.select().from(aiAuditEvents).where(eq(aiAuditEvents.reason, 'llm_unavailable')),
    );
    expect(fallbackAudits.length).toBeGreaterThan(0);
  });

  it('兩旗標獨立：portfolio_draft ON／parent_digest OFF 只產歷程與規準；反向只產家長報告', async () => {
    const idsA = await seedSessionContext({ flags: { portfolio_draft: true, parent_digest: false } });
    const resA = await runArtifactGeneration({ db, llm: null }, { orgId: idsA.org, sessionId: idsA.session });
    expect(resA.created).toBe(4); // 2 位學生 × (portfolio + rubric)
    const rowsA = await withTenantContext(db, { orgId: idsA.org, userId: idsA.teacher }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.sessionId, idsA.session)),
    );
    expect(new Set(rowsA.map((row) => row.artifactType))).toEqual(
      new Set(['portfolio_draft', 'rubric_assessment']),
    );

    const idsB = await seedSessionContext({ flags: { portfolio_draft: false, parent_digest: true } });
    const resB = await runArtifactGeneration({ db, llm: null }, { orgId: idsB.org, sessionId: idsB.session });
    expect(resB.created).toBe(2); // 2 位學生 × parent_report
    const rowsB = await withTenantContext(db, { orgId: idsB.org, userId: idsB.teacher }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.sessionId, idsB.session)),
    );
    expect(new Set(rowsB.map((row) => row.artifactType))).toEqual(new Set(['parent_report']));
  });

  async function seedMinimalEndedSession(options: {
    endedAt: Date;
    flags: Record<string, boolean> | null;
    participants: 'real' | 'guestOnly' | 'none';
  }) {
    const ids = {
      org: randomUUID(),
      teacher: randomUUID(),
      student: randomUUID(),
      lesson: randomUUID(),
      session: randomUUID(),
    };
    createdOrgIds.push(ids.org);
    await db.insert(organizations).values({
      id: ids.org,
      slug: `m8a-min-${ids.org.slice(0, 8)}`,
      name: 'M8A Minimal 測試校',
      plan: 'free_edu',
      settingsJson: {},
    });
    await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, async (tx) => {
      await tx.insert(users).values({
        id: ids.teacher,
        orgId: ids.org,
        email: `${ids.teacher}@m8a.min`,
        displayName: '老師',
        role: 'teacher',
      });
      if (options.participants === 'real') {
        await tx.insert(users).values({
          id: ids.student,
          orgId: ids.org,
          email: `${ids.student}@m8a.min`,
          displayName: '學生',
          role: 'student',
        });
      }
      await tx.insert(lessons).values({
        id: ids.lesson,
        orgId: ids.org,
        authorId: ids.teacher,
        title: '測試課',
        subject: '自然科學',
        gradeBand: '國中',
        astJson: ast,
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
      });
      await tx.insert(sessions).values({
        id: ids.session,
        orgId: ids.org,
        lessonId: ids.lesson,
        lessonSnapshotJson: ast,
        leadTeacherId: ids.teacher,
        status: 'ended',
        joinCode: `M${ids.session.slice(0, 5)}`.toUpperCase(),
        pairingCode: `N${ids.session.slice(0, 5)}`.toUpperCase(),
        pairingExpiresAt: new Date(Date.now() + 3600_000),
        endedAt: options.endedAt,
      });
      if (options.participants === 'real') {
        await tx.insert(sessionParticipants).values({
          orgId: ids.org,
          sessionId: ids.session,
          userId: ids.student,
          displayName: '學生',
          anonAlias: 'S-01',
          nodeRole: 'student',
          isGuest: false,
        });
      }
      if (options.participants === 'guestOnly') {
        await tx.insert(sessionParticipants).values({
          orgId: ids.org,
          sessionId: ids.session,
          userId: null,
          displayName: '匿名訪客',
          anonAlias: 'S-01',
          nodeRole: 'student',
          isGuest: true,
          expiresAt: new Date(Date.now() + 86_400_000),
        });
      }
      if (options.flags !== null) {
        await tx.insert(moduleFlags).values({ orgId: ids.org, scope: 'org', flags: options.flags });
      }
    });
    return ids;
  }

  it('補償窗口為 24 小時：30 分鐘前結束仍會被撿到，超過 24 小時則不會', async () => {
    const now = new Date();
    const recent = await seedMinimalEndedSession({
      endedAt: new Date(now.getTime() - 30 * 60 * 1000),
      flags: { portfolio_draft: true, parent_digest: true },
      participants: 'real',
    });
    const stale = await seedMinimalEndedSession({
      endedAt: new Date(now.getTime() - 25 * 60 * 60 * 1000),
      flags: { portfolio_draft: true, parent_digest: true },
      participants: 'real',
    });
    const missing = await findMissingEndedSessions({ db, now: () => now });
    expect(missing.some((item) => item.sessionId === recent.session)).toBe(true);
    expect(missing.some((item) => item.sessionId === stale.session)).toBe(false);
  });

  it('無資格課堂不重複入列：全匿名學生或雙旗標皆 OFF 時掃描跳過', async () => {
    const now = new Date();
    const guestOnly = await seedMinimalEndedSession({
      endedAt: new Date(now.getTime() - 2 * 60 * 1000),
      flags: { portfolio_draft: true, parent_digest: true },
      participants: 'guestOnly',
    });
    const noStudents = await seedMinimalEndedSession({
      endedAt: new Date(now.getTime() - 2 * 60 * 1000),
      flags: { portfolio_draft: true, parent_digest: true },
      participants: 'none',
    });
    const flagsOff = await seedMinimalEndedSession({
      endedAt: new Date(now.getTime() - 2 * 60 * 1000),
      flags: { portfolio_draft: false, parent_digest: false },
      participants: 'real',
    });
    const oneFlagOn = await seedMinimalEndedSession({
      endedAt: new Date(now.getTime() - 2 * 60 * 1000),
      flags: { portfolio_draft: true, parent_digest: false },
      participants: 'real',
    });
    const missing = await findMissingEndedSessions({ db, now: () => now });
    const ids = new Set(missing.map((item) => item.sessionId));
    expect(ids.has(guestOnly.session)).toBe(false);
    expect(ids.has(noStudents.session)).toBe(false);
    expect(ids.has(flagsOff.session)).toBe(false);
    expect(ids.has(oneFlagOn.session)).toBe(true);
  });
});
