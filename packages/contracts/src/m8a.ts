import { z } from 'zod';

/** M8A 學習歷程草稿、AI 規準評量與家長白話報告的共用契約。 */

export const AiArtifactTypeSchema = z.enum([
  'portfolio_draft',
  'rubric_assessment',
  'parent_report',
]);
export type AiArtifactType = z.infer<typeof AiArtifactTypeSchema>;

export const AiArtifactStatusSchema = z.enum(['draft', 'teacher_approved', 'published']);
export type AiArtifactStatus = z.infer<typeof AiArtifactStatusSchema>;

export const AiArtifactGenerationModeSchema = z.enum(['ai', 'template_fallback']);
export type AiArtifactGenerationMode = z.infer<typeof AiArtifactGenerationModeSchema>;

/** 家長端與 AI 產出描述禁止出現的評價性詞彙（描述性事實才可用）。 */
export const EVALUATIVE_TERMS = [
  '依賴',
  '沉迷',
  '成癮',
  '偷懶',
  '不用功',
  '優秀',
  '糟糕',
  '排名',
  '倒數',
  '落後',
  '笨',
  '懶惰',
] as const;

/** 回傳命中的第一個評價性詞彙；沒有則回 null。 */
export function findEvaluativeTerm(text: string): string | null {
  for (const term of EVALUATIVE_TERMS) {
    if (text.includes(term)) return term;
  }
  return null;
}

function generatedTextRefine(text: string, ctx: z.RefinementCtx, field: string): void {
  const hit = findEvaluativeTerm(text);
  if (hit) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `AI 產出欄位 ${field} 含評價性詞彙：${hit}`,
    });
  }
}

export const TransparencyMetricsSchema = z
  .object({
    policyVersion: z.string().min(1),
    aiDialogueCount: z.number().int().nonnegative(),
    guidedCount: z.number().int().nonnegative(),
    selfRevisionCount: z.number().int().nonnegative(),
    explanations: z.object({
      dialogue: z.string().min(1),
      guided: z.string().min(1),
      revision: z.string().min(1),
    }),
  })
  .superRefine((value, ctx) => {
    generatedTextRefine(value.explanations.dialogue, ctx, 'explanations.dialogue');
    generatedTextRefine(value.explanations.guided, ctx, 'explanations.guided');
    generatedTextRefine(value.explanations.revision, ctx, 'explanations.revision');
  });
export type TransparencyMetrics = z.infer<typeof TransparencyMetricsSchema>;

export const PortfolioRepresentativeWorkSchema = z.object({
  kind: z.enum(['quiz', 'reflection', 'field_asset']),
  blockId: z.string().nullable().optional(),
  title: z.string().min(1),
  excerpt: z.string(),
  assetId: z.string().uuid().nullable().optional(),
});
export type PortfolioRepresentativeWork = z.infer<typeof PortfolioRepresentativeWorkSchema>;

/** 班級共用白板匯出（課堂共用作品，不歸屬個人）。 */
export const SharedClassWorkSchema = z.object({
  kind: z.literal('whiteboard_export'),
  assetId: z.string().uuid(),
  title: z.string().min(1),
  caption: z.string().nullable().optional(),
});
export type SharedClassWork = z.infer<typeof SharedClassWorkSchema>;

export const PortfolioMakeupCompletionSchema = z.object({
  recordingId: z.string().uuid(),
  title: z.string().min(1),
  status: z.enum(['assigned', 'watched', 'completed']),
  watchedSeconds: z.number().int().nonnegative(),
  requiredSeconds: z.number().int().nonnegative(),
  completedAt: z.string().nullable(),
});
export type PortfolioMakeupCompletion = z.infer<typeof PortfolioMakeupCompletionSchema>;

export const PortfolioDraftContentSchema = z
  .object({
    version: z.literal(1).default(1),
    title: z.string().min(1),
    lessonTitle: z.string().min(1),
    subject: z.string(),
    gradeBand: z.string(),
    curriculumCodes: z.array(z.string()),
    summary: z.string(),
    inquiryTopics: z.array(z.string()),
    representativeWorks: z.array(PortfolioRepresentativeWorkSchema),
    sharedClassWorks: z.array(SharedClassWorkSchema).default([]),
    reflectionExcerpts: z.array(z.string()),
    makeupCompletion: z.array(PortfolioMakeupCompletionSchema),
  })
  .superRefine((value, ctx) => {
    generatedTextRefine(value.summary, ctx, 'summary');
    value.inquiryTopics.forEach((item, index) =>
      generatedTextRefine(item, ctx, `inquiryTopics.${index}`),
    );
  });
export type PortfolioDraftContent = z.infer<typeof PortfolioDraftContentSchema>;

export const RubricAssessmentCriterionSchema = z.object({
  code: z.string().nullable(),
  label: z.string().min(1),
  evidence: z.string().min(1),
  descriptiveLevel: z.enum(['emerging', 'developing', 'proficient']),
});
export type RubricAssessmentCriterion = z.infer<typeof RubricAssessmentCriterionSchema>;

export const RubricAssessmentContentSchema = z
  .object({
    version: z.literal(1).default(1),
    criteria: z.array(RubricAssessmentCriterionSchema),
    summary: z.string(),
  })
  .superRefine((value, ctx) => {
    generatedTextRefine(value.summary, ctx, 'summary');
    value.criteria.forEach((item, index) => {
      generatedTextRefine(item.label, ctx, `criteria.${index}.label`);
      generatedTextRefine(item.evidence, ctx, `criteria.${index}.evidence`);
    });
  });
export type RubricAssessmentContent = z.infer<typeof RubricAssessmentContentSchema>;

export const ParentReportWorkSchema = z.object({
  kind: z.enum(['quiz', 'reflection', 'field_asset', 'whiteboard_export']),
  title: z.string().min(1),
  excerpt: z.string(),
  assetId: z.string().uuid().nullable().optional(),
});
export type ParentReportWork = z.infer<typeof ParentReportWorkSchema>;

export const ParentReportContentSchema = z
  .object({
    version: z.literal(1).default(1),
    childDisplayName: z.string().min(1),
    periodLabel: z.string().min(1),
    weekTheme: z.string().min(1),
    inquiryTopics: z.array(z.string().min(1)),
    representativeWorks: z.array(ParentReportWorkSchema),
    growthHighlights: z.array(z.string().min(1)),
    /** 教師可隱藏；家長 API 投影時若 transparencyHidden=true 會完全移除本鍵。 */
    transparency: TransparencyMetricsSchema.optional(),
  })
  .superRefine((value, ctx) => {
    generatedTextRefine(value.weekTheme, ctx, 'weekTheme');
    value.inquiryTopics.forEach((item, index) =>
      generatedTextRefine(item, ctx, `inquiryTopics.${index}`),
    );
    value.growthHighlights.forEach((item, index) =>
      generatedTextRefine(item, ctx, `growthHighlights.${index}`),
    );
  });
export type ParentReportContent = z.infer<typeof ParentReportContentSchema>;

/** 家長端投影 DTO：不含 generationMode／model／promptVersion 等內部欄位。 */
export const ParentReportDtoSchema = z.object({
  id: z.string().uuid(),
  studentUserId: z.string().uuid(),
  childDisplayName: z.string().min(1),
  lessonTitle: z.string().min(1),
  publishedAt: z.string(),
  weekTheme: z.string().min(1),
  inquiryTopics: z.array(z.string().min(1)),
  representativeWorks: z.array(ParentReportWorkSchema),
  growthHighlights: z.array(z.string().min(1)),
  transparency: TransparencyMetricsSchema.optional(),
});
export type ParentReportDto = z.infer<typeof ParentReportDtoSchema>;

export const ParentReportsResponseSchema = z.object({
  enabled: z.boolean(),
  items: z.array(ParentReportDtoSchema),
});
export type ParentReportsResponse = z.infer<typeof ParentReportsResponseSchema>;

export const StudentPortfolioItemSchema = z.object({
  id: z.string().uuid(),
  lessonTitle: z.string().min(1),
  publishedAt: z.string(),
  content: PortfolioDraftContentSchema,
  rubric: RubricAssessmentContentSchema.nullable(),
});
export type StudentPortfolioItem = z.infer<typeof StudentPortfolioItemSchema>;

export const StudentPortfolioResponseSchema = z.object({
  enabled: z.boolean(),
  items: z.array(StudentPortfolioItemSchema),
});
export type StudentPortfolioResponse = z.infer<typeof StudentPortfolioResponseSchema>;

export const ArtifactListItemSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  courseId: z.string().uuid().nullable(),
  studentUserId: z.string().uuid(),
  studentDisplayName: z.string(),
  artifactType: AiArtifactTypeSchema,
  status: AiArtifactStatusSchema,
  generationMode: AiArtifactGenerationModeSchema,
  model: z.string().nullable(),
  transparencyHidden: z.boolean(),
  approvedAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ArtifactListItem = z.infer<typeof ArtifactListItemSchema>;

export const ArtifactDetailSchema = ArtifactListItemSchema.extend({
  content: z.record(z.string(), z.unknown()),
  transparency: TransparencyMetricsSchema.nullable(),
});
export type ArtifactDetail = z.infer<typeof ArtifactDetailSchema>;

export const SessionArtifactsResponseSchema = z.object({
  sessionId: z.string().uuid(),
  artifacts: z.array(ArtifactListItemSchema),
});
export type SessionArtifactsResponse = z.infer<typeof SessionArtifactsResponseSchema>;

export const PatchArtifactSchema = z
  .object({
    content: z.record(z.string(), z.unknown()).optional(),
    transparencyHidden: z.boolean().optional(),
  })
  .refine((value) => value.content !== undefined || value.transparencyHidden !== undefined, {
    message: '至少需修改一項（content 或 transparencyHidden）',
  });
export type PatchArtifactInput = z.infer<typeof PatchArtifactSchema>;

export const ReturnArtifactSchema = z.object({
  note: z.string().trim().max(300).optional(),
});
export type ReturnArtifactInput = z.infer<typeof ReturnArtifactSchema>;

export const ArtifactExportFormatSchema = z.enum([
  'pdf',
  'markdown',
  'image_pack',
  'moe_summary',
]);
export type ArtifactExportFormat = z.infer<typeof ArtifactExportFormatSchema>;

export const ArtifactExportStatusSchema = z.enum(['queued', 'processing', 'ready', 'failed']);
export type ArtifactExportStatus = z.infer<typeof ArtifactExportStatusSchema>;

export const CreateArtifactExportSchema = z.object({
  format: ArtifactExportFormatSchema,
});
export type CreateArtifactExportInput = z.infer<typeof CreateArtifactExportSchema>;

export const ArtifactExportSchema = z.object({
  id: z.string().uuid(),
  artifactId: z.string().uuid(),
  format: ArtifactExportFormatSchema,
  status: ArtifactExportStatusSchema,
  sizeBytes: z.number().int().nonnegative(),
  downloadUrl: z.string().url().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ArtifactExport = z.infer<typeof ArtifactExportSchema>;

export const ArtifactExportsResponseSchema = z.object({
  artifactId: z.string().uuid(),
  exports: z.array(ArtifactExportSchema),
});
export type ArtifactExportsResponse = z.infer<typeof ArtifactExportsResponseSchema>;

/** 教育部「高級中等學校學生學習歷程中央資料庫」摘要匯出包 v0（官方欄位待業主補充後定 v1）。 */
export const MoeSummaryExportSchema = z.object({
  version: z.string().min(1),
  generatedAt: z.string(),
  basicInfo: z.object({
    displayName: z.string().min(1),
    gradeBand: z.string(),
  }),
  courseLearningOutcomes: z.array(
    z.object({
      title: z.string().min(1),
      summary: z.string(),
      curriculumCodes: z.array(z.string()),
    }),
  ),
  diversePerformance: z.array(
    z.object({
      title: z.string().min(1),
      excerpt: z.string(),
      kind: z.string(),
    }),
  ),
  reflections: z.array(z.string()),
});
export type MoeSummaryExport = z.infer<typeof MoeSummaryExportSchema>;

export const SchoolPortfolioSessionSummarySchema = z.object({
  sessionId: z.string().uuid(),
  lessonTitle: z.string(),
  courseName: z.string().nullable(),
  endedAt: z.string().nullable(),
  draftCount: z.number().int().nonnegative(),
  teacherApprovedCount: z.number().int().nonnegative(),
  publishedCount: z.number().int().nonnegative(),
  pendingReviewCount: z.number().int().nonnegative(),
});
export type SchoolPortfolioSessionSummary = z.infer<typeof SchoolPortfolioSessionSummarySchema>;

export const SchoolPortfolioOverviewSchema = z.object({
  totals: z.object({
    draft: z.number().int().nonnegative(),
    teacherApproved: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
  }),
  sessions: z.array(SchoolPortfolioSessionSummarySchema),
});
export type SchoolPortfolioOverview = z.infer<typeof SchoolPortfolioOverviewSchema>;

/** 依 artifact 類型驗證 content_json。 */
export function parseArtifactContent(
  artifactType: AiArtifactType,
  content: unknown,
): { ok: true; data: unknown } | { ok: false; error: string } {
  const schema =
    artifactType === 'portfolio_draft'
      ? PortfolioDraftContentSchema
      : artifactType === 'rubric_assessment'
        ? RubricAssessmentContentSchema
        : ParentReportContentSchema;
  const parsed = schema.safeParse(content);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? '內容格式不符' };
  }
  return { ok: true, data: parsed.data };
}

export function postcheckArtifactContent(
  artifactType: AiArtifactType,
  content: unknown,
): { ok: true; data: unknown } | { ok: false; reason: string } {
  const parsed = parseArtifactContent(artifactType, content);
  if (!parsed.ok) return { ok: false, reason: parsed.error };
  return { ok: true, data: parsed.data };
}
