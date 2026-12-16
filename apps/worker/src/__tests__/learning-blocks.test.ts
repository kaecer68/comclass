import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import {
  courseEnrollments,
  courses,
  createDb,
  errorNotebookEntries,
  errorNotebookPrintExports,
  organizations,
  selfDirectedExports,
  selfDirectedLogs,
  selfDirectedPlanRevisions,
  selfDirectedPlans,
  users,
  withTenantContext,
} from '@comclass/db';
import type { MediaObjectStore } from '../processor.js';
import {
  processErrorPrintExport,
  processLearningBlockPhoto,
  processSelfDirectedExport,
} from '../learning-blocks.js';
import { buildPdf, paginateLines } from '../pdf.js';

function decodePdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const parts: string[] = [];
  for (const match of raw.matchAll(/<([0-9A-F]+)> Tj/g)) {
    const buf = Buffer.from(match[1]!, 'hex');
    parts.push(Buffer.from(buf).swap16().toString('utf16le'));
  }
  return parts.join('\n');
}

describe('M8.5-B Worker：照片掃描、去 EXIF 與 PDF 匯出', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgId = randomUUID();
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const courseId = randomUUID();
  const planId = randomUUID();
  const logId = randomUUID();
  const errorId = randomUUID();
  const virusErrorId = randomUUID();
  const exportId = randomUUID();
  const printExportId = randomUUID();
  const objects = new Map<string, Uint8Array>();
  const putKeys: string[] = [];
  const deletedKeys: string[] = [];

  const store: MediaObjectStore = {
    async getObject(key) {
      const value = objects.get(key);
      if (!value) throw new Error(`NoSuchKey: ${key}`);
      return value;
    },
    async putObject(input) {
      putKeys.push(input.key);
      objects.set(input.key, input.body);
    },
    async deleteObject(key) {
      deletedKeys.push(key);
      objects.delete(key);
    },
    async listKeys() {
      return [...objects.keys()];
    },
  };
  const scanner = {
    async scan(buffer: Buffer) {
      const text = buffer.toString('utf8');
      return {
        clean: !text.includes('eicar'),
        reason: text.includes('eicar') ? 'Eicar-Test-Signature' : null,
        scanner: 'clamav-test',
      };
    },
  };

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: orgId,
      slug: `m85b-worker-${orgId.slice(0, 8)}`,
      name: '學習 Worker 學校',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      await tx.insert(users).values([
        { id: teacherId, orgId, email: `${teacherId}@w.test`, displayName: '林老師', role: 'teacher' },
        { id: studentId, orgId, email: `${studentId}@w.test`, displayName: '陳同學', role: 'student' },
      ]);
      await tx.insert(courses).values({
        id: courseId,
        orgId,
        name: '高二乙班',
        subject: '數學',
        gradeBand: '高中',
        academicTerm: '115上',
        enrollCode: 'M85B01',
        createdBy: teacherId,
      });
      await tx.insert(courseEnrollments).values([
        { orgId, courseId, userId: teacherId, courseRole: 'teacher' },
        { orgId, courseId, userId: studentId, courseRole: 'student' },
      ]);
      await tx.insert(selfDirectedPlans).values({
        id: planId,
        orgId,
        studentId,
        courseId,
        advisorTeacherId: teacherId,
        academicTerm: '115上',
        category: 'science',
        title: '校園微氣候探究',
        motivation: '觀察校園溫度變化',
        status: 'active',
        milestones: [{ title: '階段一', weeks: '第 1–3 週', hours: 3, description: '準備' }],
      });
      await tx.insert(selfDirectedPlanRevisions).values({
        orgId,
        planId,
        actorId: teacherId,
        revisionType: 'teacher_feedback',
        reason: '請補上每週實作紀錄',
        snapshotBefore: null,
        snapshotAfter: null,
      });
      const jpeg = await sharp({
        create: { width: 80, height: 60, channels: 3, background: { r: 240, g: 240, b: 240 } },
      })
        .jpeg()
        .withMetadata({ exif: { IFD0: { Copyright: 'worker-secret' } } })
        .toBuffer();
      objects.set(`quarantine/learning-blocks/${orgId}/self-directed/${logId}`, jpeg);
      await tx.insert(selfDirectedLogs).values({
        id: logId,
        orgId,
        planId,
        studentId,
        weekNo: 2,
        hoursSpent: 2.5,
        moodStatus: 'smooth',
        summary: '完成第一次量測',
        originalKey: `quarantine/learning-blocks/${orgId}/self-directed/${logId}`,
        mimeType: 'image/jpeg',
        fileSizeBytes: jpeg.byteLength,
        scanStatus: 'pending',
      });
      objects.set(
        `quarantine/learning-blocks/${orgId}/error-notebook/${errorId}`,
        jpeg,
      );
      await tx.insert(errorNotebookEntries).values({
        id: errorId,
        orgId,
        studentId,
        subject: '數學',
        unitName: '多項式',
        title: '餘式定理求餘式',
        questionText: '設 f(x) 除以 (x-1)(x-2) 的餘式為 3x+1。',
        solutionNote: '設餘式為 ax+b，代入 x=1 與 x=2 聯立。',
        causes: ['觀念模糊'],
        originalKey: `quarantine/learning-blocks/${orgId}/error-notebook/${errorId}`,
        mimeType: 'image/jpeg',
        fileSizeBytes: jpeg.byteLength,
        scanStatus: 'pending',
      });
      const virus = Buffer.from('eicar-learning-block-virus');
      objects.set(`quarantine/learning-blocks/${orgId}/error-notebook/${virusErrorId}`, virus);
      await tx.insert(errorNotebookEntries).values({
        id: virusErrorId,
        orgId,
        studentId,
        subject: '物理',
        unitName: '牛頓定律',
        title: '斜面受力',
        originalKey: `quarantine/learning-blocks/${orgId}/error-notebook/${virusErrorId}`,
        mimeType: 'image/jpeg',
        fileSizeBytes: virus.byteLength,
        scanStatus: 'pending',
      });
      await tx.insert(selfDirectedExports).values({
        id: exportId,
        orgId,
        planId,
        studentId,
        reflection: '這次學會如何整理數據與反思失敗原因。',
        status: 'pending',
      });
      await tx.insert(errorNotebookPrintExports).values({
        id: printExportId,
        orgId,
        studentId,
        subject: '數學',
        unitName: '多項式',
        entryIds: [errorId],
        status: 'pending',
      });
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.delete(organizations).where(eq(organizations.id, orgId));
    }).catch(() => undefined);
    await pool.end();
  });

  it('自主學習週誌照片掃描、去 EXIF、SHA-256 並刪除 original_key', async () => {
    const result = await processLearningBlockPhoto(
      db,
      store,
      { orgId, scope: 'self-directed', recordId: logId },
      scanner,
    );
    expect(result).toBe('ready');
    const s3Key = `learning-blocks/${orgId}/self-directed/${logId}`;
    expect(putKeys).toContain(s3Key);
    const processed = objects.get(s3Key)!;
    const metadata = await sharp(Buffer.from(processed)).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(deletedKeys).toContain(`quarantine/learning-blocks/${orgId}/self-directed/${logId}`);
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(selfDirectedLogs).where(eq(selfDirectedLogs.id, logId)),
    );
    expect(rows[0]?.scanStatus).toBe('ready');
    expect(rows[0]?.exifStripped).toBe(true);
    expect(rows[0]?.originalKey).toBeNull();
    expect(rows[0]?.s3Key).toBe(s3Key);
    expect(rows[0]?.contentSha256).toBe(createHash('sha256').update(processed).digest('hex'));
  });

  it('錯題本照片掃描 ready，惡意檔案 quarantine 並刪除原物件', async () => {
    const ready = await processLearningBlockPhoto(
      db,
      store,
      { orgId, scope: 'error-notebook', recordId: errorId },
      scanner,
    );
    expect(ready).toBe('ready');
    const quarantined = await processLearningBlockPhoto(
      db,
      store,
      { orgId, scope: 'error-notebook', recordId: virusErrorId },
      scanner,
    );
    expect(quarantined).toBe('quarantined');
    expect(deletedKeys).toContain(`quarantine/learning-blocks/${orgId}/error-notebook/${errorId}`);
    expect(deletedKeys).toContain(`quarantine/learning-blocks/${orgId}/error-notebook/${virusErrorId}`);
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(errorNotebookEntries).where(eq(errorNotebookEntries.id, virusErrorId)),
    );
    expect(rows[0]?.scanStatus).toBe('quarantined');
    expect(rows[0]?.originalKey).toBeNull();
  });

  it('自主學習多元表現 PDF 匯出並檢核 4MB 上限', async () => {
    await processSelfDirectedExport(db, store, { orgId, exportId });
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(selfDirectedExports).where(eq(selfDirectedExports.id, exportId)),
    );
    const row = rows[0]!;
    expect(row.status).toBe('ready');
    expect(row.within4mbLimit).toBe(true);
    expect(row.fileSizeBytes).toBeGreaterThan(0);
    expect(row.fileSizeBytes).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(row.s3Key).toBe(`learning-blocks/${orgId}/exports/self-directed/${exportId}.pdf`);
    const pdf = Buffer.from(objects.get(row.s3Key!)!);
    expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    const raw = pdf.toString('latin1');
    expect(raw).toContain('/Encoding /UniCNS-UCS2-H');
    expect(raw).toContain('/BaseFont /MSung-Light');
    expect(raw).toContain('/Ordering (CNS1)');
    expect(raw).toContain('/Supplement 4');
    expect(raw).not.toContain('UniGB-UCS2-H');
    expect(raw).not.toContain('STSong-Light');
    const text = decodePdfText(pdf);
    expect(text).toContain('類別：自然探究');
    expect(text).toContain('教師指導回饋：請補上每週實作紀錄');
    expect(text).toContain('第 2 週・2.5 小時・進行順利');
    expect(text).not.toContain('science');
    expect(text).not.toContain('smooth');
    expect(text).not.toContain('teacher_feedback');
  });

  it('PDF 使用繁體中文 CID 字型、長行自動換行且無英文枚舉', () => {
    const longChinese = '這是一段很長的反思內容'.repeat(8);
    const pages = paginateLines([longChinese]);
    const lines = pages.flat();
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(42);
    }
    expect(lines.join('')).toBe(longChinese);

    const mixed = 'ABCDEFGHIJ'.repeat(10);
    const mixedLines = paginateLines([mixed]).flat();
    expect(mixedLines.length).toBeGreaterThan(1);
    for (const line of mixedLines) {
      const width = Array.from(line).reduce(
        (sum, char) => sum + ((char.codePointAt(0) ?? 0) <= 0x7f ? 0.5 : 1),
        0,
      );
      expect(width).toBeLessThanOrEqual(42);
    }
    expect(mixedLines.join('')).toBe(mixed);

    const pdf = buildPdf(paginateLines([longChinese]));
    const raw = pdf.toString('latin1');
    expect(raw).toContain('/Encoding /UniCNS-UCS2-H');
    expect(raw).toContain('/BaseFont /MSung-Light');
    expect(raw).toContain('/Ordering (CNS1)');
    expect(raw).toContain('/Supplement 4');
    expect(raw).not.toContain('UniGB-UCS2-H');
    expect(raw).not.toContain('STSong-Light');
  });

  it('紙本錯題複習卷 PDF 題目頁與詳解頁分離', async () => {
    await processErrorPrintExport(db, store, { orgId, exportId: printExportId });
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(errorNotebookPrintExports).where(eq(errorNotebookPrintExports.id, printExportId)),
    );
    const row = rows[0]!;
    expect(row.status).toBe('ready');
    expect(row.fileSizeBytes).toBeGreaterThan(0);
    const pdf = Buffer.from(objects.get(row.s3Key!)!);
    expect(pdf.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    const text = pdf.toString('latin1');
    expect(text).toMatch(/\/Count [2-9]/);
  });
});
