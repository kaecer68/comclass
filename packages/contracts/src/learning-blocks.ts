import { z } from 'zod';

export const LEARNING_BLOCK_LIMITS = {
  maxUploadBytes: 25 * 1024 * 1024,
  maxPdfBytes: 4 * 1024 * 1024,
  maxHintLevel: 3,
  maxWeeklyHours: 12,
  maxTargetHours: 200,
  privacyMinStudents: 5,
  maxCauses: 5,
  maxMilestones: 12,
  maxQuestions: 50,
} as const;

export const LearningBlockUploadMimeSchema = z.enum([
  'image/jpeg',
  'image/png',
  'application/pdf',
]);
export type LearningBlockUploadMime = z.infer<typeof LearningBlockUploadMimeSchema>;

export const LearningBlockUploadInitSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: LearningBlockUploadMimeSchema,
  fileSizeBytes: z.number().int().min(1).max(LEARNING_BLOCK_LIMITS.maxUploadBytes),
});
export type LearningBlockUploadInitInput = z.infer<typeof LearningBlockUploadInitSchema>;

export const LearningBlockUploadInitResponseSchema = z.object({
  uploadId: z.string().uuid(),
  originalKey: z.string().min(1),
  uploadUrl: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
});
export type LearningBlockUploadInitResponse = z.infer<typeof LearningBlockUploadInitResponseSchema>;

export const LearningBlockUploadBindingSchema = z.object({
  uploadId: z.string().uuid(),
  originalKey: z.string().trim().min(1).max(500),
  fileName: z.string().trim().min(1).max(255),
  mimeType: LearningBlockUploadMimeSchema,
  fileSizeBytes: z.number().int().min(1).max(LEARNING_BLOCK_LIMITS.maxUploadBytes),
});
export type LearningBlockUploadBinding = z.infer<typeof LearningBlockUploadBindingSchema>;

export const LearningBlockDownloadResponseSchema = z.object({
  url: z.string().min(1),
  fileName: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
});
export type LearningBlockDownloadResponse = z.infer<typeof LearningBlockDownloadResponseSchema>;

// ── 自主學習計畫 ──

export const SelfDirectedCategorySchema = z.enum([
  'coding',
  'language',
  'science',
  'humanities',
  'other',
]);
export type SelfDirectedCategory = z.infer<typeof SelfDirectedCategorySchema>;

export const SelfDirectedPlanStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'active',
  'completed',
  'archived',
]);
export type SelfDirectedPlanStatus = z.infer<typeof SelfDirectedPlanStatusSchema>;

export const SelfDirectedMoodSchema = z.enum(['smooth', 'stuck', 'adjust']);
export type SelfDirectedMood = z.infer<typeof SelfDirectedMoodSchema>;

export const SelfDirectedMilestoneSchema = z.object({
  title: z.string().trim().min(1).max(160),
  weeks: z.string().trim().max(60).default(''),
  hours: z.number().min(0).max(200).optional(),
  description: z.string().trim().max(600).default(''),
});
export type SelfDirectedMilestone = z.infer<typeof SelfDirectedMilestoneSchema>;

export const SelfDirectedPlanSnapshotSchema = z.object({
  title: z.string(),
  motivation: z.string(),
  targetHours: z.number(),
  milestones: z.array(SelfDirectedMilestoneSchema),
});
export type SelfDirectedPlanSnapshot = z.infer<typeof SelfDirectedPlanSnapshotSchema>;

export const SelfDirectedLogScanStatusSchema = z.enum([
  'none',
  'pending',
  'scanning',
  'ready',
  'failed',
  'quarantined',
  'deleted',
]);

export const SelfDirectedLogSchema = z.object({
  id: z.string().uuid(),
  planId: z.string().uuid(),
  weekNo: z.number().int(),
  hoursSpent: z.number(),
  moodStatus: SelfDirectedMoodSchema,
  summary: z.string(),
  scanStatus: SelfDirectedLogScanStatusSchema,
  mimeType: z.string().nullable(),
  fileSizeBytes: z.number().nullable(),
  exifStripped: z.boolean(),
  scannedAt: z.string().nullable(),
  teacherAcknowledgedAt: z.string().nullable(),
  hasPhoto: z.boolean(),
  photoReady: z.boolean(),
  createdAt: z.string(),
});
export type SelfDirectedLog = z.infer<typeof SelfDirectedLogSchema>;

export const SelfDirectedPlanRevisionTypeSchema = z.enum([
  'student_revision',
  'teacher_feedback',
  'approval',
]);
export type SelfDirectedPlanRevisionType = z.infer<typeof SelfDirectedPlanRevisionTypeSchema>;

export const SelfDirectedPlanRevisionSchema = z.object({
  id: z.string().uuid(),
  planId: z.string().uuid(),
  actorId: z.string().uuid(),
  actorName: z.string().optional(),
  revisionType: SelfDirectedPlanRevisionTypeSchema,
  reason: z.string(),
  snapshotBefore: SelfDirectedPlanSnapshotSchema.nullable(),
  snapshotAfter: SelfDirectedPlanSnapshotSchema.nullable(),
  createdAt: z.string(),
});
export type SelfDirectedPlanRevision = z.infer<typeof SelfDirectedPlanRevisionSchema>;

export const SelfDirectedExportStatusSchema = z.enum(['pending', 'processing', 'ready', 'failed']);
export const SelfDirectedExportSchema = z.object({
  id: z.string().uuid(),
  planId: z.string().uuid(),
  reflection: z.string(),
  status: SelfDirectedExportStatusSchema,
  fileSizeBytes: z.number().nullable(),
  within4mbLimit: z.boolean().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
});
export type SelfDirectedExport = z.infer<typeof SelfDirectedExportSchema>;

export const SelfDirectedPlanSchema = z.object({
  id: z.string().uuid(),
  studentId: z.string().uuid(),
  courseId: z.string().uuid().nullable(),
  courseName: z.string().nullable(),
  advisorTeacherId: z.string().uuid().nullable(),
  advisorTeacherName: z.string().nullable(),
  academicTerm: z.string(),
  category: SelfDirectedCategorySchema,
  title: z.string(),
  motivation: z.string(),
  targetHours: z.number(),
  milestones: z.array(SelfDirectedMilestoneSchema),
  status: SelfDirectedPlanStatusSchema,
  approvedAt: z.string().nullable(),
  approvedBy: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  totalHours: z.number(),
  logs: z.array(SelfDirectedLogSchema),
  revisions: z.array(SelfDirectedPlanRevisionSchema),
  exports: z.array(SelfDirectedExportSchema),
});
export type SelfDirectedPlan = z.infer<typeof SelfDirectedPlanSchema>;

export const SelfDirectedPlansResponseSchema = z.object({
  items: z.array(SelfDirectedPlanSchema),
});
export type SelfDirectedPlansResponse = z.infer<typeof SelfDirectedPlansResponseSchema>;

export const CreateSelfDirectedPlanSchema = z.object({
  courseId: z.string().uuid().nullable().optional(),
  academicTerm: z.string().trim().min(1).max(40),
  category: SelfDirectedCategorySchema,
  title: z.string().trim().min(1).max(200),
  motivation: z.string().trim().max(2000).default(''),
  targetHours: z.number().min(1).max(LEARNING_BLOCK_LIMITS.maxTargetHours).default(18),
  milestones: z.array(SelfDirectedMilestoneSchema).max(LEARNING_BLOCK_LIMITS.maxMilestones).default([]),
  submit: z.boolean().default(false),
});
export type CreateSelfDirectedPlanInput = z.infer<typeof CreateSelfDirectedPlanSchema>;

export const AiSplitPlanInputSchema = z.object({
  title: z.string().trim().max(200).optional(),
  category: SelfDirectedCategorySchema.optional(),
  motivation: z.string().trim().max(2000).optional(),
});
export type AiSplitPlanInput = z.infer<typeof AiSplitPlanInputSchema>;

export const AiSplitPlanModelOutputSchema = z.object({
  milestones: z.array(SelfDirectedMilestoneSchema).min(1).max(8),
});
export type AiSplitPlanModelOutput = z.infer<typeof AiSplitPlanModelOutputSchema>;

export const AiSplitPlanResponseSchema = z.object({
  mode: z.enum(['ai', 'fallback']),
  milestones: z.array(SelfDirectedMilestoneSchema),
  message: z.string().nullable(),
});
export type AiSplitPlanResponse = z.infer<typeof AiSplitPlanResponseSchema>;

export const CreatePlanRevisionSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  title: z.string().trim().min(1).max(200).optional(),
  motivation: z.string().trim().max(2000).optional(),
  targetHours: z.number().min(1).max(LEARNING_BLOCK_LIMITS.maxTargetHours).optional(),
  milestones: z.array(SelfDirectedMilestoneSchema).max(LEARNING_BLOCK_LIMITS.maxMilestones).optional(),
});
export type CreatePlanRevisionInput = z.infer<typeof CreatePlanRevisionSchema>;

export const CreatePlanRevisionResponseSchema = z.object({
  plan: SelfDirectedPlanSchema,
  revision: SelfDirectedPlanRevisionSchema,
});
export type CreatePlanRevisionResponse = z.infer<typeof CreatePlanRevisionResponseSchema>;

export const CreateWeeklyLogSchema = z.object({
  weekNo: z.number().int().min(1).max(36),
  hoursSpent: z.number().gt(0).max(LEARNING_BLOCK_LIMITS.maxWeeklyHours),
  moodStatus: SelfDirectedMoodSchema.default('smooth'),
  summary: z.string().trim().min(1).max(500),
  photo: LearningBlockUploadBindingSchema.optional(),
});
export type CreateWeeklyLogInput = z.infer<typeof CreateWeeklyLogSchema>;

export const CreateWeeklyLogResponseSchema = z.object({
  log: SelfDirectedLogSchema,
  plan: SelfDirectedPlanSchema,
});
export type CreateWeeklyLogResponse = z.infer<typeof CreateWeeklyLogResponseSchema>;

export const CreateSelfDirectedExportSchema = z.object({
  reflection: z.string().trim().max(4000).default(''),
  syncPortfolio: z.boolean().default(false),
});
export type CreateSelfDirectedExportInput = z.infer<typeof CreateSelfDirectedExportSchema>;

export const PortfolioSyncModeSchema = z.enum(['created', 'updated', 'existing']);

export const CreateSelfDirectedExportResponseSchema = z.object({
  export: SelfDirectedExportSchema,
  portfolioArtifactId: z.string().uuid().nullable(),
  portfolioMode: PortfolioSyncModeSchema.nullable(),
});
export type CreateSelfDirectedExportResponse = z.infer<typeof CreateSelfDirectedExportResponseSchema>;

export const TeacherSelfDirectedPlanSchema = SelfDirectedPlanSchema.extend({
  studentName: z.string(),
  latestLogAt: z.string().nullable(),
  latestLogSummary: z.string().nullable(),
  latestMood: SelfDirectedMoodSchema.nullable(),
  revisionCount: z.number().int().nonnegative(),
  guidanceCount: z.number().int().nonnegative(),
});
export type TeacherSelfDirectedPlan = z.infer<typeof TeacherSelfDirectedPlanSchema>;

export const TeacherSelfDirectedCountsSchema = z.object({
  all: z.number().int().nonnegative(),
  needs_approval: z.number().int().nonnegative(),
  stuck: z.number().int().nonnegative(),
  smooth: z.number().int().nonnegative(),
});
export type TeacherSelfDirectedCounts = z.infer<typeof TeacherSelfDirectedCountsSchema>;

export const TeacherSelfDirectedPlansResponseSchema = z.object({
  items: z.array(TeacherSelfDirectedPlanSchema),
  counts: TeacherSelfDirectedCountsSchema,
});
export type TeacherSelfDirectedPlansResponse = z.infer<typeof TeacherSelfDirectedPlansResponseSchema>;

export const TeacherApprovePlanSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export type TeacherApprovePlanInput = z.infer<typeof TeacherApprovePlanSchema>;

export const TeacherGuidanceInputSchema = z.object({
  message: z.string().trim().min(1).max(500),
});
export type TeacherGuidanceInput = z.infer<typeof TeacherGuidanceInputSchema>;

// ── 錯題本與逐步提示助教 ──

export const ErrorCauseSchema = z.enum([
  '觀念模糊',
  '計算粗心',
  '題意誤解',
  '公式忘記',
  '時間不夠',
]);
export type ErrorCause = z.infer<typeof ErrorCauseSchema>;

export const ErrorSourceTypeSchema = z.enum(['photo', 'self_assessment']);
export const RotationDegSchema = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export type RotationDeg = z.infer<typeof RotationDegSchema>;

export const ErrorReviewOutcomeSchema = z.enum(['mastered', 'needs_practice']);
export type ErrorReviewOutcome = z.infer<typeof ErrorReviewOutcomeSchema>;

export const ErrorNotebookEntrySchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid().nullable(),
  sourceType: ErrorSourceTypeSchema,
  sourceQuestionId: z.string().uuid().nullable(),
  subject: z.string(),
  unitName: z.string(),
  title: z.string(),
  questionText: z.string(),
  causes: z.array(ErrorCauseSchema),
  solutionNote: z.string(),
  masteredCount: z.number().int().nonnegative(),
  lastReviewedAt: z.string().nullable(),
  nextReviewAt: z.string().nullable(),
  scanStatus: SelfDirectedLogScanStatusSchema,
  mimeType: z.string().nullable(),
  fileSizeBytes: z.number().nullable(),
  exifStripped: z.boolean(),
  scannedAt: z.string().nullable(),
  rotationDeg: RotationDegSchema,
  hasPhoto: z.boolean(),
  photoReady: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ErrorNotebookEntry = z.infer<typeof ErrorNotebookEntrySchema>;

export const ErrorNotebookEntriesResponseSchema = z.object({
  items: z.array(ErrorNotebookEntrySchema),
});
export type ErrorNotebookEntriesResponse = z.infer<typeof ErrorNotebookEntriesResponseSchema>;

export const CreateErrorEntrySchema = z.object({
  courseId: z.string().uuid().nullable().optional(),
  sourceType: ErrorSourceTypeSchema.default('photo'),
  sourceQuestionId: z.string().uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(60),
  unitName: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  questionText: z.string().trim().max(2000).default(''),
  causes: z.array(ErrorCauseSchema).max(LEARNING_BLOCK_LIMITS.maxCauses).default([]),
  solutionNote: z.string().trim().max(4000).default(''),
  rotationDeg: RotationDegSchema.default(0),
  photo: LearningBlockUploadBindingSchema.optional(),
});
export type CreateErrorEntryInput = z.infer<typeof CreateErrorEntrySchema>;

export const UpdateErrorEntrySchema = z.object({
  subject: z.string().trim().min(1).max(60).optional(),
  unitName: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  questionText: z.string().trim().max(2000).optional(),
  causes: z.array(ErrorCauseSchema).max(LEARNING_BLOCK_LIMITS.maxCauses).optional(),
  solutionNote: z.string().trim().max(4000).optional(),
  rotationDeg: RotationDegSchema.optional(),
});
export type UpdateErrorEntryInput = z.infer<typeof UpdateErrorEntrySchema>;

export const DeleteErrorEntryResponseSchema = z.object({ deleted: z.literal(true) });

export const ReviewErrorOutcomeSchema = z.object({
  outcome: ErrorReviewOutcomeSchema,
});
export type ReviewErrorOutcomeInput = z.infer<typeof ReviewErrorOutcomeSchema>;

export const ErrorNotebookReviewResponseSchema = z.object({
  entry: ErrorNotebookEntrySchema,
  reviewLogId: z.string().uuid(),
});
export type ErrorNotebookReviewResponse = z.infer<typeof ErrorNotebookReviewResponseSchema>;

export const SocraticErrorHintInputSchema = z.object({
  message: z.string().trim().min(1).max(500),
  hintLevel: z.number().int().min(0).max(LEARNING_BLOCK_LIMITS.maxHintLevel).default(0),
});
export type SocraticErrorHintInput = z.infer<typeof SocraticErrorHintInputSchema>;

export const SocraticHintModelOutputSchema = z.object({
  reply: z.string().trim().min(1).max(1200),
});

export const SocraticErrorHintOutputSchema = z.object({
  reply: z.string(),
  hintLevel: z.number().int().min(0).max(LEARNING_BLOCK_LIMITS.maxHintLevel),
  flagged: z.boolean(),
  category: z.string().nullable(),
  mode: z.enum(['ai', 'fallback']),
});
export type SocraticErrorHintOutput = z.infer<typeof SocraticErrorHintOutputSchema>;

export const VariantQuestionResponseSchema = z.object({
  question: z.string(),
  mode: z.enum(['ai', 'fallback']),
});
export type VariantQuestionResponse = z.infer<typeof VariantQuestionResponseSchema>;

export const CreateErrorPrintExportSchema = z.object({
  subject: z.string().trim().max(60).optional(),
  unitName: z.string().trim().max(120).optional(),
  entryIds: z.array(z.string().uuid()).max(100).optional(),
});
export type CreateErrorPrintExportInput = z.infer<typeof CreateErrorPrintExportSchema>;

export const ErrorNotebookPrintExportSchema = z.object({
  id: z.string().uuid(),
  studentId: z.string().uuid(),
  subject: z.string().nullable(),
  unitName: z.string().nullable(),
  entryIds: z.array(z.string().uuid()),
  status: z.enum(['pending', 'processing', 'ready', 'failed']),
  fileSizeBytes: z.number().nullable(),
  createdAt: z.string(),
  completedAt: z.string().nullable(),
});
export type ErrorNotebookPrintExport = z.infer<typeof ErrorNotebookPrintExportSchema>;

// ── 單元自我評測與匿名概念熱點 ──

export const SelfAssessmentPhaseSchema = z.enum(['pre', 'post', 'practice']);
export type SelfAssessmentPhase = z.infer<typeof SelfAssessmentPhaseSchema>;

export const SelfAssessmentQuestionInputSchema = z.object({
  conceptTag: z.string().trim().min(1).max(120),
  stem: z.string().trim().min(1).max(2000),
  options: z.array(z.string().trim().min(1).max(500)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().trim().max(2000).default(''),
});
export type SelfAssessmentQuestionInput = z.infer<typeof SelfAssessmentQuestionInputSchema>;

export const CreateSelfAssessmentSchema = z.object({
  subject: z.string().trim().min(1).max(60),
  unitName: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  phase: SelfAssessmentPhaseSchema.default('post'),
  isPublished: z.boolean().default(true),
  questions: z.array(SelfAssessmentQuestionInputSchema).min(1).max(LEARNING_BLOCK_LIMITS.maxQuestions),
});
export type CreateSelfAssessmentInput = z.infer<typeof CreateSelfAssessmentSchema>;

export const SelfAssessmentQuestionPublicSchema = z.object({
  id: z.string().uuid(),
  orderIndex: z.number().int(),
  conceptTag: z.string(),
  stem: z.string(),
  options: z.array(z.string()),
});
export type SelfAssessmentQuestionPublic = z.infer<typeof SelfAssessmentQuestionPublicSchema>;

export const SelfAssessmentQuestionSchema = SelfAssessmentQuestionPublicSchema.extend({
  correctIndex: z.number().int(),
  explanation: z.string(),
});
export type SelfAssessmentQuestion = z.infer<typeof SelfAssessmentQuestionSchema>;

export const SelfAssessmentSchema = z.object({
  id: z.string().uuid(),
  courseId: z.string().uuid(),
  subject: z.string(),
  unitName: z.string(),
  title: z.string(),
  phase: SelfAssessmentPhaseSchema,
  isPublished: z.boolean(),
  createdAt: z.string(),
  questions: z.array(SelfAssessmentQuestionPublicSchema),
});
export type SelfAssessment = z.infer<typeof SelfAssessmentSchema>;

export const TeacherSelfAssessmentSchema = SelfAssessmentSchema.extend({
  createdBy: z.string().uuid(),
  questions: z.array(SelfAssessmentQuestionSchema),
});
export type TeacherSelfAssessment = z.infer<typeof TeacherSelfAssessmentSchema>;

export const SelfAssessmentsResponseSchema = z.object({
  items: z.array(SelfAssessmentSchema),
});
export type SelfAssessmentsResponse = z.infer<typeof SelfAssessmentsResponseSchema>;

export const TeacherSelfAssessmentsResponseSchema = z.object({
  items: z.array(TeacherSelfAssessmentSchema),
});
export type TeacherSelfAssessmentsResponse = z.infer<typeof TeacherSelfAssessmentsResponseSchema>;

export const SubmitSelfAssessmentAttemptSchema = z.object({
  answers: z.record(z.string(), z.number().int().min(0).max(10)),
});
export type SubmitSelfAssessmentAttemptInput = z.infer<typeof SubmitSelfAssessmentAttemptSchema>;

export const SelfAssessmentAttemptResultSchema = z.object({
  attemptId: z.string().uuid(),
  assessmentId: z.string().uuid(),
  correctCount: z.number().int(),
  totalCount: z.number().int(),
  wrongQuestionIds: z.array(z.string().uuid()),
  results: z.array(
    z.object({
      questionId: z.string().uuid(),
      selectedIndex: z.number().int().nullable(),
      correctIndex: z.number().int(),
      isCorrect: z.boolean(),
      explanation: z.string(),
    }),
  ),
});
export type SelfAssessmentAttemptResult = z.infer<typeof SelfAssessmentAttemptResultSchema>;

export const ImportAssessmentErrorsSchema = z.object({
  attemptId: z.string().uuid().optional(),
});
export type ImportAssessmentErrorsInput = z.infer<typeof ImportAssessmentErrorsSchema>;

export const ImportAssessmentErrorsResponseSchema = z.object({
  importedCount: z.number().int().nonnegative(),
  entries: z.array(ErrorNotebookEntrySchema),
});
export type ImportAssessmentErrorsResponse = z.infer<typeof ImportAssessmentErrorsResponseSchema>;

export const TeacherCourseConceptStatSchema = z.object({
  conceptTag: z.string(),
  wrongCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  wrongRate: z.number().min(0).max(1),
  causes: z.array(
    z.object({
      cause: ErrorCauseSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
});
export type TeacherCourseConceptStat = z.infer<typeof TeacherCourseConceptStatSchema>;

export const TeacherCourseConceptStatsSchema = z.object({
  assessmentId: z.string().uuid(),
  totalParticipants: z.number().int().nonnegative(),
  privacyThresholdMet: z.boolean(),
  stats: z.array(TeacherCourseConceptStatSchema),
});
export type TeacherCourseConceptStats = z.infer<typeof TeacherCourseConceptStatsSchema>;

// ── 家長正向摘要 ──

export const ParentLearningBlocksDigestSchema = z.object({
  studentId: z.string().uuid(),
  selfDirectedHours: z.number(),
  targetHours: z.number(),
  loggedThisWeek: z.boolean(),
  weeklyReviewedErrors: z.number().int().nonnegative(),
  weeklyMasteredErrors: z.number().int().nonnegative(),
});
export type ParentLearningBlocksDigest = z.infer<typeof ParentLearningBlocksDigestSchema>;
