import { createHash } from 'node:crypto';
import { and, eq, inArray, ne } from 'drizzle-orm';
import {
  errorNotebookEntries,
  errorNotebookPrintExports,
  selfDirectedExports,
  selfDirectedLogs,
  selfDirectedPlanRevisions,
  selfDirectedPlans,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { processMediaBuffer } from './media.js';
import { buildPdf, paginateLines } from './pdf.js';
import { createAllowAllScanner, type MediaScanner } from './scanner.js';
import type { MediaObjectStore } from './processor.js';

export type LearningBlockPhotoScope = 'self-directed' | 'error-notebook';

export async function processLearningBlockPhoto(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; scope: LearningBlockPhotoScope; recordId: string },
  scanner: MediaScanner = createAllowAllScanner(),
): Promise<'ready' | 'quarantined' | 'failed'> {
  let markedReady = false;
  try {
    const row = await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      const table = input.scope === 'self-directed' ? selfDirectedLogs : errorNotebookEntries;
      const rows = await tx
        .select()
        .from(table)
        .where(and(eq(table.id, input.recordId), eq(table.orgId, input.orgId)))
        .for('update');
      const found = rows[0];
      if (!found) throw new Error('找不到學習紀錄');
      if (found.scanStatus === 'deleted') return null;
      await tx
        .update(table)
        .set({ scanStatus: 'scanning' })
        .where(and(eq(table.id, input.recordId), ne(table.scanStatus, 'deleted')));
      return found;
    });
    if (!row || !row.originalKey) return 'failed';
    const original = Buffer.from(await store.getObject(row.originalKey));
    const scan = await scanner.scan(original);
    if (!scan.clean) {
      await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
        const table = input.scope === 'self-directed' ? selfDirectedLogs : errorNotebookEntries;
        await tx
          .update(table)
          .set({
            scanStatus: 'quarantined',
            scannedAt: new Date(),
            originalKey: null,
          })
          .where(eq(table.id, input.recordId));
      });
      await store.deleteObject(row.originalKey).catch(() => undefined);
      return 'quarantined';
    }
    const processed = await processMediaBuffer(original, row.mimeType ?? 'application/octet-stream');
    const contentSha256 = createHash('sha256').update(processed.buffer).digest('hex');
    const s3Key = `learning-blocks/${input.orgId}/${input.scope}/${input.recordId}`;
    await store.putObject({
      key: s3Key,
      body: processed.buffer,
      contentType: processed.mimeType,
    });
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      const table = input.scope === 'self-directed' ? selfDirectedLogs : errorNotebookEntries;
      await tx
        .update(table)
        .set({
          scanStatus: 'ready',
          s3Key,
          contentSha256,
          fileSizeBytes: processed.buffer.byteLength,
          mimeType: processed.mimeType,
          exifStripped: processed.exifStripped,
          scannedAt: new Date(),
          originalKey: null,
        })
        .where(eq(table.id, input.recordId));
    });
    markedReady = true;
    await store.deleteObject(row.originalKey).catch(() => undefined);
    return 'ready';
  } catch (error) {
    if (!markedReady) {
      await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
        const table = input.scope === 'self-directed' ? selfDirectedLogs : errorNotebookEntries;
        await tx
          .update(table)
          .set({
            scanStatus: 'failed',
            scannedAt: new Date(),
          })
          .where(and(eq(table.id, input.recordId), ne(table.scanStatus, 'deleted')));
      }).catch(() => undefined);
    }
    throw error;
  }
}

function formatHours(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

const CATEGORY_LABELS: Record<string, string> = {
  coding: '程式實作',
  language: '語言自學',
  science: '自然探究',
  humanities: '人文田野',
  other: '其他',
};

const REVISION_TYPE_LABELS: Record<string, string> = {
  student_revision: '學生期中微調',
  teacher_feedback: '教師指導回饋',
  approval: '計畫核准',
};

const MOOD_STATUS_LABELS: Record<string, string> = {
  smooth: '進行順利',
  stuck: '卡關求助',
  adjust: '微調方向',
};

function pdfLabel(labels: Record<string, string>, value: string, fallback: string): string {
  return labels[value] ?? fallback;
}

export async function processSelfDirectedExport(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; exportId: string },
): Promise<void> {
  try {
    const data = await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      const exportRows = await tx
        .select()
        .from(selfDirectedExports)
        .where(and(eq(selfDirectedExports.id, input.exportId), eq(selfDirectedExports.orgId, input.orgId)))
        .for('update');
      const exportRow = exportRows[0];
      if (!exportRow) throw new Error('找不到自主學習匯出紀錄');
      await tx
        .update(selfDirectedExports)
        .set({ status: 'processing' })
        .where(eq(selfDirectedExports.id, input.exportId));
      const planRows = await tx
        .select()
        .from(selfDirectedPlans)
        .where(eq(selfDirectedPlans.id, exportRow.planId));
      const plan = planRows[0];
      if (!plan) throw new Error('找不到自主學習計畫');
      const logs = await tx
        .select()
        .from(selfDirectedLogs)
        .where(eq(selfDirectedLogs.planId, plan.id))
        .orderBy(selfDirectedLogs.weekNo);
      const revisions = await tx
        .select()
        .from(selfDirectedPlanRevisions)
        .where(eq(selfDirectedPlanRevisions.planId, plan.id))
        .orderBy(selfDirectedPlanRevisions.createdAt);
      return { exportRow, plan, logs, revisions };
    });
    const { exportRow, plan, logs, revisions } = data;
    const milestones = Array.isArray(plan.milestones) ? plan.milestones : [];
    const planLines: string[] = [
      '學習歷程多元表現報告',
      `計畫名稱：${plan.title}`,
      `學年度學期：${plan.academicTerm}`,
      `類別：${pdfLabel(CATEGORY_LABELS, plan.category, '其他')}`,
      `目標時數：${formatHours(Number(plan.targetHours))} 小時`,
      `學習動機：${plan.motivation || '（未填寫）'}`,
      '',
      '一、18 週階段里程碑',
    ];
    if (milestones.length === 0) {
      planLines.push('（尚未設定階段里程碑）');
    } else {
      milestones.forEach((raw, index) => {
        const item = raw as { title?: string; weeks?: string; hours?: number; description?: string };
        planLines.push(`${index + 1}. ${item.title ?? '階段'}${item.weeks ? `（${item.weeks}）` : ''}${item.hours !== undefined ? ` ${item.hours} 小時` : ''}`);
        if (item.description) planLines.push(`   ${item.description}`);
      });
    }
    if (revisions.length > 0) {
      planLines.push('', '二、期中調整與指導紀錄');
      revisions.forEach((rev) => {
        planLines.push(`・${pdfLabel(REVISION_TYPE_LABELS, rev.revisionType, '其他紀錄')}：${rev.reason}`);
      });
    }
    const logLines: string[] = ['三、每週執行紀錄'];
    if (logs.length === 0) {
      logLines.push('（尚未填寫每週紀錄）');
    } else {
      logs.forEach((log) => {
        const photoNote = log.s3Key ? '（附實作照片）' : '';
        logLines.push(
          `第 ${log.weekNo} 週・${formatHours(Number(log.hoursSpent))} 小時・${pdfLabel(MOOD_STATUS_LABELS, log.moodStatus, '其他狀態')}${photoNote}`,
        );
        logLines.push(`  ${log.summary}`);
      });
    }
    logLines.push('', '四、自我反思', exportRow.reflection || '（未填寫反思）');
    const pdf = buildPdf([...paginateLines(planLines), ...paginateLines(logLines)]);
    const fileSizeBytes = pdf.byteLength;
    const within4mbLimit = fileSizeBytes <= 4 * 1024 * 1024;
    const s3Key = `learning-blocks/${input.orgId}/exports/self-directed/${input.exportId}.pdf`;
    await store.putObject({
      key: s3Key,
      body: pdf,
      contentType: 'application/pdf',
    });
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(selfDirectedExports)
        .set({
          status: 'ready',
          s3Key,
          fileSizeBytes,
          within4mbLimit,
          errorMessage: null,
          completedAt: new Date(),
        })
        .where(eq(selfDirectedExports.id, input.exportId));
    });
  } catch (error) {
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(selfDirectedExports)
        .set({
          status: 'failed',
          errorMessage: error instanceof Error ? error.message : 'unknown',
          completedAt: new Date(),
        })
        .where(eq(selfDirectedExports.id, input.exportId));
    }).catch(() => undefined);
    throw error;
  }
}

export async function processErrorPrintExport(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; exportId: string },
): Promise<void> {
  try {
    const data = await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      const exportRows = await tx
        .select()
        .from(errorNotebookPrintExports)
        .where(
          and(
            eq(errorNotebookPrintExports.id, input.exportId),
            eq(errorNotebookPrintExports.orgId, input.orgId),
          ),
        )
        .for('update');
      const exportRow = exportRows[0];
      if (!exportRow) throw new Error('找不到錯題複習卷匯出紀錄');
      await tx
        .update(errorNotebookPrintExports)
        .set({ status: 'processing' })
        .where(eq(errorNotebookPrintExports.id, input.exportId));
      const ids = Array.isArray(exportRow.entryIds) ? exportRow.entryIds : [];
      const entries = ids.length
        ? await tx
            .select()
            .from(errorNotebookEntries)
            .where(inArray(errorNotebookEntries.id, ids))
            .orderBy(errorNotebookEntries.createdAt)
        : [];
      return { exportRow, entries };
    });
    const { exportRow, entries } = data;
    const questionLines: string[] = [
      '段考錯題衝刺練習卷（題目頁）',
      `範圍：${exportRow.subject ?? '全部科目'}${exportRow.unitName ? `｜${exportRow.unitName}` : ''}`,
      `共 ${entries.length} 題`,
      '',
    ];
    entries.forEach((entry, index) => {
      questionLines.push(`${index + 1}. [${entry.subject}・${entry.unitName}] ${entry.title}`);
      if (entry.questionText) questionLines.push(`   ${entry.questionText}`);
    });
    const solutionLines: string[] = [
      '段考錯題衝刺練習卷（附錄詳解頁）',
      '請於完成題目頁後再翻閱此頁',
      '',
    ];
    entries.forEach((entry, index) => {
      solutionLines.push(`${index + 1}. ${entry.title}`);
      solutionLines.push(`   詳解與筆記：${entry.solutionNote || '（尚未填寫詳解，請回課本核對）'}`);
    });
    const questionPages = paginateLines(questionLines);
    const solutionPages = paginateLines(solutionLines);
    const pdf = buildPdf([...questionPages, ...solutionPages]);
    const fileSizeBytes = pdf.byteLength;
    const s3Key = `learning-blocks/${input.orgId}/exports/error-print/${input.exportId}.pdf`;
    await store.putObject({
      key: s3Key,
      body: pdf,
      contentType: 'application/pdf',
    });
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(errorNotebookPrintExports)
        .set({
          status: 'ready',
          s3Key,
          fileSizeBytes,
          completedAt: new Date(),
        })
        .where(eq(errorNotebookPrintExports.id, input.exportId));
    });
  } catch (error) {
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(errorNotebookPrintExports)
        .set({
          status: 'failed',
          completedAt: new Date(),
        })
        .where(eq(errorNotebookPrintExports.id, input.exportId));
    }).catch(() => undefined);
    throw error;
  }
}
