import { afterAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  aiAuditEvents,
  aiTaskRegistry,
  createDb,
  lessons,
  organizations,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { randomUUID } from 'node:crypto';
import {
  buildParentDigestSystemPrompt,
  buildPortfolioSystemPrompt,
  buildRubricSystemPrompt,
  buildTransparencyMetrics,
  postcheckArtifactContent,
} from '@comclass/contracts';
import { tutorChat } from '../modules/ai/tutor.js';
import type { LlmClient } from '../modules/ai/llm.js';

describe('M8A AI 內容與透明度（Task 3）', () => {
  it('透明度指標為確定性白話且不含評價性詞彙', () => {
    const metrics = buildTransparencyMetrics({
      aiDialogueCount: 4,
      guidedCount: 3,
      selfRevisionCount: 2,
    });
    expect(metrics).toMatchObject({
      policyVersion: 'transparency-v1',
      aiDialogueCount: 4,
      guidedCount: 3,
      selfRevisionCount: 2,
    });
    expect(metrics.explanations.dialogue).toContain('4 次');
    expect(metrics.explanations.guided).toContain('3 次');
    expect(metrics.explanations.revision).toContain('2 次');
    expect(JSON.stringify(metrics)).not.toContain('依賴');
  });

  it('postcheck 擋下含評價性詞彙的家長報告與不合 schema 的內容', () => {
    const bad = postcheckArtifactContent('parent_report', {
      version: 1,
      childDisplayName: '小華',
      periodLabel: '2026-12-15',
      weekTheme: '電與磁',
      inquiryTopics: [],
      representativeWorks: [],
      growthHighlights: ['非常優秀'],
    });
    expect(bad.ok).toBe(false);

    const good = postcheckArtifactContent('parent_report', {
      version: 1,
      childDisplayName: '小華',
      periodLabel: '2026-12-15',
      weekTheme: '電與磁',
      inquiryTopics: ['磁場觀察'],
      representativeWorks: [],
      growthHighlights: ['完成一次反思記錄'],
    });
    expect(good.ok).toBe(true);
  });

  it('system prompt 要求繁體、禁止評價詞與只輸出 JSON', () => {
    const portfolio = buildPortfolioSystemPrompt({
      stage: 'junior',
      subject: '自然科學',
      gradeBand: '國中',
      curriculumCodes: ['Je-Ⅳ-1'],
    });
    expect(portfolio).toContain('正體中文');
    expect(portfolio).toContain('評價性');
    expect(portfolio).toContain('JSON');
    expect(portfolio).toContain('Je-Ⅳ-1');

    const rubric = buildRubricSystemPrompt({
      stage: 'junior',
      subject: '自然科學',
      blocks: [{ title: '電與磁', type: 'quiz', curriculumCodes: ['Je-Ⅳ-1'] }],
    });
    expect(rubric).toContain('descriptiveLevel');

    const parent = buildParentDigestSystemPrompt({
      stage: 'junior',
      subject: '自然科學',
      lessonTitle: '電與磁',
    });
    expect(parent).toContain('依賴');
    expect(parent).toContain('白話');
  });

  describe('tutorChat 寫入 ai_audit_events.session_id（硬前置）', () => {
    const dbUrl =
      process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
    const { db, pool } = createDb(dbUrl);
    const cleanup: Array<() => Promise<void>> = [];
    afterAll(async () => {
      for (const run of cleanup.reverse()) await run().catch(() => undefined);
      await pool.end();
    });

    it('成功對話的稽核事件帶 sessionId', async () => {
      const ids = {
        org: randomUUID(),
        teacher: randomUUID(),
        student: randomUUID(),
        lesson: randomUUID(),
        session: randomUUID(),
        registry: randomUUID(),
      };
      await db.insert(organizations).values({
        id: ids.org,
        slug: `m8a-ai-${ids.org.slice(0, 8)}`,
        name: 'M8A AI 測試校',
        plan: 'free_edu',
        settingsJson: {},
      });
      await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, async (tx) => {
        await tx.insert(users).values([
          { id: ids.teacher, orgId: ids.org, email: `${ids.teacher}@m8a.ai`, displayName: '老師', role: 'teacher' },
          { id: ids.student, orgId: ids.org, email: `${ids.student}@m8a.ai`, displayName: '學生', role: 'student' },
        ]);
        await tx.insert(lessons).values({
          id: ids.lesson,
          orgId: ids.org,
          authorId: ids.teacher,
          title: '電與磁',
          subject: '自然科學',
          gradeBand: '國中',
          astJson: { schemaVersion: 1, blocks: [] },
          visibility: 'private',
          contentLicense: 'all_rights_reserved',
        });
        await tx.insert(sessions).values({
          id: ids.session,
          orgId: ids.org,
          lessonId: ids.lesson,
          lessonSnapshotJson: { schemaVersion: 1, blocks: [] },
          leadTeacherId: ids.teacher,
          status: 'live',
          joinCode: ids.session.slice(0, 6).toUpperCase(),
          pairingCode: (`P${ids.session.slice(0, 5)}`).toUpperCase(),
          pairingExpiresAt: new Date(Date.now() + 3600_000),
          aiTutorEnabled: true,
        });
      });
      await db.insert(aiTaskRegistry).values({
        id: ids.registry,
        taskKey: 'tutor_socratic',
        provider: 'test',
        model: `m8a-tutor-${ids.registry.slice(0, 8)}`,
        displayName: 'M8A 測試模型',
        minStage: 'junior',
        maxStage: 'high',
        enabled: true,
        approvalStatus: 'approved',
        costTier: 'low',
      });
      cleanup.push(async () => {
        await db.delete(aiTaskRegistry).where(eq(aiTaskRegistry.id, ids.registry));
        await withTenantContext(db, { orgId: ids.org, userId: null }, async (tx) => {
          await tx.delete(organizations).where(eq(organizations.id, ids.org));
        }).catch(() => undefined);
      });

      const fakeLlm: LlmClient = {
        model: 'test',
        chat: async () => null,
        chatWithModel: async () => '先說說看這題的已知條件是什麼？',
      };
      const reply = await tutorChat(
        { db, llm: fakeLlm },
        {
          orgId: ids.org,
          userId: ids.student,
          sessionId: ids.session,
          message: '這題要怎麼想？',
          hintLevel: 0,
        },
      );
      expect(reply.reply.length).toBeGreaterThan(0);

      const audit = await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, (tx) =>
        tx
          .select()
          .from(aiAuditEvents)
          .where(
            and(
              eq(aiAuditEvents.orgId, ids.org),
              eq(aiAuditEvents.userId, ids.student),
              eq(aiAuditEvents.eventType, 'ai_tutor_chat'),
            ),
          ),
      );
      expect(audit.length).toBeGreaterThan(0);
      expect(audit[0]!.sessionId).toBe(ids.session);
    });
  });
});
