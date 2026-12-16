import { createHash } from 'node:crypto';
import { and, eq, inArray, ne } from 'drizzle-orm';
import {
  assignmentDistributions,
  assignmentGroupMembers,
  gradeEntries,
  submissions,
  submissionVersions,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { processMediaBuffer } from './media.js';
import { createAllowAllScanner, type MediaScanner } from './scanner.js';
import type { MediaObjectStore } from './processor.js';

export async function processSubmissionVersion(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; versionId: string },
  scanner: MediaScanner = createAllowAllScanner(),
): Promise<'ready' | 'quarantined' | 'failed'> {
  let markedReady = false;
  try {
    const version = await withTenantContext(
      db,
      { orgId: input.orgId, userId: null },
      async (tx) => {
        const rows = await tx
          .select()
          .from(submissionVersions)
          .where(eq(submissionVersions.id, input.versionId));
        const row = rows[0];
        if (!row) throw new Error('找不到繳交版本');
        if (row.scanStatus === 'deleted') return null;
        await tx
          .update(submissionVersions)
          .set({ scanStatus: 'scanning' })
          .where(
            and(
              eq(submissionVersions.id, input.versionId),
              ne(submissionVersions.scanStatus, 'deleted'),
            ),
          );
        return row;
      },
    );
    if (!version || !version.originalKey) return 'failed';

    const original = Buffer.from(await store.getObject(version.originalKey));
    const scan = await scanner.scan(original);
    if (!scan.clean) {
      await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
        await tx
          .update(submissionVersions)
          .set({
            scanStatus: 'quarantined',
            scanResult: scan.reason ?? scan.scanner,
            scannedAt: new Date(),
            originalKey: null,
          })
          .where(eq(submissionVersions.id, input.versionId));
      });
      await store.deleteObject(version.originalKey).catch(() => undefined);
      return 'quarantined';
    }

    let outputBuffer: Uint8Array = original;
    let outputMime = version.mimeType;
    let exifStripped = false;
    if (version.mimeType.startsWith('image/') || version.mimeType === 'application/pdf') {
      const processed = await processMediaBuffer(original, version.mimeType);
      outputBuffer = processed.buffer;
      outputMime = processed.mimeType;
      exifStripped = processed.exifStripped;
    }

    const contentSha256 = createHash('sha256').update(outputBuffer).digest('hex');
    const s3Key = `assignments/${input.orgId}/${input.versionId}`;
    await store.putObject({
      key: s3Key,
      body: outputBuffer,
      contentType: outputMime,
    });

    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(submissionVersions)
        .set({
          scanStatus: 'ready',
          s3Key,
          contentSha256,
          fileSizeBytes: outputBuffer.byteLength,
          mimeType: outputMime,
          exifStripped,
          scanResult: scan.scanner,
          scannedAt: new Date(),
          originalKey: null,
        })
        .where(eq(submissionVersions.id, input.versionId));

      const subRows = await tx
        .select()
        .from(submissions)
        .where(eq(submissions.id, version.submissionId));
      const submission = subRows[0];
      if (!submission) throw new Error('找不到繳交主表');

      const distRows = await tx
        .select()
        .from(assignmentDistributions)
        .where(eq(assignmentDistributions.id, submission.distributionId));
      const distribution = distRows[0];
      if (!distribution) throw new Error('找不到作業派發');

      const now = new Date();
      const wasReturned = submission.status === 'returned';
      const advances =
        version.versionNo > submission.currentVersionNo ||
        (wasReturned && version.versionNo >= submission.currentVersionNo);

      if (advances) {
        await tx
          .update(submissions)
          .set({
            currentVersionNo: Math.max(submission.currentVersionNo, version.versionNo),
            status: wasReturned ? 'submitted' : submission.status,
            returnReason: wasReturned ? null : submission.returnReason,
            returnedAt: wasReturned ? null : submission.returnedAt,
            isLate: wasReturned ? now.getTime() > distribution.dueAt.getTime() : submission.isLate,
            updatedAt: now,
          })
          .where(eq(submissions.id, submission.id));
      }

      if (wasReturned && advances) {
        let studentIds: string[] = [];
        if (submission.studentId) {
          studentIds = [submission.studentId];
        } else if (submission.groupId) {
          const members = await tx
            .select({ studentId: assignmentGroupMembers.studentId })
            .from(assignmentGroupMembers)
            .where(eq(assignmentGroupMembers.groupId, submission.groupId));
          studentIds = members.map((member) => member.studentId);
        }
        if (studentIds.length > 0) {
          await tx
            .update(gradeEntries)
            .set({
              gradingStatus: 'ungraded',
              submissionId: submission.id,
              rubricSelections: {},
              baseScore: null,
              individualAdjustment: 0,
              finalScore: null,
              teacherComment: '',
              aiPregradeDraft: null,
              gradedBy: null,
              gradedAt: null,
              updatedAt: now,
            })
            .where(
              and(
                eq(gradeEntries.distributionId, submission.distributionId),
                inArray(gradeEntries.studentId, studentIds),
                ne(gradeEntries.gradingStatus, 'published'),
              ),
            );
        }
      }
    });
    markedReady = true;
    await store.deleteObject(version.originalKey).catch(() => undefined);
    return 'ready';
  } catch (error) {
    if (!markedReady) {
      await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
        await tx
          .update(submissionVersions)
          .set({
            scanStatus: 'failed',
            scanResult: error instanceof Error ? error.message : 'unknown',
            scannedAt: new Date(),
          })
          .where(
            and(
              eq(submissionVersions.id, input.versionId),
              ne(submissionVersions.scanStatus, 'deleted'),
            ),
          );
      }).catch(() => undefined);
    }
    throw error;
  }
}
