import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import {
  assignmentDistributions,
  assignmentGroupMembers,
  assignmentGroups,
  assignments,
  courseEnrollments,
  courses,
  createDb,
  gradeEntries,
  organizations,
  submissions,
  submissionVersions,
  users,
  withTenantContext,
} from '@comclass/db';
import type { MediaObjectStore } from '../processor.js';
import { processAssignmentAttachment, processSubmissionVersion } from '../assignments.js';

describe('M8.5-A 作業繳交 Worker：ClamAV、去 EXIF、SHA-256 與退回重交', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgId = randomUUID();
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const student2Id = randomUUID();
  const courseId = randomUUID();
  const assignmentId = randomUUID();
  const distId = randomUUID();
  const imageVersionId = randomUUID();
  const virusVersionId = randomUUID();
  const missingVersionId = randomUUID();
  const returnedVersionId = randomUUID();
  const returnedVersion2Id = randomUUID();
  const returnedStudentId = randomUUID();
  const returnedSubmissionId = randomUUID();
  const groupId = randomUUID();
  const groupSubmissionId = randomUUID();
  const groupVersionId = randomUUID();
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
      slug: `m85-worker-${orgId.slice(0, 8)}`,
      name: '作業 Worker 學校',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      await tx.insert(users).values([
        { id: teacherId, orgId, email: `${teacherId}@w.test`, displayName: '王老師', role: 'teacher' },
        { id: studentId, orgId, email: `${studentId}@w.test`, displayName: '陳同學', role: 'student' },
        { id: student2Id, orgId, email: `${student2Id}@w.test`, displayName: '林同學', role: 'student' },
        { id: returnedStudentId, orgId, email: `${returnedStudentId}@w.test`, displayName: '退回同學', role: 'student' },
      ]);
      await tx.insert(courses).values({
        id: courseId,
        orgId,
        name: '高一乙',
        subject: '自然',
        gradeBand: '高中',
        academicTerm: '115上',
        enrollCode: 'M85W01',
        createdBy: teacherId,
      });
      await tx.insert(courseEnrollments).values([
        { orgId, courseId, userId: teacherId, courseRole: 'teacher' },
        { orgId, courseId, userId: studentId, courseRole: 'student' },
        { orgId, courseId, userId: student2Id, courseRole: 'student' },
      ]);
      await tx.insert(assignments).values({
        id: assignmentId,
        orgId,
        teacherId,
        title: '探究報告',
        description: '上傳報告',
        submissionMode: 'individual',
      });
      await tx.insert(assignmentDistributions).values({
        id: distId,
        orgId,
        assignmentId,
        courseId,
        dueAt: new Date(Date.now() + 86400000),
      });
      const subImage = randomUUID();
      const subVirus = randomUUID();
      await tx.insert(assignmentGroups).values({
        id: groupId,
        orgId,
        distributionId: distId,
        groupName: '第一組',
      });
      await tx.insert(submissions).values([
        { id: subImage, orgId, distributionId: distId, studentId, status: 'submitted' },
        { id: subVirus, orgId, distributionId: distId, studentId: student2Id, status: 'submitted' },
        { id: returnedSubmissionId, orgId, distributionId: distId, studentId: returnedStudentId, status: 'returned', returnReason: '請補上結論' },
        { id: groupSubmissionId, orgId, distributionId: distId, groupId, status: 'submitted' },
      ]);
      const jpeg = await sharp({
        create: { width: 80, height: 60, channels: 3, background: { r: 240, g: 240, b: 240 } },
      })
        .jpeg()
        .withMetadata({ exif: { IFD0: { Copyright: 'worker-secret' } } })
        .toBuffer();
      const virus = Buffer.from('eicar-test-signature');
      objects.set('quarantine/assignments/img', jpeg);
      objects.set('quarantine/assignments/virus', virus);
      await tx.insert(submissionVersions).values([
        {
          id: imageVersionId,
          orgId,
          submissionId: subImage,
          versionNo: 1,
          uploadedBy: studentId,
          fileName: 'photo.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: jpeg.byteLength,
          originalKey: 'quarantine/assignments/img',
          scanStatus: 'pending',
        },
        {
          id: virusVersionId,
          orgId,
          submissionId: subVirus,
          versionNo: 1,
          uploadedBy: student2Id,
          fileName: 'bad.txt',
          mimeType: 'text/plain',
          fileSizeBytes: virus.byteLength,
          originalKey: 'quarantine/assignments/virus',
          scanStatus: 'pending',
        },
        {
          id: missingVersionId,
          orgId,
          submissionId: subVirus,
          versionNo: 2,
          uploadedBy: student2Id,
          fileName: 'missing.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 100,
          originalKey: 'quarantine/assignments/missing',
          scanStatus: 'pending',
        },
      ]);
      // 退回訂正後重交版本 2
      await tx.insert(submissionVersions).values({
        id: returnedVersionId,
        orgId,
        submissionId: returnedSubmissionId,
        versionNo: 1,
        uploadedBy: studentId,
        fileName: 'v1.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 100,
        originalKey: null,
        s3Key: `assignments/${orgId}/old`,
        scanStatus: 'ready',
        contentSha256: 'oldhash',
        rotationDeg: 90,
        annotations: [{ id: 'pin-old', xPct: 10, yPct: 20, text: '舊版紅圈' }],
      });
      await tx.insert(submissionVersions).values({
        id: returnedVersion2Id,
        orgId,
        submissionId: returnedSubmissionId,
        versionNo: 2,
        uploadedBy: returnedStudentId,
        fileName: 'v2.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 100,
        originalKey: 'quarantine/assignments/returned2',
        scanStatus: 'pending',
      });
      const pdf = Buffer.from('%PDF-1.4\n%test\n');
      objects.set('quarantine/assignments/returned2', pdf);
      await tx.insert(assignmentGroupMembers).values([
        { orgId, groupId, studentId, isRepresentative: true },
        { orgId, groupId, studentId: student2Id, isRepresentative: false },
      ]);
      await tx.insert(submissionVersions).values({
        id: groupVersionId,
        orgId,
        submissionId: groupSubmissionId,
        versionNo: 1,
        uploadedBy: studentId,
        fileName: 'group.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 100,
        originalKey: 'quarantine/assignments/group',
        scanStatus: 'pending',
      });
      objects.set('quarantine/assignments/group', Buffer.from('%PDF-1.4\ngroup'));
      await tx.insert(gradeEntries).values([
        {
          orgId,
          distributionId: distId,
          studentId: returnedStudentId,
          submissionId: returnedSubmissionId,
          gradingStatus: 'draft',
          baseScore: 80,
          finalScore: 80,
          teacherComment: '舊評語',
        },
        {
          orgId,
          distributionId: distId,
          studentId: student2Id,
          submissionId: groupSubmissionId,
          gradingStatus: 'draft',
          baseScore: 70,
          finalScore: 70,
          teacherComment: '舊全組評語',
        },
      ]);
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.delete(organizations).where(eq(organizations.id, orgId));
    }).catch(() => undefined);
    await pool.end();
  });

  it('乾淨圖片去 EXIF、計算 SHA-256 並刪除 original_key', async () => {
    const result = await processSubmissionVersion(db, store, { orgId, versionId: imageVersionId }, scanner);
    expect(result).toBe('ready');
    const s3Key = `assignments/${orgId}/${imageVersionId}`;
    expect(putKeys).toContain(s3Key);
    const processed = objects.get(s3Key)!;
    const metadata = await sharp(Buffer.from(processed)).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(deletedKeys).toContain('quarantine/assignments/img');
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(submissionVersions).where(eq(submissionVersions.id, imageVersionId)),
    );
    expect(rows[0]?.scanStatus).toBe('ready');
    expect(rows[0]?.exifStripped).toBe(true);
    expect(rows[0]?.originalKey).toBeNull();
    expect(rows[0]?.s3Key).toBe(s3Key);
    expect(rows[0]?.contentSha256).toBe(createHash('sha256').update(processed).digest('hex'));
  });

  it('惡意檔案 quarantine 並刪除原始物件', async () => {
    const result = await processSubmissionVersion(db, store, { orgId, versionId: virusVersionId }, scanner);
    expect(result).toBe('quarantined');
    expect(deletedKeys).toContain('quarantine/assignments/virus');
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(submissionVersions).where(eq(submissionVersions.id, virusVersionId)),
    );
    expect(rows[0]?.scanStatus).toBe('quarantined');
    expect(rows[0]?.scanResult).toBe('Eicar-Test-Signature');
    expect(rows[0]?.originalKey).toBeNull();
  });

  it('物件不存在時標記 failed 並拋出錯誤', async () => {
    await expect(
      processSubmissionVersion(db, store, { orgId, versionId: missingVersionId }, scanner),
    ).rejects.toThrow();
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(submissionVersions).where(eq(submissionVersions.id, missingVersionId)),
    );
    expect(rows[0]?.scanStatus).toBe('failed');
    expect(rows[0]?.scanResult).toContain('NoSuchKey');
  });

  it('退回訂正重交掃描 ready 後自動切回 submitted 並保留原 isLate、將未發布成績重置為 ungraded', async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(submissions)
        .set({ isLate: true })
        .where(eq(submissions.id, returnedSubmissionId));
    });
    const result = await processSubmissionVersion(db, store, { orgId, versionId: returnedVersion2Id }, scanner);
    expect(result).toBe('ready');
    const subRows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(submissions).where(eq(submissions.id, returnedSubmissionId)),
    );
    expect(subRows[0]?.status).toBe('submitted');
    expect(subRows[0]?.currentVersionNo).toBe(2);
    expect(subRows[0]?.returnReason).toBeNull();
    expect(subRows[0]?.returnedAt).toBeNull();
    expect(subRows[0]?.isLate).toBe(true);
    const v1 = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(submissionVersions).where(eq(submissionVersions.id, returnedVersionId)),
    );
    expect(v1[0]?.rotationDeg).toBe(90);
    expect(v1[0]?.annotations).toHaveLength(1);
    const gradeRows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(gradeEntries).where(eq(gradeEntries.distributionId, distId)),
    );
    const returnedGrade = gradeRows.find((row) => row.studentId === subRows[0]?.studentId);
    expect(returnedGrade?.gradingStatus).toBe('ungraded');
    expect(returnedGrade?.finalScore).toBeNull();
  });

  it('分組繳交版本 ready 後保留未發布組員成績（非退回狀態不重置）', async () => {
    const result = await processSubmissionVersion(db, store, { orgId, versionId: groupVersionId }, scanner);
    expect(result).toBe('ready');
    const gradeRows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(gradeEntries).where(eq(gradeEntries.distributionId, distId)),
    );
    const groupGrade = gradeRows.find((row) => row.submissionId === groupSubmissionId);
    expect(groupGrade?.gradingStatus).toBe('draft');
  });
  it('作業參考附件走 ClamAV 掃描、去 EXIF、SHA-256 並更新 attachments JSONB', async () => {
    const cleanAttachmentId = randomUUID();
    const virusAttachmentId = randomUUID();
    const jpeg = await sharp({
      create: { width: 64, height: 48, channels: 3, background: { r: 250, g: 250, b: 250 } },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'attach-secret' } } })
      .toBuffer();
    objects.set('quarantine/assignments/attach-clean', jpeg);
    objects.set('quarantine/assignments/attach-virus', Buffer.from('eicar-attachment'));
    await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      await tx
        .update(assignments)
        .set({
          attachments: [
            {
              attachmentId: cleanAttachmentId,
              name: 'guide.jpg',
              mimeType: 'image/jpeg',
              originalKey: 'quarantine/assignments/attach-clean',
              scanStatus: 'pending',
              sizeBytes: jpeg.byteLength,
            },
            {
              attachmentId: virusAttachmentId,
              name: 'bad.txt',
              mimeType: 'text/plain',
              originalKey: 'quarantine/assignments/attach-virus',
              scanStatus: 'pending',
              sizeBytes: 16,
            },
          ],
        })
        .where(eq(assignments.id, assignmentId));
    });
    const cleanResult = await processAssignmentAttachment(
      db,
      store,
      { orgId, assignmentId, attachmentId: cleanAttachmentId },
      scanner,
    );
    expect(cleanResult).toBe('ready');
    const virusResult = await processAssignmentAttachment(
      db,
      store,
      { orgId, assignmentId, attachmentId: virusAttachmentId },
      scanner,
    );
    expect(virusResult).toBe('quarantined');
    expect(deletedKeys).toContain('quarantine/assignments/attach-clean');
    expect(deletedKeys).toContain('quarantine/assignments/attach-virus');
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(assignments).where(eq(assignments.id, assignmentId)),
    );
    const attachments = rows[0]!.attachments as Array<Record<string, unknown>>;
    const clean = attachments.find((item) => item.attachmentId === cleanAttachmentId)!;
    const virus = attachments.find((item) => item.attachmentId === virusAttachmentId)!;
    expect(clean.scanStatus).toBe('ready');
    expect(clean.exifStripped).toBe(true);
    expect(clean.originalKey).toBeNull();
    expect(clean.s3Key).toBe(`assignments/attachments/${orgId}/${cleanAttachmentId}`);
    expect(typeof clean.contentSha256).toBe('string');
    expect(virus.scanStatus).toBe('quarantined');
    expect(virus.originalKey).toBeNull();
  });

  it('P1-1 同時處理多個附件時 JSONB 更新不遺失', async () => {
    const firstId = randomUUID();
    const secondId = randomUUID();
    const firstBytes = Buffer.from('%PDF-1.4\nfirst');
    const secondBytes = Buffer.from('%PDF-1.4\nsecond');
    objects.set('quarantine/assignments/multi-first', firstBytes);
    objects.set('quarantine/assignments/multi-second', secondBytes);
    await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      await tx
        .update(assignments)
        .set({
          attachments: [
            {
              attachmentId: firstId,
              name: 'first.pdf',
              mimeType: 'application/pdf',
              originalKey: 'quarantine/assignments/multi-first',
              scanStatus: 'pending',
              sizeBytes: firstBytes.byteLength,
            },
            {
              attachmentId: secondId,
              name: 'second.pdf',
              mimeType: 'application/pdf',
              originalKey: 'quarantine/assignments/multi-second',
              scanStatus: 'pending',
              sizeBytes: secondBytes.byteLength,
            },
          ],
        })
        .where(eq(assignments.id, assignmentId));
    });
    const [firstResult, secondResult] = await Promise.all([
      processAssignmentAttachment(
        db,
        store,
        { orgId, assignmentId, attachmentId: firstId },
        scanner,
      ),
      processAssignmentAttachment(
        db,
        store,
        { orgId, assignmentId, attachmentId: secondId },
        scanner,
      ),
    ]);
    expect(firstResult).toBe('ready');
    expect(secondResult).toBe('ready');
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(assignments).where(eq(assignments.id, assignmentId)),
    );
    const attachments = rows[0]!.attachments as Array<Record<string, unknown>>;
    const first = attachments.find((item) => item.attachmentId === firstId)!;
    const second = attachments.find((item) => item.attachmentId === secondId)!;
    expect(first.scanStatus).toBe('ready');
    expect(second.scanStatus).toBe('ready');
    expect(first.originalKey).toBeNull();
    expect(second.originalKey).toBeNull();
  });

});
