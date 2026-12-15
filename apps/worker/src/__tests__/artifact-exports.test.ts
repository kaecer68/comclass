import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import sharp from 'sharp';
import {
  aiArtifactExports,
  aiArtifacts,
  createDb,
  lessons,
  mediaAssets,
  organizations,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { MoeSummaryExportSchema } from '@comclass/contracts';
import { runArtifactExport } from '../artifact-exports.js';
import type { MediaObjectStore } from '../processor.js';

const dbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';

const ast = { schemaVersion: 1 as const, blocks: [] };

function makeStore(initial: Record<string, Uint8Array> = {}) {
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  for (const [key, body] of Object.entries(initial)) {
    objects.set(key, { body, contentType: 'image/png' });
  }
  const store: MediaObjectStore = {
    async getObject(key) {
      const found = objects.get(key);
      if (!found) throw new Error(`missing object ${key}`);
      return found.body;
    },
    async putObject({ key, body, contentType }) {
      objects.set(key, { body, contentType });
    },
    async deleteObject(key) {
      objects.delete(key);
    },
    async listKeys(prefix) {
      return [...objects.keys()].filter((key) => key.startsWith(prefix));
    },
  };
  return { store, objects };
}

describe('M8A worker 匯出管線（Task 6）', () => {
  const { db, pool } = createDb(dbUrl);
  const createdOrgIds: string[] = [];
  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await pool.end();
  });

  async function seed(artifactType: 'portfolio_draft' | 'rubric_assessment' | 'parent_report', options: {
    content: Record<string, unknown>;
    transparencyHidden?: boolean;
    withFieldAsset?: boolean;
  }) {
    const ids = {
      org: randomUUID(),
      teacher: randomUUID(),
      student: randomUUID(),
      lesson: randomUUID(),
      session: randomUUID(),
      artifact: randomUUID(),
    };
    createdOrgIds.push(ids.org);
    await db.insert(organizations).values({
      id: ids.org,
      slug: `m8a-e-${ids.org.slice(0, 8)}`,
      name: 'M8A 匯出測試校',
      plan: 'free_edu',
      settingsJson: {},
    });
    let assetId: string | null = null;
    await withTenantContext(db, { orgId: ids.org, userId: ids.teacher }, async (tx) => {
      await tx.insert(users).values([
        { id: ids.teacher, orgId: ids.org, email: `${ids.teacher}@m8a.e`, displayName: '老師', role: 'teacher' },
        { id: ids.student, orgId: ids.org, email: `${ids.student}@m8a.e`, displayName: '小華', role: 'student' },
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
        joinCode: `E${ids.session.slice(0, 5)}`.toUpperCase(),
        pairingCode: `Q${ids.session.slice(0, 5)}`.toUpperCase(),
        pairingExpiresAt: new Date(Date.now() + 3600_000),
        endedAt: new Date('2026-12-15T02:00:00.000Z'),
      });
      if (options.withFieldAsset) {
        const assetRows = await tx
          .insert(mediaAssets)
          .values({
            orgId: ids.org,
            sessionId: ids.session,
            originalKey: 'quarantine/x.png',
            s3Key: 'media/x.png',
            origin: 'field',
            purpose: 'attachment',
            mimeType: 'image/png',
            sizeBytes: 100,
            status: 'ready',
            moderationStatus: 'approved',
            caption: '磁鐵照片',
          })
          .returning({ id: mediaAssets.id });
        assetId = assetRows[0]!.id;
      }
      const content = options.withFieldAsset && assetId
        ? {
            ...options.content,
            representativeWorks: [
              {
                kind: 'field_asset',
                title: '磁鐵照片',
                excerpt: '磁鐵照片',
                assetId,
              },
            ],
          }
        : options.content;
      await tx.insert(aiArtifacts).values({
        id: ids.artifact,
        orgId: ids.org,
        sessionId: ids.session,
        studentUserId: ids.student,
        artifactType,
        status: 'draft',
        contentJson: content,
        transparencyHidden: options.transparencyHidden ?? false,
      });
    });
    return { ...ids, assetId };
  }

  async function createExport(orgId: string, artifactId: string, format: string) {
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx
        .insert(aiArtifactExports)
        .values({
          orgId,
          artifactId,
          format: format as 'pdf' | 'markdown' | 'image_pack' | 'moe_summary',
        })
        .returning(),
    );
    return rows[0]!;
  }

  const parentContent = {
    version: 1,
    childDisplayName: '小華',
    periodLabel: '2026-12-15 課堂',
    weekTheme: '電與磁探究',
    inquiryTopics: ['磁場觀察'],
    representativeWorks: [{ kind: 'reflection', title: '觀察反思', excerpt: '我觀察到磁場。' }],
    growthHighlights: ['完成 1 則反思記錄'],
    transparency: {
      policyVersion: 'transparency-v1',
      aiDialogueCount: 2,
      guidedCount: 1,
      selfRevisionCount: 1,
      explanations: {
        dialogue: '本堂課與 AI 助教對話 2 次。',
        guided: '其中 1 次由 AI 引導思考步驟。',
        revision: '你自主修改答案 1 次。',
      },
    },
  };

  const portfolioContent = {
    version: 1,
    title: '電與磁 學習歷程',
    lessonTitle: '電與磁',
    subject: '自然科學',
    gradeBand: '國中',
    curriculumCodes: ['Je-Ⅳ-1'],
    summary: '本堂課完成電與磁探究。',
    inquiryTopics: ['磁場觀察'],
    representativeWorks: [],
    sharedClassWorks: [],
    reflectionExcerpts: ['我觀察到磁場。'],
    makeupCompletion: [],
  };

  it('Markdown 匯出：內容完整、透明度可隱藏、狀態 ready 並寫入 sha256', async () => {
    const seeded = await seed('parent_report', { content: parentContent });
    const { store, objects } = makeStore();
    const exp = await createExport(seeded.org, seeded.artifact, 'markdown');
    await runArtifactExport({ db, store }, { orgId: seeded.org, exportId: exp.id });

    const rows = await withTenantContext(db, { orgId: seeded.org, userId: null }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, exp.id)),
    );
    const row = rows[0]!;
    expect(row.status).toBe('ready');
    expect(row.s3Key).toBe(`artifacts/${seeded.org}/${seeded.artifact}/${exp.id}.md`);
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(row.sizeBytes).toBeGreaterThan(0);
    const stored = objects.get(row.s3Key!)!;
    expect(stored.contentType).toContain('text/markdown');
    const markdown = strFromU8(stored.body);
    expect(markdown).toContain('# 電與磁 家長報告');
    expect(markdown).toContain('小華');
    expect(markdown).toContain('完成 1 則反思記錄');
    expect(markdown).toContain('AI 協作透明度');
    expect(markdown).toContain('對話次數：2 次');

    // 隱藏透明度
    const hiddenSeed = await seed('parent_report', {
      content: parentContent,
      transparencyHidden: true,
    });
    const hiddenExp = await createExport(hiddenSeed.org, hiddenSeed.artifact, 'markdown');
    await runArtifactExport({ db, store }, { orgId: hiddenSeed.org, exportId: hiddenExp.id });
    const hiddenRows = await withTenantContext(db, { orgId: hiddenSeed.org, userId: null }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, hiddenExp.id)),
    );
    const hiddenMarkdown = strFromU8(objects.get(hiddenRows[0]!.s3Key!)!.body);
    expect(hiddenMarkdown).not.toContain('AI 協作透明度');
  });

  it('PDF 匯出：使用轉檔器產生 %PDF 並更新狀態', async () => {
    const seeded = await seed('parent_report', { content: parentContent });
    const { store, objects } = makeStore();
    const exp = await createExport(seeded.org, seeded.artifact, 'pdf');
    let receivedHtml = '';
    await runArtifactExport(
      {
        db,
        store,
        convertHtmlToPdf: async (html) => {
          receivedHtml = html;
          return Buffer.from('%PDF-1.4\n%%EOF');
        },
      },
      { orgId: seeded.org, exportId: exp.id },
    );
    expect(receivedHtml).toContain('電與磁 家長報告');
    const rows = await withTenantContext(db, { orgId: seeded.org, userId: null }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, exp.id)),
    );
    const row = rows[0]!;
    expect(row.status).toBe('ready');
    expect(row.s3Key?.endsWith('.pdf')).toBe(true);
    const stored = objects.get(row.s3Key!)!;
    expect(stored.contentType).toBe('application/pdf');
    expect(Buffer.from(stored.body).toString('utf8').startsWith('%PDF-')).toBe(true);

    // 轉檔失敗 → failed
    const seedFail = await seed('parent_report', { content: parentContent });
    const expFail = await createExport(seedFail.org, seedFail.artifact, 'pdf');
    await expect(
      runArtifactExport(
        {
          db,
          store,
          convertHtmlToPdf: async () => {
            throw new Error('soffice 轉檔失敗');
          },
        },
        { orgId: seedFail.org, exportId: expFail.id },
      ),
    ).rejects.toThrow('soffice 轉檔失敗');
    const failRows = await withTenantContext(db, { orgId: seedFail.org, userId: null }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, expFail.id)),
    );
    expect(failRows[0]!.status).toBe('failed');
    expect(failRows[0]!.error).toContain('soffice');
  });

  it('圖片包 ZIP：包含 manifest 與 sharp 轉出的 PNG', async () => {
    const png = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const seeded = await seed('portfolio_draft', {
      content: portfolioContent,
      withFieldAsset: true,
    });
    const { store, objects } = makeStore({ 'media/x.png': new Uint8Array(png) });
    const exp = await createExport(seeded.org, seeded.artifact, 'image_pack');
    await runArtifactExport({ db, store }, { orgId: seeded.org, exportId: exp.id });
    const rows = await withTenantContext(db, { orgId: seeded.org, userId: null }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, exp.id)),
    );
    const row = rows[0]!;
    expect(row.status).toBe('ready');
    expect(row.s3Key?.endsWith('.zip')).toBe(true);
    const files = unzipSync(objects.get(row.s3Key!)!.body);
    const names = Object.keys(files);
    expect(names).toContain('manifest.json');
    const imageName = names.find((name) => name.startsWith('works/') && name.endsWith('.png'));
    expect(imageName).toBeTruthy();
    const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as {
      items: Array<{ title: string; file?: string }>;
    };
    expect(manifest.items[0]?.title).toBe('磁鐵照片');
    expect(manifest.items[0]?.file).toBe(imageName);
    expect(Array.from(files[imageName!]!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('教育部摘要匯出包：ZIP 含 summary.json（v0 schema）與 summary.pdf', async () => {
    const seeded = await seed('portfolio_draft', { content: portfolioContent });
    const { store, objects } = makeStore();
    const exp = await createExport(seeded.org, seeded.artifact, 'moe_summary');
    await runArtifactExport(
      {
        db,
        store,
        convertHtmlToPdf: async () => Buffer.from('%PDF-1.4\n%%EOF'),
      },
      { orgId: seeded.org, exportId: exp.id },
    );
    const rows = await withTenantContext(db, { orgId: seeded.org, userId: null }, (tx) =>
      tx.select().from(aiArtifactExports).where(eq(aiArtifactExports.id, exp.id)),
    );
    const row = rows[0]!;
    expect(row.status).toBe('ready');
    const files = unzipSync(objects.get(row.s3Key!)!.body);
    expect(Object.keys(files).sort()).toEqual(['summary.json', 'summary.pdf']);
    const parsed = MoeSummaryExportSchema.safeParse(JSON.parse(strFromU8(files['summary.json']!)));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.version).toBe('moe-summary-v0');
      expect(parsed.data.basicInfo.displayName).toBe('小華');
      expect(parsed.data.reflections).toContain('我觀察到磁場。');
      expect(parsed.data.courseLearningOutcomes[0]?.curriculumCodes).toContain('Je-Ⅳ-1');
    }
    expect(Buffer.from(files['summary.pdf']!).toString('utf8').startsWith('%PDF-')).toBe(true);
  });
});
