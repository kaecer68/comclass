import { z } from 'zod';

/** M8.5-A 非同步作業、4 級制評分規準、雙盲同儕互評與平時成績冊共用契約。 */

export const ASSIGNMENT_LIMITS = {
  submissionMaxBytes: 25 * 1024 * 1024,
  maxAttachments: 10,
  maxDescriptionLength: 5000,
  maxTeacherCommentLength: 2000,
  maxRubricCriteria: 8,
  maxRubricLevelDescriptionLength: 300,
  annotationTextMaxLength: 100,
  maxAnnotations: 100,
  reminderCooldownMs: 10 * 60 * 1000,
  peerReviewMinSubmissions: 2,
  peerReviewMinClassSize: 5,
  peerReviewCountMin: 1,
  peerReviewCountMax: 5,
} as const;

export const ASSIGNMENT_SUBMISSION_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;

export type AssignmentSubmissionMime = (typeof ASSIGNMENT_SUBMISSION_MIME_TYPES)[number];

export function normalizeAssignmentMimeType(mimeType: string): string {
  return mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function validateAssignmentSubmissionInput(input: {
  mimeType: string;
  sizeBytes: number;
}): { ok: true; mimeType: AssignmentSubmissionMime; maxBytes: number } | { ok: false; message: string } {
  const normalized = normalizeAssignmentMimeType(input.mimeType);
  if (!(ASSIGNMENT_SUBMISSION_MIME_TYPES as readonly string[]).includes(normalized)) {
    return { ok: false, message: '不支援的繳交檔案類型（僅接受 PDF、JPEG、PNG、DOCX、PPTX）' };
  }
  if (
    !Number.isInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > ASSIGNMENT_LIMITS.submissionMaxBytes
  ) {
    return { ok: false, message: '繳交檔案不可超過 25MB' };
  }
  return {
    ok: true,
    mimeType: normalized as AssignmentSubmissionMime,
    maxBytes: ASSIGNMENT_LIMITS.submissionMaxBytes,
  };
}

export const RubricLevelKeySchema = z.enum([
  'excellent',
  'proficient',
  'basic',
  'needs_improvement',
]);
export type RubricLevelKey = z.infer<typeof RubricLevelKeySchema>;

export const RubricLevelSchema = z.object({
  key: RubricLevelKeySchema,
  label: z.string().trim().min(1).max(20),
  score: z.number().min(0).max(1000),
  description: z.string().trim().min(1).max(ASSIGNMENT_LIMITS.maxRubricLevelDescriptionLength),
});
export type RubricLevel = z.infer<typeof RubricLevelSchema>;

const RUBRIC_LEVEL_KEYS = ['excellent', 'proficient', 'basic', 'needs_improvement'] as const;

export const RubricCriterionSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(80),
    levels: z.array(RubricLevelSchema).length(4),
  })
  .superRefine((criterion, ctx) => {
    const keys = criterion.levels.map((level) => level.key);
    for (const key of RUBRIC_LEVEL_KEYS) {
      if (!keys.includes(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `向度「${criterion.title}」缺少 ${key} 等第`,
        });
      }
    }
    if (new Set(keys).size !== 4) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `向度「${criterion.title}」的等第不可重複`,
      });
    }
  });
export type RubricCriterion = z.infer<typeof RubricCriterionSchema>;

export const RubricSnapshotSchema = z.object({
  showScoreToStudents: z.boolean().default(true),
  criteria: z
    .array(RubricCriterionSchema)
    .min(1)
    .max(ASSIGNMENT_LIMITS.maxRubricCriteria),
});
export type RubricSnapshot = z.infer<typeof RubricSnapshotSchema>;

export const RubricTemplateVisibilitySchema = z.enum(['private', 'school', 'public']);
export type RubricTemplateVisibility = z.infer<typeof RubricTemplateVisibilitySchema>;

export const RubricTemplateSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  ownerId: z.string().uuid(),
  title: z.string().min(1).max(120),
  visibility: RubricTemplateVisibilitySchema,
  criteria: z.array(RubricCriterionSchema).min(1).max(ASSIGNMENT_LIMITS.maxRubricCriteria),
  usageCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RubricTemplate = z.infer<typeof RubricTemplateSchema>;

export const CreateRubricTemplateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  visibility: RubricTemplateVisibilitySchema.default('private'),
  criteria: z.array(RubricCriterionSchema).min(1).max(ASSIGNMENT_LIMITS.maxRubricCriteria),
});
export type CreateRubricTemplateInput = z.infer<typeof CreateRubricTemplateSchema>;

export const UpdateRubricTemplateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  visibility: RubricTemplateVisibilitySchema.optional(),
  criteria: z.array(RubricCriterionSchema).min(1).max(ASSIGNMENT_LIMITS.maxRubricCriteria).optional(),
});
export type UpdateRubricTemplateInput = z.infer<typeof UpdateRubricTemplateSchema>;

export const AssignmentAttachmentScanStatusSchema = z.enum([
  'pending',
  'scanning',
  'ready',
  'failed',
  'quarantined',
  'deleted',
]);

export const AssignmentAttachmentSchema = z.object({
  attachmentId: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  s3Key: z.string().nullable().optional(),
  originalKey: z.string().nullable().optional(),
  scanStatus: AssignmentAttachmentScanStatusSchema.default('pending'),
  sizeBytes: z.number().int().nonnegative().default(0),
  contentSha256: z.string().nullable().optional(),
  exifStripped: z.boolean().optional(),
  scannedAt: z.string().nullable().optional(),
  scanResult: z.string().nullable().optional(),
});
export type AssignmentAttachment = z.infer<typeof AssignmentAttachmentSchema>;

export const SubmissionModeSchema = z.enum(['individual', 'group']);
export type SubmissionMode = z.infer<typeof SubmissionModeSchema>;

export const GradingModeSchema = z.enum(['none', 'points', 'four_level']);
export type GradingMode = z.infer<typeof GradingModeSchema>;

export const AssignmentGroupInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  memberIds: z.array(z.string().uuid()).min(1).max(100),
  representativeId: z.string().uuid().optional(),
});
export type AssignmentGroupInput = z.infer<typeof AssignmentGroupInputSchema>;

export const PerCourseDueAtSchema = z.object({
  dueAt: z.string().datetime(),
  allowLate: z.boolean().optional(),
});
export type PerCourseDueAt = z.infer<typeof PerCourseDueAtSchema>;

export const CreateAssignmentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  courseIds: z.array(z.string().uuid()).min(1).max(30),
  dueAt: z.string().datetime(),
  perCourseDueAt: z.record(z.string(), PerCourseDueAtSchema).optional(),
  allowLate: z.boolean().default(true),
  description: z.string().trim().max(ASSIGNMENT_LIMITS.maxDescriptionLength).default(''),
  attachments: z.array(AssignmentAttachmentSchema).max(ASSIGNMENT_LIMITS.maxAttachments).default([]),
  competencyTags: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  unitName: z.string().trim().max(120).optional(),
  lessonId: z.string().uuid().optional(),
  submissionMode: SubmissionModeSchema.default('individual'),
  groupsByCourse: z.record(z.string(), z.array(AssignmentGroupInputSchema)).optional(),
  gradingMode: GradingModeSchema.default('four_level'),
  maxScore: z.number().min(0).max(1000).default(30),
  rubricSnapshot: RubricSnapshotSchema.nullable().optional(),
  showRubricToStudents: z.boolean().default(true),
  peerReviewEnabled: z.boolean().default(false),
  peerReviewDueAt: z.string().datetime().optional(),
  peerReviewCount: z
    .number()
    .int()
    .min(ASSIGNMENT_LIMITS.peerReviewCountMin)
    .max(ASSIGNMENT_LIMITS.peerReviewCountMax)
    .default(2),
});
export type CreateAssignmentInput = z.infer<typeof CreateAssignmentSchema>;

export const AssignmentDistributionSchema = z.object({
  id: z.string().uuid(),
  assignmentId: z.string().uuid(),
  courseId: z.string().uuid(),
  courseName: z.string().nullable().optional(),
  dueAt: z.string(),
  allowLate: z.boolean(),
  gradesPublishedAt: z.string().nullable(),
  peerReviewDueAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AssignmentDistribution = z.infer<typeof AssignmentDistributionSchema>;

export const AssignmentSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  teacherId: z.string().uuid(),
  lessonId: z.string().uuid().nullable(),
  title: z.string(),
  unitName: z.string().nullable(),
  description: z.string(),
  attachments: z.array(AssignmentAttachmentSchema),
  competencyTags: z.array(z.string()),
  submissionMode: SubmissionModeSchema,
  gradingMode: GradingModeSchema,
  maxScore: z.number(),
  rubricSnapshot: RubricSnapshotSchema.nullable(),
  showRubricToStudents: z.boolean(),
  peerReviewEnabled: z.boolean(),
  peerReviewCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  distributions: z.array(AssignmentDistributionSchema),
});
export type Assignment = z.infer<typeof AssignmentSchema>;

export const AssignmentFilterCountsSchema = z.object({
  all: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  graded: z.number().int().nonnegative(),
  returned: z.number().int().nonnegative(),
  missing: z.number().int().nonnegative(),
});
export type AssignmentFilterCounts = z.infer<typeof AssignmentFilterCountsSchema>;

export const TeacherAssignmentDistributionSummarySchema = z.object({
  distribution: AssignmentDistributionSchema,
  filterCounts: AssignmentFilterCountsSchema,
});
export type TeacherAssignmentDistributionSummary = z.infer<typeof TeacherAssignmentDistributionSummarySchema>;

export const TeacherAssignmentListItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  unitName: z.string().nullable(),
  description: z.string(),
  submissionMode: SubmissionModeSchema,
  gradingMode: GradingModeSchema,
  maxScore: z.number(),
  showRubricToStudents: z.boolean(),
  peerReviewEnabled: z.boolean(),
  peerReviewCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  distributions: z.array(TeacherAssignmentDistributionSummarySchema),
});
export type TeacherAssignmentListItem = z.infer<typeof TeacherAssignmentListItemSchema>;

export const TeacherAssignmentsResponseSchema = z.object({
  items: z.array(TeacherAssignmentListItemSchema),
});
export type TeacherAssignmentsResponse = z.infer<typeof TeacherAssignmentsResponseSchema>;

export const AnnotationPinSchema = z.object({
  id: z.string().trim().min(1).max(80),
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  text: z.string().trim().min(1).max(ASSIGNMENT_LIMITS.annotationTextMaxLength),
});
export type AnnotationPin = z.infer<typeof AnnotationPinSchema>;

export const SubmissionScanStatusSchema = z.enum([
  'pending',
  'scanning',
  'ready',
  'failed',
  'quarantined',
  'deleted',
]);
export type SubmissionScanStatus = z.infer<typeof SubmissionScanStatusSchema>;

export const SubmissionVersionSchema = z.object({
  id: z.string().uuid(),
  submissionId: z.string().uuid(),
  versionNo: z.number().int().positive(),
  uploadedBy: z.string().uuid(),
  fileName: z.string(),
  mimeType: z.string(),
  fileSizeBytes: z.number().int().nonnegative(),
  contentSha256: z.string().nullable(),
  scanStatus: SubmissionScanStatusSchema,
  scannedAt: z.string().nullable(),
  previewText: z.string().nullable(),
  studentNote: z.string().nullable(),
  rotationDeg: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  annotations: z.array(AnnotationPinSchema),
  exifStripped: z.boolean(),
  createdAt: z.string(),
});
export type SubmissionVersion = z.infer<typeof SubmissionVersionSchema>;

export const SubmissionVersionInitSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  fileSizeBytes: z.number().int().positive().max(ASSIGNMENT_LIMITS.submissionMaxBytes),
  studentNote: z.string().trim().max(500).optional(),
});
export type SubmissionVersionInitInput = z.infer<typeof SubmissionVersionInitSchema>;

export const SubmissionVersionInitResponseSchema = z.object({
  versionId: z.string().uuid(),
  submissionId: z.string().uuid(),
  uploadUrl: z.string(),
  expiresInSeconds: z.number().int().positive(),
  version: SubmissionVersionSchema,
});
export type SubmissionVersionInitResponse = z.infer<typeof SubmissionVersionInitResponseSchema>;

export const FinalizeSubmissionVersionSchema = z.object({
  contentSha256: z.string().trim().min(1).max(128).optional(),
});
export type FinalizeSubmissionVersionInput = z.infer<typeof FinalizeSubmissionVersionSchema>;

export const UpdatePreviewMarkupSchema = z.object({
  versionId: z.string().uuid(),
  rotationDeg: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  annotations: z.array(AnnotationPinSchema).max(ASSIGNMENT_LIMITS.maxAnnotations),
});
export type UpdatePreviewMarkupInput = z.infer<typeof UpdatePreviewMarkupSchema>;

export const RubricSelectionSchema = z.object({
  levelKey: RubricLevelKeySchema,
  score: z.number().min(0).max(1000),
});
export type RubricSelection = z.infer<typeof RubricSelectionSchema>;

export const RubricSelectionMapSchema = z.record(z.string(), RubricSelectionSchema);
export type RubricSelectionMap = z.infer<typeof RubricSelectionMapSchema>;

export const AiPregradeDraftSchema = z.object({
  suggestedSelections: RubricSelectionMapSchema,
  suggestedComment: z.string().trim().max(ASSIGNMENT_LIMITS.maxTeacherCommentLength),
  confidenceNote: z.string().trim().max(500).nullable().optional(),
  generatedAt: z.string().datetime(),
});
export type AiPregradeDraft = z.infer<typeof AiPregradeDraftSchema>;

export const GradingStatusSchema = z.enum(['ungraded', 'draft', 'published']);
export type GradingStatus = z.infer<typeof GradingStatusSchema>;

export const TeacherGradeRowSchema = z.object({
  gradeEntryId: z.string().uuid(),
  studentId: z.string().uuid(),
  studentName: z.string(),
  groupId: z.string().uuid().nullable(),
  groupName: z.string().nullable(),
  submissionId: z.string().uuid().nullable(),
  submissionStatus: z.enum(['submitted', 'returned']).nullable(),
  isLate: z.boolean(),
  submittedAt: z.string().nullable(),
  returnReason: z.string().nullable(),
  latestVersion: SubmissionVersionSchema.nullable(),
  versions: z.array(SubmissionVersionSchema),
  gradingStatus: GradingStatusSchema,
  rubricSelections: RubricSelectionMapSchema,
  baseScore: z.number().nullable(),
  individualAdjustment: z.number(),
  finalScore: z.number().nullable(),
  teacherComment: z.string(),
  aiPregradeDraft: AiPregradeDraftSchema.nullable(),
  gradedAt: z.string().nullable(),
});
export type TeacherGradeRow = z.infer<typeof TeacherGradeRowSchema>;

export const TeacherDistributionDetailSchema = z.object({
  distribution: AssignmentDistributionSchema,
  assignment: AssignmentSchema,
  filterCounts: AssignmentFilterCountsSchema,
  draftCount: z.number().int().nonnegative(),
  rows: z.array(TeacherGradeRowSchema),
  groups: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      representativeId: z.string().uuid().nullable(),
      memberIds: z.array(z.string().uuid()),
    }),
  ),
});
export type TeacherDistributionDetail = z.infer<typeof TeacherDistributionDetailSchema>;

export const SaveGradeDraftSchema = z.object({
  distributionId: z.string().uuid(),
  targetType: z.enum(['student', 'group']),
  targetId: z.string().uuid(),
  rubricSelections: RubricSelectionMapSchema,
  baseScore: z.number().min(0).max(1000).nullable().optional(),
  teacherComment: z.string().trim().max(ASSIGNMENT_LIMITS.maxTeacherCommentLength).default(''),
  memberAdjustments: z.record(z.string(), z.number().min(-1000).max(1000)).optional(),
});
export type SaveGradeDraftInput = z.infer<typeof SaveGradeDraftSchema>;

export const OverrideScoreWithAuditSchema = z.object({
  gradeEntryId: z.string().uuid(),
  newFinalScore: z.number().min(0).max(1000),
  reason: z.string().trim().min(2).max(200),
});
export type OverrideScoreWithAuditInput = z.infer<typeof OverrideScoreWithAuditSchema>;

export const ReturnSubmissionSchema = z.object({
  reason: z.string().trim().min(2).max(300),
});
export type ReturnSubmissionInput = z.infer<typeof ReturnSubmissionSchema>;

export const RemindMissingSchema = z.object({
  message: z.string().trim().min(1).max(300).optional(),
});
export type RemindMissingInput = z.infer<typeof RemindMissingSchema>;

export const RemindMissingResponseSchema = z.object({
  sentCount: z.number().int().nonnegative(),
  targetStudentIds: z.array(z.string().uuid()),
  lastSentAt: z.string().nullable(),
  cooldownRemainingSeconds: z.number().int().nonnegative(),
});
export type RemindMissingResponse = z.infer<typeof RemindMissingResponseSchema>;

export const PublishGradesResponseSchema = z.object({
  distributionId: z.string().uuid(),
  gradesPublishedAt: z.string(),
  publishedCount: z.number().int().nonnegative(),
});
export type PublishGradesResponse = z.infer<typeof PublishGradesResponseSchema>;

export const GradebookColumnSchema = z.object({
  distributionId: z.string().uuid(),
  assignmentId: z.string().uuid(),
  title: z.string(),
  dueAt: z.string(),
  gradingMode: GradingModeSchema,
  maxScore: z.number(),
  gradesPublishedAt: z.string().nullable(),
});
export type GradebookColumn = z.infer<typeof GradebookColumnSchema>;

export const GradebookCellSchema = z.object({
  distributionId: z.string().uuid(),
  gradeEntryId: z.string().uuid().nullable(),
  status: z.enum(['graded', 'pending', 'returned', 'missing', 'ungraded']),
  baseScore: z.number().nullable(),
  individualAdjustment: z.number(),
  finalScore: z.number().nullable(),
  gradingStatus: GradingStatusSchema,
  isMissing: z.boolean(),
  isLate: z.boolean(),
  groupId: z.string().uuid().nullable(),
  groupName: z.string().nullable(),
});
export type GradebookCell = z.infer<typeof GradebookCellSchema>;

export const GradebookStudentRowSchema = z.object({
  studentId: z.string().uuid(),
  studentName: z.string(),
  cells: z.array(GradebookCellSchema),
  totalScore: z.number(),
  averageScore: z.number().nullable(),
  submittedCount: z.number().int().nonnegative(),
  missingCount: z.number().int().nonnegative(),
});
export type GradebookStudentRow = z.infer<typeof GradebookStudentRowSchema>;

export const CourseGradebookResponseSchema = z.object({
  courseId: z.string().uuid(),
  courseName: z.string(),
  columns: z.array(GradebookColumnSchema),
  students: z.array(GradebookStudentRowSchema),
  classAverage: z.number().nullable(),
  submissionRate: z.number().min(0).max(1),
  auditLogs: z.array(
    z.object({
      id: z.string().uuid(),
      gradeEntryId: z.string().uuid(),
      studentId: z.string().uuid(),
      studentName: z.string(),
      beforeScore: z.number().nullable(),
      afterScore: z.number().nullable(),
      reason: z.string(),
      actorName: z.string(),
      createdAt: z.string(),
    }),
  ),
});
export type CourseGradebookResponse = z.infer<typeof CourseGradebookResponseSchema>;

export const AiDraftAssignmentInputSchema = z.object({
  unitName: z.string().trim().min(1).max(120),
  subject: z.string().trim().max(80).optional(),
  gradeBand: z.string().trim().max(40).optional(),
  courseId: z.string().uuid().optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type AiDraftAssignmentInput = z.infer<typeof AiDraftAssignmentInputSchema>;

export const AiDraftAssignmentOutputSchema = z.object({
  suggestedTitle: z.string().trim().min(1).max(200),
  suggestedDescription: z.string().trim().max(ASSIGNMENT_LIMITS.maxDescriptionLength),
  competencyTags: z.array(z.string().trim().min(1).max(80)).max(20),
  rubricSnapshot: RubricSnapshotSchema,
});
export type AiDraftAssignmentOutput = z.infer<typeof AiDraftAssignmentOutputSchema>;

export const AiDraftAssignmentResponseSchema = z.object({
  mode: z.enum(['ai', 'fallback']),
  message: z.string().nullable(),
  draft: AiDraftAssignmentOutputSchema,
});
export type AiDraftAssignmentResponse = z.infer<typeof AiDraftAssignmentResponseSchema>;

export const AiPregradeRequestSchema = z.object({
  targetType: z.enum(['student', 'group']),
  targetId: z.string().uuid(),
});
export type AiPregradeRequest = z.infer<typeof AiPregradeRequestSchema>;

export const AiPregradeResponseSchema = z.object({
  mode: z.enum(['ai', 'fallback']),
  message: z.string().nullable(),
  draft: AiPregradeDraftSchema,
});
export type AiPregradeResponse = z.infer<typeof AiPregradeResponseSchema>;

export const PeerReviewAssignmentStatusSchema = z.enum(['pending', 'completed']);

export const StudentPeerReviewAssignmentSchema = z.object({
  id: z.string().uuid(),
  distributionId: z.string().uuid(),
  blindLabel: z.string(),
  status: PeerReviewAssignmentStatusSchema,
  versionId: z.string().uuid().nullable(),
  versionMimeType: z.string().nullable(),
  versionFileSizeBytes: z.number().int().nonnegative().nullable(),
  anonymousScoreHidden: z.boolean(),
  assignedAt: z.string(),
  submittedAt: z.string().nullable(),
});
export type StudentPeerReviewAssignment = z.infer<typeof StudentPeerReviewAssignmentSchema>;

export const StudentPeerReviewsResponseSchema = z.object({
  distributionId: z.string().uuid(),
  peerReviewEnabled: z.boolean(),
  anonymousScoreHidden: z.boolean(),
  assignments: z.array(StudentPeerReviewAssignmentSchema),
});
export type StudentPeerReviewsResponse = z.infer<typeof StudentPeerReviewsResponseSchema>;

export const SubmitPeerReviewSchema = z.object({
  peerReviewAssignmentId: z.string().uuid(),
  rubricSelections: RubricSelectionMapSchema,
  comment: z.string().trim().min(5).max(500),
});
export type SubmitPeerReviewInput = z.infer<typeof SubmitPeerReviewSchema>;

export const PeerReviewSummaryItemSchema = z.object({
  id: z.string().uuid(),
  distributionId: z.string().uuid(),
  blindLabel: z.string(),
  reviewerStudentId: z.string().uuid(),
  reviewerName: z.string(),
  targetSubmissionId: z.string().uuid(),
  status: PeerReviewAssignmentStatusSchema,
  review: z
    .object({
      id: z.string().uuid(),
      rubricSelections: RubricSelectionMapSchema,
      comment: z.string(),
      submittedAt: z.string(),
      isOutlierFlagged: z.boolean(),
      isExcluded: z.boolean(),
      excludedReason: z.string().nullable(),
    })
    .nullable(),
});
export type PeerReviewSummaryItem = z.infer<typeof PeerReviewSummaryItemSchema>;

export const TeacherPeerReviewSummarySchema = z.object({
  distributionId: z.string().uuid(),
  validSubmissionCount: z.number().int().nonnegative(),
  anonymousScoreHidden: z.boolean(),
  assignments: z.array(PeerReviewSummaryItemSchema),
});
export type TeacherPeerReviewSummary = z.infer<typeof TeacherPeerReviewSummarySchema>;

export const ExcludePeerReviewSchema = z.object({
  isExcluded: z.boolean(),
  excludedReason: z.string().trim().max(200).optional(),
});
export type ExcludePeerReviewInput = z.infer<typeof ExcludePeerReviewSchema>;

export const PublishedGradeForStudentSchema = z.object({
  rubricSelections: RubricSelectionMapSchema,
  baseScore: z.number().nullable(),
  individualAdjustment: z.number(),
  finalScore: z.number().nullable(),
  teacherComment: z.string(),
  gradedAt: z.string().nullable(),
});
export type PublishedGradeForStudent = z.infer<typeof PublishedGradeForStudentSchema>;

export const StudentAssignmentListItemSchema = z.object({
  distributionId: z.string().uuid(),
  assignmentId: z.string().uuid(),
  courseId: z.string().uuid(),
  courseName: z.string(),
  title: z.string(),
  unitName: z.string().nullable(),
  description: z.string(),
  dueAt: z.string(),
  allowLate: z.boolean(),
  isLate: z.boolean(),
  maxScore: z.number().optional(),
  published: z.boolean(),
  gradesPublishedAt: z.string().nullable(),
  submissionStatus: z.enum(['submitted', 'returned']).nullable(),
  isMissing: z.boolean(),
  returnReason: z.string().nullable(),
  showRubricToStudents: z.boolean(),
  rubricSnapshot: RubricSnapshotSchema.nullable(),
  peerReviewEnabled: z.boolean(),
  finalScore: z.number().nullable(),
  teacherComment: z.string().nullable(),
  latestVersion: SubmissionVersionSchema.nullable(),
});
export type StudentAssignmentListItem = z.infer<typeof StudentAssignmentListItemSchema>;

export const StudentAssignmentsResponseSchema = z.object({
  items: z.array(StudentAssignmentListItemSchema),
});
export type StudentAssignmentsResponse = z.infer<typeof StudentAssignmentsResponseSchema>;

export const StudentAssignmentDetailSchema = z.object({
  item: StudentAssignmentListItemSchema,
  attachments: z.array(AssignmentAttachmentSchema),
  competencyTags: z.array(z.string()),
  versions: z.array(SubmissionVersionSchema),
  publishedGrade: PublishedGradeForStudentSchema.nullable(),
});
export type StudentAssignmentDetail = z.infer<typeof StudentAssignmentDetailSchema>;

export const ExportAssignmentPortfolioResponseSchema = z.object({
  artifactId: z.string().uuid(),
  mode: z.enum(['created', 'updated', 'existing']),
});
export type ExportAssignmentPortfolioResponse = z.infer<typeof ExportAssignmentPortfolioResponseSchema>;

export const ParentAssignmentSummarySchema = z.object({
  distributionId: z.string().uuid(),
  assignmentId: z.string().uuid(),
  courseId: z.string().uuid(),
  courseName: z.string(),
  title: z.string(),
  dueAt: z.string(),
  maxScore: z.number().optional(),
  gradesPublishedAt: z.string().nullable(),
  published: z.boolean(),
  submissionStatus: z.enum(['submitted', 'late', 'missing', 'returned']),
  finalScore: z.number().nullable(),
  teacherComment: z.string().nullable(),
  rubricSelections: RubricSelectionMapSchema.nullable().optional(),
  showRubricToStudents: z.boolean(),
  rubricSnapshot: RubricSnapshotSchema.nullable(),
});
export type ParentAssignmentSummary = z.infer<typeof ParentAssignmentSummarySchema>;

export const ParentAssignmentsResponseSchema = z.object({
  studentId: z.string().uuid(),
  studentName: z.string(),
  items: z.array(ParentAssignmentSummarySchema),
});
export type ParentAssignmentsResponse = z.infer<typeof ParentAssignmentsResponseSchema>;

export const DEFAULT_RUBRIC_LEVEL_LABELS = {
  excellent: '優良',
  proficient: '精熟',
  basic: '基礎',
  needs_improvement: '待加強',
} as const;

export const DEFAULT_RUBRIC_LEVEL_SCORES = {
  excellent: 4,
  proficient: 3,
  basic: 2,
  needs_improvement: 1,
} as const;

/** AI 降級或前端初始表單使用之可編輯 3 向度×4 級制預設草稿。 */
export function buildDefaultRubricSnapshot(subject?: string): RubricSnapshot {
  const makeLevels = (descriptions: [string, string, string, string]) =>
    (['excellent', 'proficient', 'basic', 'needs_improvement'] as const).map((key, index) => ({
      key,
      label: DEFAULT_RUBRIC_LEVEL_LABELS[key],
      score: DEFAULT_RUBRIC_LEVEL_SCORES[key],
      description: descriptions[index]!,
    }));
  return {
    showScoreToStudents: true,
    criteria: [
      {
        id: 'criterion-understanding',
        title: subject ? `${subject}理解與探究` : '理解與探究',
        levels: makeLevels([
          '能完整說明核心概念並主動提出延伸探究問題。',
          '能正確說明核心概念並完成探究任務。',
          '能大致說明核心概念，探究步驟仍需引導。',
          '核心概念理解不足，需要教師重新說明與協助。',
        ]),
      },
      {
        id: 'criterion-application',
        title: '實作與表達',
        levels: makeLevels([
          '作品精確完成任務，表達清楚且具原創性。',
          '作品正確完成任務，表達完整。',
          '作品大致完成任務，部分細節或表達待補強。',
          '作品未完成主要任務，需要重新修正。',
        ]),
      },
      {
        id: 'criterion-reflection',
        title: '反思與修正',
        levels: makeLevels([
          '能深入檢視成果並提出具體可行的改進方案。',
          '能說明學習收穫與可改進之處。',
          '能簡略記錄學習心得，反思較表面。',
          '未呈現反思或改進想法。',
        ]),
      },
    ],
  };
}

export const RubricTemplatesResponseSchema = z.object({
  items: z.array(RubricTemplateSchema),
});
export type RubricTemplatesResponse = z.infer<typeof RubricTemplatesResponseSchema>;

export const FinalizeSubmissionVersionResponseSchema = z.object({
  id: z.string().uuid(),
  status: SubmissionScanStatusSchema,
  version: SubmissionVersionSchema,
  enqueue: z.boolean(),
});
export type FinalizeSubmissionVersionResponse = z.infer<typeof FinalizeSubmissionVersionResponseSchema>;

export const SubmissionDownloadResponseSchema = z.object({
  url: z.string(),
  expiresInSeconds: z.number().int().positive(),
  fileName: z.string(),
});
export type SubmissionDownloadResponse = z.infer<typeof SubmissionDownloadResponseSchema>;

export const GradeEntrySummarySchema = z.object({
  gradeEntryId: z.string().uuid(),
  studentId: z.string().uuid(),
  gradingStatus: GradingStatusSchema,
  baseScore: z.number().nullable(),
  individualAdjustment: z.number(),
  finalScore: z.number().nullable(),
  teacherComment: z.string(),
});
export type GradeEntrySummary = z.infer<typeof GradeEntrySummarySchema>;

export const SaveGradeDraftResponseSchema = z.object({
  distributionId: z.string().uuid(),
  updatedStudentIds: z.array(z.string().uuid()),
  entries: z.array(GradeEntrySummarySchema),
});
export type SaveGradeDraftResponse = z.infer<typeof SaveGradeDraftResponseSchema>;

export const ReturnSubmissionResponseSchema = z.object({
  id: z.string().uuid(),
  status: z.literal('returned'),
  returnReason: z.string(),
  returnedAt: z.string(),
});
export type ReturnSubmissionResponse = z.infer<typeof ReturnSubmissionResponseSchema>;

export const OverrideGradeResponseSchema = z.object({
  gradeEntryId: z.string().uuid(),
  finalScore: z.number(),
  individualAdjustment: z.number(),
  auditLogId: z.string().uuid(),
});
export type OverrideGradeResponse = z.infer<typeof OverrideGradeResponseSchema>;

export const PeerReviewAllocateResponseSchema = z.object({
  distributionId: z.string().uuid(),
  validSubmissionCount: z.number().int().nonnegative(),
  allocatedCount: z.number().int().nonnegative(),
  reviewerCount: z.number().int().nonnegative(),
  anonymousScoreHidden: z.boolean(),
});
export type PeerReviewAllocateResponse = z.infer<typeof PeerReviewAllocateResponseSchema>;

export const SubmitPeerReviewResponseSchema = z.object({
  id: z.string().uuid(),
  peerReviewAssignmentId: z.string().uuid(),
  isOutlierFlagged: z.boolean(),
  status: z.literal('completed'),
});
export type SubmitPeerReviewResponse = z.infer<typeof SubmitPeerReviewResponseSchema>;

export const ExcludePeerReviewResponseSchema = z.object({
  id: z.string().uuid(),
  isExcluded: z.boolean(),
  excludedReason: z.string().nullable(),
});
export type ExcludePeerReviewResponse = z.infer<typeof ExcludePeerReviewResponseSchema>;

export const AssignmentAttachmentInitSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  fileSizeBytes: z.number().int().positive().max(ASSIGNMENT_LIMITS.submissionMaxBytes),
});
export type AssignmentAttachmentInitInput = z.infer<typeof AssignmentAttachmentInitSchema>;

export const AssignmentAttachmentInitResponseSchema = z.object({
  attachmentId: z.string().uuid(),
  originalKey: z.string(),
  uploadUrl: z.string(),
  expiresInSeconds: z.number().int().positive(),
});
export type AssignmentAttachmentInitResponse = z.infer<typeof AssignmentAttachmentInitResponseSchema>;

export const AssignmentAttachmentDownloadResponseSchema = z.object({
  url: z.string(),
  expiresInSeconds: z.number().int().positive(),
  fileName: z.string(),
});
export type AssignmentAttachmentDownloadResponse = z.infer<typeof AssignmentAttachmentDownloadResponseSchema>;
