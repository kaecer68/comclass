import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import {
  aiArtifactExports,
  aiArtifacts,
  lessons,
  mediaAssets,
  sessions,
  users,
  withTenantContext,
  type Database,
} from '@comclass/db';
import {
  MoeSummaryExportSchema,
  ParentReportContentSchema,
  PortfolioDraftContentSchema,
  RubricAssessmentContentSchema,
  type TransparencyMetrics,
} from '@comclass/contracts';
import { runCommand } from './import.js';
import type { MediaObjectStore } from './processor.js';

export interface ArtifactExportDeps {
  db: Database;
  store: MediaObjectStore;
  convertHtmlToPdf?: (html: string) => Promise<Buffer>;
  now?: () => Date;
}

interface ExportWork {
  title: string;
  excerpt: string;
  kind: string;
  assetId: string | null;
}

interface ExportMakeup {
  title: string;
  status: string;
  watchedSeconds: number;
  requiredSeconds: number;
}

interface ExportModel {
  artifactType: string;
  title: string;
  lessonTitle: string;
  subject: string;
  gradeBand: string;
  studentDisplayName: string;
  periodLabel: string;
  summary: string;
  inquiryTopics: string[];
  curriculumCodes: string[];
  works: ExportWork[];
  reflectionExcerpts: string[];
  makeup: ExportMakeup[];
  growthHighlights: string[];
  transparency: TransparencyMetrics | null;
  rubricCriteria: Array<{
    code: string | null;
    label: string;
    evidence: string;
    descriptiveLevel: string;
  }>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildExportModel(input: {
  artifactType: string;
  content: Record<string, unknown>;
  transparencyHidden: boolean;
  transparencyJson: unknown;
  lessonTitle: string;
  subject: string;
  gradeBand: string;
  studentDisplayName: string;
  periodLabel: string;
}): ExportModel {
  const base = {
    artifactType: input.artifactType,
    lessonTitle: input.lessonTitle,
    subject: input.subject,
    gradeBand: input.gradeBand,
    studentDisplayName: input.studentDisplayName,
    periodLabel: input.periodLabel,
    inquiryTopics: [] as string[],
    curriculumCodes: [] as string[],
    works: [] as ExportWork[],
    reflectionExcerpts: [] as string[],
    makeup: [] as ExportMakeup[],
    growthHighlights: [] as string[],
    transparency: null as TransparencyMetrics | null,
    rubricCriteria: [],
  };
  if (input.artifactType === 'portfolio_draft') {
    const parsed = PortfolioDraftContentSchema.safeParse(input.content);
    if (parsed.success) {
      const data = parsed.data;
      return {
        ...base,
        title: data.title,
        summary: data.summary,
        inquiryTopics: data.inquiryTopics,
        curriculumCodes: data.curriculumCodes,
        works: [
          ...data.representativeWorks.map((work) => ({
            title: work.title,
            excerpt: work.excerpt,
            kind: work.kind,
            assetId: work.assetId ?? null,
          })),
          ...data.sharedClassWorks.map((work) => ({
            title: work.title,
            excerpt: work.caption ?? '課堂共用作品',
            kind: work.kind,
            assetId: work.assetId,
          })),
        ],
        reflectionExcerpts: data.reflectionExcerpts,
        makeup: data.makeupCompletion.map((item) => ({
          title: item.title,
          status: item.status,
          watchedSeconds: item.watchedSeconds,
          requiredSeconds: item.requiredSeconds,
        })),
      };
    }
  }
  if (input.artifactType === 'rubric_assessment') {
    const parsed = RubricAssessmentContentSchema.safeParse(input.content);
    if (parsed.success) {
      const data = parsed.data;
      return {
        ...base,
        title: `${input.lessonTitle} 規準評量`,
        summary: data.summary,
        rubricCriteria: data.criteria.map((item) => ({
          code: item.code ?? null,
          label: item.label,
          evidence: item.evidence,
          descriptiveLevel: item.descriptiveLevel,
        })),
      };
    }
  }
  if (input.artifactType === 'parent_report') {
    const parsed = ParentReportContentSchema.safeParse(input.content);
    if (parsed.success) {
      const data = parsed.data;
      const transparency = input.transparencyHidden
        ? null
        : data.transparency ?? null;
      return {
        ...base,
        title: `${input.lessonTitle} 家長報告`,
        periodLabel: data.periodLabel,
        summary: data.weekTheme,
        inquiryTopics: data.inquiryTopics,
        works: data.representativeWorks.map((work) => ({
          title: work.title,
          excerpt: work.excerpt,
          kind: work.kind,
          assetId: work.assetId ?? null,
        })),
        growthHighlights: data.growthHighlights,
        transparency,
      };
    }
  }
  return {
    ...base,
    title: `${input.lessonTitle} 學習歷程`,
    summary: '完成本堂課學習活動。',
  };
}

function renderMarkdown(model: ExportModel): string {
  const lines: string[] = [];
  lines.push(`# ${model.title}`);
  lines.push('');
  lines.push(`- 學生：${model.studentDisplayName}`);
  lines.push(`- 課程：${model.lessonTitle}（${model.subject}／${model.gradeBand}）`);
  lines.push(`- 期間：${model.periodLabel}`);
  if (model.curriculumCodes.length > 0) {
    lines.push(`- 課綱碼：${model.curriculumCodes.join('、')}`);
  }
  lines.push('');
  lines.push('## 摘要');
  lines.push(model.summary);
  lines.push('');
  if (model.inquiryTopics.length > 0) {
    lines.push('## 探究主題');
    for (const topic of model.inquiryTopics) lines.push(`- ${topic}`);
    lines.push('');
  }
  if (model.works.length > 0) {
    lines.push('## 代表作品');
    for (const work of model.works) {
      lines.push(`- 【${work.kind}】${work.title}：${work.excerpt}`);
    }
    lines.push('');
  }
  if (model.reflectionExcerpts.length > 0) {
    lines.push('## 反思摘錄');
    for (const excerpt of model.reflectionExcerpts) lines.push(`- ${excerpt}`);
    lines.push('');
  }
  if (model.rubricCriteria.length > 0) {
    lines.push('## 規準觀察');
    for (const criterion of model.rubricCriteria) {
      lines.push(
        `- ${criterion.label}（${criterion.descriptiveLevel}）：${criterion.evidence}` +
          (criterion.code ? `（${criterion.code}）` : ''),
      );
    }
    lines.push('');
  }
  if (model.makeup.length > 0) {
    lines.push('## 補課完成度');
    for (const item of model.makeup) {
      lines.push(
        `- ${item.title}：${item.status}（${item.watchedSeconds}／${item.requiredSeconds} 秒）`,
      );
    }
    lines.push('');
  }
  if (model.growthHighlights.length > 0) {
    lines.push('## 成長亮點');
    for (const item of model.growthHighlights) lines.push(`- ${item}`);
    lines.push('');
  }
  if (model.transparency) {
    lines.push('## AI 協作透明度');
    lines.push(`- 對話次數：${model.transparency.aiDialogueCount} 次`);
    lines.push(`- 引導次數：${model.transparency.guidedCount} 次`);
    lines.push(`- 自主修改次數：${model.transparency.selfRevisionCount} 次`);
    lines.push(`- 說明：${model.transparency.explanations.dialogue}${model.transparency.explanations.guided}${model.transparency.explanations.revision}`);
    lines.push('');
  }
  return lines.join('\n');
}

function renderHtml(model: ExportModel): string {
  const list = (items: string[]) =>
    items.length > 0
      ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
      : '';
  const sections: string[] = [];
  sections.push(`<h1>${escapeHtml(model.title)}</h1>`);
  sections.push(
    `<p>學生：${escapeHtml(model.studentDisplayName)}<br/>課程：${escapeHtml(model.lessonTitle)}（${escapeHtml(model.subject)}／${escapeHtml(model.gradeBand)}）<br/>期間：${escapeHtml(model.periodLabel)}</p>`,
  );
  sections.push(`<h2>摘要</h2><p>${escapeHtml(model.summary)}</p>`);
  if (model.inquiryTopics.length > 0) {
    sections.push(`<h2>探究主題</h2>${list(model.inquiryTopics)}`);
  }
  if (model.works.length > 0) {
    sections.push(
      `<h2>代表作品</h2><ul>${model.works
        .map(
          (work) =>
            `<li>【${escapeHtml(work.kind)}】${escapeHtml(work.title)}：${escapeHtml(work.excerpt)}</li>`,
        )
        .join('')}</ul>`,
    );
  }
  if (model.reflectionExcerpts.length > 0) {
    sections.push(`<h2>反思摘錄</h2>${list(model.reflectionExcerpts)}`);
  }
  if (model.rubricCriteria.length > 0) {
    sections.push(
      `<h2>規準觀察</h2><ul>${model.rubricCriteria
        .map(
          (criterion) =>
            `<li>${escapeHtml(criterion.label)}（${escapeHtml(criterion.descriptiveLevel)}）：${escapeHtml(criterion.evidence)}</li>`,
        )
        .join('')}</ul>`,
    );
  }
  if (model.makeup.length > 0) {
    sections.push(
      `<h2>補課完成度</h2><ul>${model.makeup
        .map(
          (item) =>
            `<li>${escapeHtml(item.title)}：${escapeHtml(item.status)}（${item.watchedSeconds}／${item.requiredSeconds} 秒）</li>`,
        )
        .join('')}</ul>`,
    );
  }
  if (model.growthHighlights.length > 0) {
    sections.push(`<h2>成長亮點</h2>${list(model.growthHighlights)}`);
  }
  if (model.transparency) {
    sections.push(
      `<h2>AI 協作透明度</h2><ul><li>對話次數：${model.transparency.aiDialogueCount} 次</li><li>引導次數：${model.transparency.guidedCount} 次</li><li>自主修改次數：${model.transparency.selfRevisionCount} 次</li><li>${escapeHtml(model.transparency.explanations.dialogue)}${escapeHtml(model.transparency.explanations.guided)}${escapeHtml(model.transparency.explanations.revision)}</li></ul>`,
    );
  }
  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><style>body{font-family:"Noto Sans CJK TC","Noto Sans CJK",sans-serif;font-size:12pt;line-height:1.6;color:#111;}h1{font-size:18pt;}h2{font-size:14pt;margin-top:16pt;}</style></head><body>${sections.join('\n')}</body></html>`;
}

async function defaultHtmlToPdf(html: string): Promise<Buffer> {
  const workDir = join(
    tmpdir(),
    `artifact-export-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await mkdir(workDir, { recursive: true });
  try {
    const htmlPath = join(workDir, 'artifact.html');
    await writeFile(htmlPath, html, 'utf-8');
    if (!existsSync('/usr/bin/soffice')) {
      throw new Error('環境缺少 LibreOffice（soffice）');
    }
    const result = await runCommand(
      '/usr/bin/soffice',
      [
        '--headless',
        '--norestore',
        `-env:UserInstallation=file://${workDir}/profile`,
        '--convert-to',
        'pdf',
        htmlPath,
        '--outdir',
        workDir,
      ],
      60_000,
    );
    if (result.code !== 0) throw new Error(`LibreOffice 轉檔失敗：${result.stderr}`);
    return await readFile(join(workDir, 'artifact.pdf'));
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

function extensionFor(format: string): string {
  if (format === 'markdown') return 'md';
  if (format === 'pdf') return 'pdf';
  return 'zip';
}

function contentTypeFor(format: string): string {
  if (format === 'markdown') return 'text/markdown; charset=utf-8';
  if (format === 'pdf') return 'application/pdf';
  return 'application/zip';
}

/** 處理單一 ai_artifact_exports 匯出工作（由 comclass-artifacts queue 呼叫）。 */
export async function runArtifactExport(
  deps: ArtifactExportDeps,
  input: { orgId: string; exportId: string },
): Promise<void> {
  const { orgId, exportId } = input;
  const now = deps.now ?? (() => new Date());
  const convertHtml = deps.convertHtmlToPdf ?? defaultHtmlToPdf;

  const loaded = await withTenantContext(deps.db, { orgId, userId: null }, async (tx) => {
    const expRows = await tx
      .select()
      .from(aiArtifactExports)
      .where(eq(aiArtifactExports.id, exportId))
      .limit(1);
    const exp = expRows[0];
    if (!exp) throw new Error('找不到匯出紀錄');
    if (exp.status === 'ready') {
      return { alreadyReady: true as const };
    }
    await tx
      .update(aiArtifactExports)
      .set({ status: 'processing', updatedAt: now() })
      .where(eq(aiArtifactExports.id, exportId));

    const artifactRows = await tx
      .select()
      .from(aiArtifacts)
      .where(eq(aiArtifacts.id, exp.artifactId))
      .limit(1);
    const artifact = artifactRows[0];
    if (!artifact) throw new Error('找不到學習歷程');
    const sessionRows = await tx
      .select()
      .from(sessions)
      .where(eq(sessions.id, artifact.sessionId))
      .limit(1);
    const session = sessionRows[0];
    if (!session) throw new Error('找不到課堂');
    const lessonRows = await tx
      .select()
      .from(lessons)
      .where(eq(lessons.id, session.lessonId))
      .limit(1);
    const lesson = lessonRows[0];
    const userRows = await tx
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, artifact.studentUserId))
      .limit(1);
    const periodLabel = `${(session.endedAt ?? now()).toISOString().slice(0, 10)} 課堂`;
    const model = buildExportModel({
      artifactType: artifact.artifactType,
      content: artifact.contentJson,
      transparencyHidden: artifact.transparencyHidden,
      transparencyJson: artifact.transparencyJson,
      lessonTitle: lesson?.title ?? '課堂',
      subject: lesson?.subject ?? '課程',
      gradeBand: lesson?.gradeBand ?? '',
      studentDisplayName: userRows[0]?.displayName ?? '學生',
      periodLabel,
    });

    const assetIds = [
      ...new Set(
        model.works.map((work) => work.assetId).filter((id): id is string => Boolean(id)),
      ),
    ];
    const assets =
      assetIds.length > 0
        ? await tx
            .select()
            .from(mediaAssets)
            .where(inArray(mediaAssets.id, assetIds))
        : [];

    return {
      alreadyReady: false as const,
      exportRow: exp,
      artifact,
      model,
      assets: assets.map((asset) => ({
        id: asset.id,
        s3Key: asset.s3Key,
        mimeType: asset.mimeType,
      })),
    };
  });

  if (loaded.alreadyReady) return;

  try {
    let body: Uint8Array;
    if (loaded.exportRow.format === 'markdown') {
      body = strToU8(renderMarkdown(loaded.model));
    } else if (loaded.exportRow.format === 'pdf') {
      const pdf = await convertHtml(renderHtml(loaded.model));
      body = new Uint8Array(pdf);
    } else if (loaded.exportRow.format === 'image_pack') {
      const entries: Record<string, Uint8Array> = {};
      const manifestItems: Array<Record<string, unknown>> = [];
      const assetMap = new Map(loaded.assets.map((asset) => [asset.id, asset]));
      let index = 0;
      for (const work of loaded.model.works) {
        if (!work.assetId) continue;
        const asset = assetMap.get(work.assetId);
        if (!asset || !asset.s3Key) continue;
        if (asset.mimeType.startsWith('image/')) {
          const raw = await deps.store.getObject(asset.s3Key);
          const png = await sharp(Buffer.from(raw)).png().toBuffer();
          const file = `works/${String(index).padStart(2, '0')}-${asset.id}.png`;
          entries[file] = new Uint8Array(png);
          manifestItems.push({ title: work.title, kind: work.kind, assetId: asset.id, file });
          index += 1;
        } else {
          manifestItems.push({
            title: work.title,
            kind: work.kind,
            assetId: asset.id,
            note: `非圖片素材（${asset.mimeType}）未納入圖片包`,
          });
        }
      }
      entries['manifest.json'] = strToU8(
        JSON.stringify(
          {
            version: 1,
            artifactId: loaded.artifact.id,
            generatedAt: now().toISOString(),
            items: manifestItems,
          },
          null,
          2,
        ),
      );
      body = zipSync(entries);
    } else {
      // moe_summary：摘要 JSON ＋ PDF 同捆 ZIP（v0 草案）
      const moe = MoeSummaryExportSchema.parse({
        version: 'moe-summary-v0',
        generatedAt: now().toISOString(),
        basicInfo: {
          displayName: loaded.model.studentDisplayName,
          gradeBand: loaded.model.gradeBand,
        },
        courseLearningOutcomes: [
          {
            title: loaded.model.lessonTitle,
            summary: loaded.model.summary,
            curriculumCodes: loaded.model.curriculumCodes,
          },
        ],
        diversePerformance: loaded.model.works.map((work) => ({
          title: work.title,
          excerpt: work.excerpt,
          kind: work.kind,
        })),
        reflections: loaded.model.reflectionExcerpts,
      });
      const pdf = await convertHtml(renderHtml(loaded.model));
      body = zipSync({
        'summary.json': strToU8(JSON.stringify(moe, null, 2)),
        'summary.pdf': new Uint8Array(pdf),
      });
    }

    const format = loaded.exportRow.format;
    const key = `artifacts/${orgId}/${loaded.artifact.id}/${loaded.exportRow.id}.${extensionFor(format)}`;
    await deps.store.putObject({
      key,
      body,
      contentType: contentTypeFor(format),
    });
    const sha256 = createHash('sha256').update(Buffer.from(body)).digest('hex');
    await withTenantContext(deps.db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(aiArtifactExports)
        .set({
          status: 'ready',
          s3Key: key,
          sha256,
          sizeBytes: body.length,
          error: null,
          updatedAt: now(),
        })
        .where(eq(aiArtifactExports.id, exportId));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '匯出失敗';
    await withTenantContext(deps.db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(aiArtifactExports)
        .set({ status: 'failed', error: message.slice(0, 300), updatedAt: now() })
        .where(eq(aiArtifactExports.id, exportId));
    });
    throw error;
  }
}
