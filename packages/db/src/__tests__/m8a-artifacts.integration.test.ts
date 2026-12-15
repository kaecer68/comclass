import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { createDb } from '../client.js';
import {
  aiArtifactExports,
  aiArtifacts,
  aiAuditEvents,
  lessons,
  organizations,
  sessions,
  users,
} from '../schema.js';
import { withTenantContext } from '../tenant.js';

const ORG_A = randomUUID();
const ORG_B = randomUUID();
const TEACHER_A = randomUUID();
const TEACHER_B = randomUUID();
const STUDENT_A = randomUUID();
const STUDENT_IDS = Array.from({ length: 6 }, () => randomUUID());
const ALL_STUDENTS = [STUDENT_A, ...STUDENT_IDS];
const LESSON_A = randomUUID();
const SESSION_A = randomUUID();
const ast = { schemaVersion: 1 as const, blocks: [] };

async function expectPgError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  let error: unknown;
  try {
    await promise;
  } catch (cause) {
    error = cause;
  }
  if (!error) throw new Error(`預期發生錯誤（${pattern}），但操作成功`);
  const err = error as { message?: string; cause?: { message?: string } };
  const message = `${err.message ?? ''} ${err.cause?.message ?? ''}`;
  expect(message).toMatch(pattern);
}

describe('M8A ai_artifacts RLS、狀態機 trigger 與 published view', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);

  beforeAll(async () => {
    await db
      .insert(organizations)
      .values([
        { id: ORG_A, slug: `m8a-a-${ORG_A.slice(0, 8)}`, name: 'M8A 甲校', plan: 'free_edu', settingsJson: {} },
        { id: ORG_B, slug: `m8a-b-${ORG_B.slice(0, 8)}`, name: 'M8A 乙校', plan: 'free_edu', settingsJson: {} },
      ])
      .onConflictDoNothing();

    await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, async (tx) => {
      await tx.insert(users).values([
        { id: TEACHER_A, orgId: ORG_A, email: `${TEACHER_A}@m8a.test`, displayName: '甲校教師', role: 'teacher' },
        ...ALL_STUDENTS.map((id, index) => ({
          id,
          orgId: ORG_A,
          email: `${id}@m8a.test`,
          displayName: `甲校學生${index + 1}`,
          role: 'student' as const,
        })),
      ]);
      await tx.insert(lessons).values({
        id: LESSON_A,
        orgId: ORG_A,
        authorId: TEACHER_A,
        title: '電與磁',
        subject: '自然科學',
        gradeBand: '國中',
        astJson: ast,
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
      });
      await tx.insert(sessions).values({
        id: SESSION_A,
        orgId: ORG_A,
        lessonId: LESSON_A,
        lessonSnapshotJson: ast,
        leadTeacherId: TEACHER_A,
        status: 'ended',
        joinCode: `M8A${SESSION_A.slice(0, 3)}`.toUpperCase(),
        pairingCode: `P8A${SESSION_A.slice(0, 3)}`.toUpperCase(),
        pairingExpiresAt: new Date(Date.now() + 3600_000),
        endedAt: new Date(),
      });
    });

    await withTenantContext(db, { orgId: ORG_B, userId: TEACHER_B }, async (tx) => {
      await tx.insert(users).values({
        id: TEACHER_B,
        orgId: ORG_B,
        email: `${TEACHER_B}@m8a.test`,
        displayName: '乙校教師',
        role: 'teacher',
      });
    });
  });

  afterAll(async () => {
    for (const orgId of [ORG_A, ORG_B]) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  async function insertDraftArtifact(
    overrides: Partial<typeof aiArtifacts.$inferInsert> = {},
    studentIndex = 0,
  ) {
    const rows = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
      tx
        .insert(aiArtifacts)
        .values({
          orgId: ORG_A,
          sessionId: SESSION_A,
          studentUserId: ALL_STUDENTS[studentIndex]!,
          artifactType: 'portfolio_draft',
          status: 'draft',
          contentJson: { version: 1, title: '歷程草稿' },
          ...overrides,
        })
        .returning(),
    );
    return rows[0]!;
  }

  it('draft 可寫入；RLS 讓乙校看不到甲校列', async () => {
    const row = await insertDraftArtifact({ artifactType: 'rubric_assessment' }, 0);
    expect(row.status).toBe('draft');
    expect(row.approvedBy).toBeNull();

    const crossOrg = await withTenantContext(db, { orgId: ORG_B, userId: TEACHER_B }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.id, row.id)),
    );
    expect(crossOrg).toHaveLength(0);
  });

  it('INSERT 非 draft 或帶核准欄位的 draft 會被拒絕', async () => {
    await expectPgError(
      insertDraftArtifact(
        { status: 'published', publishedBy: TEACHER_A, publishedAt: new Date() },
        1,
      ),
      /必須由 draft 開始/,
    );
    await expectPgError(
      insertDraftArtifact({ approvedBy: TEACHER_A, approvedAt: new Date() }, 1),
      /不可預先填入核准或發布欄位/,
    );
  });

  it('禁止 draft 直升 published，也禁止缺核准人的 teacher_approved', async () => {
    const row = await insertDraftArtifact({ artifactType: 'parent_report' }, 2);

    await expectPgError(
      withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
        tx
          .update(aiArtifacts)
          .set({
            status: 'published',
            approvedBy: TEACHER_A,
            approvedAt: new Date(),
            publishedBy: TEACHER_A,
            publishedAt: new Date(),
          })
          .where(eq(aiArtifacts.id, row.id)),
      ),
      /draft 僅可轉為 teacher_approved/,
    );

    await expectPgError(
      withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
        tx.update(aiArtifacts).set({ status: 'teacher_approved' }).where(eq(aiArtifacts.id, row.id)),
      ),
      /teacher_approved 必須有 approved_by 與 approved_at/,
    );
  });

  it('完整狀態機 draft → teacher_approved → published；published 不可變且只在 published view 出現', async () => {
    const row = await insertDraftArtifact(
      {
        artifactType: 'parent_report',
        contentJson: {
          version: 1,
          childDisplayName: '小華',
          periodLabel: '2026-12-15',
          weekTheme: '電與磁',
          inquiryTopics: [],
          representativeWorks: [],
          growthHighlights: [],
        },
      },
      3,
    );

    const viewBefore = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
      tx.execute(sql`SELECT id FROM ai_artifacts_published WHERE id = ${row.id}::uuid`),
    );
    expect(viewBefore.rows).toHaveLength(0);

    // teacher_approved 內容被修改但不退回 draft → 拒絕
    await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
      tx
        .update(aiArtifacts)
        .set({ status: 'teacher_approved', approvedBy: TEACHER_A, approvedAt: new Date() })
        .where(eq(aiArtifacts.id, row.id)),
    );
    await expectPgError(
      withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
        tx
          .update(aiArtifacts)
          .set({ contentJson: { version: 1, childDisplayName: '修改' } })
          .where(eq(aiArtifacts.id, row.id)),
      ),
      /teacher_approved 內容修改必須同時退回 draft/,
    );

    // 退回 draft 可清除核准欄
    const returned = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, async (tx) => {
      const updated = await tx
        .update(aiArtifacts)
        .set({
          status: 'draft',
          approvedBy: null,
          approvedAt: null,
          publishedBy: null,
          publishedAt: null,
        })
        .where(eq(aiArtifacts.id, row.id))
        .returning();
      return updated[0]!;
    });
    expect(returned.status).toBe('draft');

    // 重新核准並發布
    const published = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, async (tx) => {
      await tx
        .update(aiArtifacts)
        .set({ status: 'teacher_approved', approvedBy: TEACHER_A, approvedAt: new Date() })
        .where(eq(aiArtifacts.id, row.id));
      const updated = await tx
        .update(aiArtifacts)
        .set({ status: 'published', publishedBy: TEACHER_A, publishedAt: new Date() })
        .where(eq(aiArtifacts.id, row.id))
        .returning();
      return updated[0]!;
    });
    expect(published.status).toBe('published');

    // published view 可見且不含 generation_mode / model
    const viewRows = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
      tx.execute(sql`SELECT * FROM ai_artifacts_published WHERE id = ${row.id}::uuid`),
    );
    expect(viewRows.rows).toHaveLength(1);
    expect(Object.keys(viewRows.rows[0] as Record<string, unknown>)).not.toContain('generation_mode');

    // 乙校在 view 也看不到
    const crossView = await withTenantContext(db, { orgId: ORG_B, userId: TEACHER_B }, (tx) =>
      tx.execute(sql`SELECT id FROM ai_artifacts_published WHERE id = ${row.id}::uuid`),
    );
    expect(crossView.rows).toHaveLength(0);

    // published 不可更新
    await expectPgError(
      withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
        tx
          .update(aiArtifacts)
          .set({ transparencyHidden: true })
          .where(eq(aiArtifacts.id, row.id)),
      ),
      /published 的 ai_artifacts 不可變更/,
    );
  });

  it('ai_audit_events 可寫入 session_id，ai_artifact_exports 受 RLS 隔離', async () => {
    await withTenantContext(db, { orgId: ORG_A, userId: STUDENT_A }, (tx) =>
      tx.insert(aiAuditEvents).values({
        orgId: ORG_A,
        userId: STUDENT_A,
        sessionId: SESSION_A,
        eventType: 'ai_tutor_chat',
        taskKey: 'tutor_socratic',
        decision: 'blocked',
        reason: 'precheck:prompt_injection',
        inputHash: 'hash',
        outputHash: 'hash',
      }),
    );
    const auditRows = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
      tx.select().from(aiAuditEvents).where(eq(aiAuditEvents.sessionId, SESSION_A)),
    );
    expect(auditRows.length).toBeGreaterThan(0);

    const artifact = await insertDraftArtifact({ artifactType: 'portfolio_draft' }, 4);
    const exp = await withTenantContext(db, { orgId: ORG_A, userId: TEACHER_A }, (tx) =>
      tx
        .insert(aiArtifactExports)
        .values({ orgId: ORG_A, artifactId: artifact.id, format: 'markdown' })
        .returning(),
    );
    expect(exp[0]!.status).toBe('queued');

    const crossExp = await withTenantContext(db, { orgId: ORG_B, userId: TEACHER_B }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, exp[0]!.id)),
    );
    expect(crossExp).toHaveLength(0);
  });
});
