import { z } from 'zod';
import { LessonASTSchema } from './lesson-ast.js';
import { FieldGuestStatusSchema, NodeRoleSchema, SessionStatusSchema } from './ws-protocol.js';
import { SessionAuditPolicySchema, SessionDeliveryModeSchema } from './m7-8.js';

export const ContentLicenseSchema = z.enum([
  'cc_by',
  'cc_by_sa',
  'cc_by_nc_sa',
  'all_rights_reserved',
]);

export const LessonVisibilitySchema = z.enum(['private', 'org_plc', 'public']);
export const UserRoleSchema = z.enum([
  'super_admin',
  'org_admin',
  'teacher',
  'student',
  'parent',
]);

export type UserRole = z.infer<typeof UserRoleSchema>;

export const EmailSchema = z.string().email();
export const OrgSlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '機構代號僅允許小寫英數與連字號');

export const RegisterSchema = z.object({
  orgName: z.string().min(1),
  orgSlug: OrgSlugSchema,
  email: EmailSchema,
  password: z.string().min(8),
  displayName: z.string().min(1),
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1),
});

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  email: EmailSchema,
  displayName: z.string().min(1),
  role: UserRoleSchema,
});

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: AuthUserSchema,
});

export const CreateLessonSchema = z.object({
  title: z.string().trim().min(1),
  subject: z.string().min(1),
  gradeBand: z.string().min(1),
  visibility: LessonVisibilitySchema.default('private'),
  contentLicense: ContentLicenseSchema.default('cc_by_sa'),
  ast: LessonASTSchema,
});

export const UpdateLessonSchema = CreateLessonSchema.partial();

export const LessonSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  authorId: z.string().min(1),
  title: z.string().min(1),
  subject: z.string().min(1),
  gradeBand: z.string().min(1),
  visibility: LessonVisibilitySchema,
  contentLicense: ContentLicenseSchema,
  version: z.number().int().positive(),
  ast: LessonASTSchema,
  forkedFromId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AdminOrgSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  plan: z.enum(['self_hosted', 'free_edu', 'hosted_ai']),
  createdAt: z.string(),
});

export const AdminUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  displayName: z.string().min(1),
  role: UserRoleSchema,
  oidcProvider: z.string().nullable(),
  createdAt: z.string(),
});

export const AdminLessonCountsSchema = z.object({
  private: z.number().int().nonnegative(),
  orgPlc: z.number().int().nonnegative(),
  public: z.number().int().nonnegative(),
});

export const AdminSessionSummarySchema = z.object({
  id: z.string().min(1),
  status: SessionStatusSchema,
  joinCode: z.string().min(1),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});

export const AdminOverviewSchema = z.object({
  viewerId: z.string().min(1),
  viewerRole: UserRoleSchema,
  org: AdminOrgSchema,
  users: z.array(AdminUserSchema),
  lessonCounts: AdminLessonCountsSchema,
  recentSessions: z.array(AdminSessionSummarySchema),
});

export type AdminOverview = z.infer<typeof AdminOverviewSchema>;
export type AdminOrg = z.infer<typeof AdminOrgSchema>;
export type AdminUser = z.infer<typeof AdminUserSchema>;

export const AdminOrgListSchema = z.object({
  orgs: z.array(AdminOrgSchema),
});

export const AuthMeResponseSchema = z.object({
  user: AuthUserSchema,
  org: AdminOrgSchema,
});


export const UpdateUserRoleSchema = z.object({
  role: z.enum(['org_admin', 'teacher', 'student', 'parent']),
});

export const CreateUserByAdminSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  displayName: z.string().trim().min(1),
  role: z.enum(['teacher', 'student', 'parent']),
  password: z.string().min(8),
});
export type CreateUserByAdminInput = z.infer<typeof CreateUserByAdminSchema>;


export const CourseRoleSchema = z.enum(['teacher', 'co_teacher', 'student']);
export type CourseRole = z.infer<typeof CourseRoleSchema>;

export const CreateCourseSchema = z.object({
  name: z.string().trim().min(1),
  subject: z.string().trim().min(1),
  gradeBand: z.string().trim().min(1),
  academicTerm: z.string().trim().min(1),
});

export const UpdateCourseSchema = CreateCourseSchema.partial();

export const CourseMemberSchema = z.object({
  userId: z.string().min(1),
  displayName: z.string().min(1),
  // 學生視角下其他同學的 Email 會被遮蔽為 null
  email: z.string().min(1).nullable(),
  courseRole: CourseRoleSchema,
  enrolledAt: z.string(),
});

export const AddCourseMemberSchema = z.object({
  userId: z.string().uuid(),
  courseRole: CourseRoleSchema.default('student'),
});

export const EnrollByCodeSchema = z.object({
  enrollCode: z.string().regex(/^[A-Z0-9]{6}$/, '班級加入碼必須是 6 位大寫英數'),
});

export const CourseSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  name: z.string().min(1),
  subject: z.string().min(1),
  gradeBand: z.string().min(1),
  academicTerm: z.string().min(1),
  enrollCode: z.string().regex(/^[A-Z0-9]{6}$/).nullable(),
  createdBy: z.string().min(1),
  archivedAt: z.string().nullable(),
  memberCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const EnrollCourseResponseSchema = CourseSchema.extend({
  courseRole: CourseRoleSchema,
});

export const CourseDetailSchema = CourseSchema.extend({
  members: z.array(CourseMemberSchema),
});

export const ParentLinkStatusSchema = z.enum(['pending', 'approved', 'revoked']);
export type ParentLinkStatus = z.infer<typeof ParentLinkStatusSchema>;

export const ParentLinkSchema = z.object({
  id: z.string().min(1),
  orgId: z.string().min(1),
  parentUserId: z.string().min(1),
  parentDisplayName: z.string().min(1),
  parentEmail: z.string().min(1),
  studentUserId: z.string().min(1),
  // 家長自行申請且尚未核准時，後端會遮蔽學生姓名與 Email（防枚舉）
  studentDisplayName: z.string().min(1).nullable(),
  studentEmail: z.string().min(1).nullable(),
  status: ParentLinkStatusSchema,
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  createdAt: z.string(),
});

// 家長自行申請時 parent 參照由登入身分決定（後端強制為本人），故僅要求學生參照；
// 管理員代申請時後端會要求提供 parentUserId 或 parentEmail
export const CreateParentLinkSchema = z
  .object({
    parentUserId: z.string().uuid().optional(),
    parentEmail: EmailSchema.optional(),
    studentUserId: z.string().uuid().optional(),
    studentEmail: EmailSchema.optional(),
  })
  .refine((value) => Boolean(value.studentUserId || value.studentEmail), {
    message: '請提供學生使用者 ID 或電子郵件',
    path: ['studentUserId'],
  });

export const ReviewParentLinkSchema = z.object({
  status: z.enum(['approved', 'revoked']),
});

export const CreateSessionSchema = z.object({
  lessonId: z.string().min(1),
  courseId: z.string().uuid().optional(),
  scheduledAt: z.string().datetime().optional(),
  startMode: z.enum(['live', 'pre_class', 'scheduled']).default('live'),
  deliveryMode: SessionDeliveryModeSchema.default('general'),
  auditPolicy: SessionAuditPolicySchema.default('enrolled_only'),
  isTestFixture: z.boolean().optional(),
});

export const SessionGroupInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  participantIds: z.array(z.string().min(1)).default([]),
});

export const ReplaceSessionGroupsSchema = z.object({
  groups: z.array(SessionGroupInputSchema).max(12),
});

export const SessionGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
  participantIds: z.array(z.string().min(1)),
});

export const SessionGroupsResponseSchema = z.object({
  groups: z.array(SessionGroupSchema),
});

export const WhiteboardDocumentSchema = z.object({
  blockId: z.string().min(1),
  title: z.string().min(1),
  mode: z.enum(['class', 'group', 'individual']),
  scope: z.enum(['class', 'group', 'individual']),
  scopeId: z.string(),
  documentName: z.string().min(1),
  readOnly: z.boolean(),
  groupId: z.string().min(1).nullable().optional(),
  groupName: z.string().min(1).optional(),
});

export const WhiteboardDocumentsResponseSchema = z.object({
  sessionId: z.string().min(1),
  documents: z.array(WhiteboardDocumentSchema),
  myGroupId: z.string().min(1).nullable(),
  groups: z.array(SessionGroupSchema),
});

export const MEDIA_UPLOAD_PURPOSES = ['attachment', 'whiteboard_export'] as const;
export const MediaUploadPurposeSchema = z.enum(MEDIA_UPLOAD_PURPOSES);
export type MediaUploadPurpose = z.infer<typeof MediaUploadPurposeSchema>;

export const CreateMediaUploadSchema = z
  .object({
    sessionId: z.string().min(1),
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
    sizeBytes: z.number().int().positive().max(15 * 1024 * 1024),
    purpose: MediaUploadPurposeSchema.default('attachment'),
    caption: z.string().trim().min(1).max(200).optional(),
  })
  .refine((value) => value.mimeType !== 'application/pdf' || value.purpose === 'whiteboard_export', {
    message: 'PDF 僅用於匯出白板電子紀錄',
    path: ['purpose'],
  });

export const MediaUploadTicketSchema = z.object({
  assetId: z.string().min(1),
  uploadUrl: z.string().url(),
  key: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
});

export const MediaModerationStatusSchema = z.enum(['pending', 'approved', 'rejected']);
export const MediaRetentionPolicySchema = z.enum(['standard', 'extended', 'legal_hold']);

export const ModerateMediaSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().max(500).optional(),
});

export const UpdateMediaRetentionSchema = z.object({
  policy: MediaRetentionPolicySchema,
});

export const MediaAssetSchema = z.object({
  id: z.string().min(1),
  status: z.enum([
    'pending',
    'scanning',
    'processing',
    'ready',
    'failed',
    'quarantined',
    'deleted',
  ]),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  url: z.string().url().nullable(),
  exifStripped: z.boolean(),
  coarseGps: z.record(z.string(), z.number()).nullable(),
  moderationStatus: MediaModerationStatusSchema,
  moderationReason: z.string().nullable(),
  retentionPolicy: MediaRetentionPolicySchema,
  expiresAt: z.string().datetime().nullable().optional(),
});

export const PairProjectorSchema = z.object({
  pairingCode: z.string().regex(/^[0-9]{6}$/, '投影配對碼必須是 6 位數字'),
});

export const JoinSessionSchema = z.object({
  joinCode: z.string().regex(/^[A-Z0-9]{6}$/, '課堂代碼必須是 6 位大寫英數'),
  displayName: z.string().trim().min(1).max(40).optional(),
  inPhysicalRoom: z.boolean().default(true),
});

export const SessionCreationResponseSchema = z.object({
  sessionId: z.string().min(1),
  joinCode: z.string().regex(/^[A-Z0-9]{6}$/),
  pairingCode: z.string().regex(/^[0-9]{6}$/),
  wsToken: z.string().min(1),
  participantId: z.string().min(1),
  status: SessionStatusSchema,
  activeBlockId: z.string().min(1).nullable(),
  deliveryMode: SessionDeliveryModeSchema.optional(),
  auditPolicy: SessionAuditPolicySchema.optional(),
  auditCode: z.string().regex(/^[0-9]{6}$/).nullable().optional(),
});

export const PreClassOptionCountSchema = z.object({
  index: z.number().int().nonnegative(),
  label: z.string().min(1),
  count: z.number().int().nonnegative(),
});

export const PreClassQuestionSummarySchema = z.object({
  questionId: z.string().min(1),
  prompt: z.string().min(1),
  kind: z.enum(['single_choice', 'multi_choice', 'short_text']),
  responseCount: z.number().int().nonnegative(),
  correctCount: z.number().int().nonnegative(),
  optionCounts: z.array(PreClassOptionCountSchema).optional(),
});

export const PreClassBlockSummarySchema = z.object({
  blockId: z.string().min(1),
  title: z.string().min(1),
  submittedCount: z.number().int().nonnegative(),
  questions: z.array(PreClassQuestionSummarySchema),
});

export type PreClassOptionCount = z.infer<typeof PreClassOptionCountSchema>;
export type PreClassQuestionSummary = z.infer<typeof PreClassQuestionSummarySchema>;
export type PreClassBlockSummary = z.infer<typeof PreClassBlockSummarySchema>;

export const PreClassSummarySchema = z.object({
  sessionId: z.string().min(1),
  status: SessionStatusSchema,
  studentCount: z.number().int().nonnegative(),
  submittedStudentCount: z.number().int().nonnegative(),
  blocks: z.array(PreClassBlockSummarySchema),
});

export type PreClassSummary = z.infer<typeof PreClassSummarySchema>;

export const PairProjectorResponseSchema = z.object({
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: NodeRoleSchema,
  wsToken: z.string().min(1),
});

export const JoinSessionResponseSchema = z.object({
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: NodeRoleSchema,
  anonAlias: z.string().min(1),
  wsToken: z.string().min(1),
});


export const UpdateSessionStatusSchema = z.object({
  status: z.enum(['pre_class', 'live', 'paused', 'ended']),
});

export const SessionListItemSchema = z.object({
  id: z.string().min(1),
  lessonId: z.string().min(1),
  lessonTitle: z.string().min(1),
  courseId: z.string().min(1).nullable(),
  courseName: z.string().min(1).nullable(),
  status: SessionStatusSchema,
  joinCode: z.string().min(1),
  activeBlockId: z.string().nullable().optional(),
  scheduledAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const EnterSessionResponseSchema = z.object({
  sessionId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: NodeRoleSchema,
  wsToken: z.string().min(1),
  status: SessionStatusSchema,
  activeBlockId: z.string().nullable(),
  anonAlias: z.string().min(1),
  displayName: z.string().min(1),
});

export const ParentChildSummarySchema = z.object({
  studentUserId: z.string().min(1),
  displayName: z.string().min(1),
  courses: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      subject: z.string().min(1),
      gradeBand: z.string().min(1),
      academicTerm: z.string().min(1),
    }),
  ),
  recentSessions: z.array(SessionListItemSchema),
});

export const ParentOverviewSchema = z.object({
  children: z.array(ParentChildSummarySchema),
});

export const SessionSummarySchema = z.object({
  id: z.string().min(1),
  lessonId: z.string().min(1),
  status: SessionStatusSchema,
  joinCode: z.string().min(1),
  activeBlockId: z.string().min(1).nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});


export type EnrollByCodeInput = z.infer<typeof EnrollByCodeSchema>;
export type AddCourseMemberInput = z.infer<typeof AddCourseMemberSchema>;

export const SessionListQuerySchema = z.object({
  courseId: z.string().uuid().optional(),
  status: SessionStatusSchema.optional(),
});
export type SessionListQuery = z.infer<typeof SessionListQuerySchema>;

export type Course = z.infer<typeof CourseSchema>;
export type CourseMember = z.infer<typeof CourseMemberSchema>;
export type CreateCourseInput = z.infer<typeof CreateCourseSchema>;
export type UpdateCourseInput = z.infer<typeof UpdateCourseSchema>;
export type EnrollCourseResponse = z.infer<typeof EnrollCourseResponseSchema>;
export type CourseDetail = z.infer<typeof CourseDetailSchema>;
export type ParentLink = z.infer<typeof ParentLinkSchema>;
export type CreateParentLinkInput = z.infer<typeof CreateParentLinkSchema>;
export type ReviewParentLinkInput = z.infer<typeof ReviewParentLinkSchema>;
export type ParentChildSummary = z.infer<typeof ParentChildSummarySchema>;
export type ParentOverview = z.infer<typeof ParentOverviewSchema>;
export type SessionListItem = z.infer<typeof SessionListItemSchema>;
export type UpdateSessionStatusInput = z.infer<typeof UpdateSessionStatusSchema>;
export type EnterSessionResponse = z.infer<typeof EnterSessionResponseSchema>;
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type ContentLicense = z.infer<typeof ContentLicenseSchema>;
export type Lesson = z.infer<typeof LessonSchema>;
export type CreateLessonInput = z.infer<typeof CreateLessonSchema>;
export type UpdateLessonInput = z.infer<typeof UpdateLessonSchema>;
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;
export type PairProjectorInput = z.infer<typeof PairProjectorSchema>;
export type JoinSessionInput = z.infer<typeof JoinSessionSchema>;
export type SessionCreationResponse = z.infer<typeof SessionCreationResponseSchema>;
export type PairProjectorResponse = z.infer<typeof PairProjectorResponseSchema>;
export type JoinSessionResponse = z.infer<typeof JoinSessionResponseSchema>;
export type SessionGroupInput = z.infer<typeof SessionGroupInputSchema>;
export type ReplaceSessionGroupsInput = z.infer<typeof ReplaceSessionGroupsSchema>;
export type SessionGroup = z.infer<typeof SessionGroupSchema>;
export type SessionGroupsResponse = z.infer<typeof SessionGroupsResponseSchema>;
export type WhiteboardDocument = z.infer<typeof WhiteboardDocumentSchema>;
export type WhiteboardDocumentsResponse = z.infer<typeof WhiteboardDocumentsResponseSchema>;
export type CreateMediaUploadInput = z.infer<typeof CreateMediaUploadSchema>;
export type MediaUploadTicket = z.infer<typeof MediaUploadTicketSchema>;
export type MediaAsset = z.infer<typeof MediaAssetSchema>;
export type MediaModerationStatus = z.infer<typeof MediaModerationStatusSchema>;
export type MediaRetentionPolicy = z.infer<typeof MediaRetentionPolicySchema>;
export type ModerateMediaInput = z.infer<typeof ModerateMediaSchema>;
export type UpdateMediaRetentionInput = z.infer<typeof UpdateMediaRetentionSchema>;

// ---- M5 教案工坊：課綱 RAG 與公開教案 Fork ----

export const CurriculumSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(40).optional(),
  stage: z.string().trim().min(1).max(20).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});
export type CurriculumSearchQuery = z.infer<typeof CurriculumSearchQuerySchema>;

export const CurriculumStandardSchema = z.object({
  id: z.string(),
  code: z.string(),
  subject: z.string(),
  stage: z.string(),
  domain: z.string().nullable(),
  text: z.string(),
  score: z.number(),
});
export type CurriculumStandard = z.infer<typeof CurriculumStandardSchema>;

export const CurriculumSearchResponseSchema = z.object({
  query: z.string(),
  mode: z.enum(['vector', 'lexical']),
  results: CurriculumStandardSchema.array(),
});
export type CurriculumSearchResponse = z.infer<typeof CurriculumSearchResponseSchema>;

export const ForkLessonSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  contentLicense: z
    .enum(['cc_by', 'cc_by_sa', 'cc_by_nc_sa', 'all_rights_reserved'])
    .optional(),
});
export type ForkLessonInput = z.infer<typeof ForkLessonSchema>;

export const PublicLessonSchema = z.object({
  id: z.string(),
  title: z.string(),
  subject: z.string(),
  gradeBand: z.string(),
  contentLicense: z.enum(['cc_by', 'cc_by_sa', 'cc_by_nc_sa', 'all_rights_reserved']),
  forkedFromId: z.string().nullable(),
  version: z.number(),
  updatedAt: z.string(),
});
export type PublicLesson = z.infer<typeof PublicLessonSchema>;

export const LessonForkNodeSchema = z.object({
  id: z.string(),
  title: z.string(),
  contentLicense: z.enum(['cc_by', 'cc_by_sa', 'cc_by_nc_sa', 'all_rights_reserved']),
  forkedFromId: z.string().nullable(),
  updatedAt: z.string(),
});
export type LessonForkNode = z.infer<typeof LessonForkNodeSchema>;

// ---- M5-B 教案工坊：三階鷹架生成 ----

export const ScaffoldTierSchema = z.object({
  scaffold: z.string().min(1),
  standard: z.string().min(1),
  challenge: z.string().min(1),
});
export type ScaffoldTier = z.infer<typeof ScaffoldTierSchema>;

export const ScaffoldRequestSchema = z.object({
  topic: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(40).optional(),
  stage: z.string().trim().min(1).max(20).optional(),
  curriculumCodes: z.array(z.string().trim().min(1)).max(8).default([]),
});
export type ScaffoldRequest = z.infer<typeof ScaffoldRequestSchema>;

export const ScaffoldResponseSchema = z.object({
  topic: z.string(),
  tiers: ScaffoldTierSchema,
  mode: z.enum(['ai', 'template']),
  rationale: z.string(),
});
export type ScaffoldResponse = z.infer<typeof ScaffoldResponseSchema>;

// ---- M5-C 舊教案匯入（草案 → 教師確認套用） ----

export const LessonImportAllowedMimeTypes = [
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/pdf',
] as const;

export const LessonImportInitSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: z.enum(LessonImportAllowedMimeTypes),
  sizeBytes: z.number().int().positive().max(30 * 1024 * 1024),
});
export type LessonImportInitInput = z.infer<typeof LessonImportInitSchema>;

export const LessonImportChunkParamsSchema = z.object({
  id: z.string().uuid(),
  offset: z.coerce.number().int().nonnegative(),
});

export const LessonImportDraftSchema = z.object({
  title: z.string().min(1),
  subject: z.string().min(1),
  gradeBand: z.string().min(1),
  ast: LessonASTSchema,
  mode: z.enum(['ai', 'fallback']),
  notes: z.string().optional(),
});
export type LessonImportDraft = z.infer<typeof LessonImportDraftSchema>;

export const LessonImportStatusSchema = z.object({
  id: z.string().uuid(),
  filename: z.string(),
  status: z.enum(['uploading', 'queued', 'processing', 'draft', 'failed', 'applied']),
  error: z.string().nullable(),
  pageCount: z.number().int().nullable(),
  draft: LessonImportDraftSchema.nullable(),
});
export type LessonImportStatus = z.infer<typeof LessonImportStatusSchema>;

// ---- M4 外景採集 ----
export const FieldUploadAllowedMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/webm',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/x-m4a',
] as const;

export const InitFieldUploadSchema = z.object({
  sessionId: z.string().min(1),
  mimeType: z
    .string()
    .transform((value) => value.split(';')[0]!.trim().toLowerCase())
    .refine((value) => (FieldUploadAllowedMimeTypes as readonly string[]).includes(value), {
      message: '不支援的素材格式',
    }),
  totalBytes: z.number().int().positive().max(200 * 1024 * 1024),
  caption: z.string().trim().max(200).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type InitFieldUploadInput = z.infer<typeof InitFieldUploadSchema>;

export const InitFieldUploadResponseSchema = z.object({
  assetId: z.string().min(1),
  chunkSize: z.number().int().positive(),
  receivedBytes: z.number().int().nonnegative(),
});
export type InitFieldUploadResponse = z.infer<typeof InitFieldUploadResponseSchema>;

export const FieldUploadStatusSchema = z.object({
  assetId: z.string().min(1),
  receivedBytes: z.number().int().nonnegative(),
  totalBytes: z.number().int().positive(),
  complete: z.boolean(),
});
export type FieldUploadStatus = z.infer<typeof FieldUploadStatusSchema>;

export const FieldAssetItemSchema = z.object({
  assetId: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  caption: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  createdAt: z.string(),
  downloadUrl: z.string().nullable(),
});
export type FieldAssetItem = z.infer<typeof FieldAssetItemSchema>;

// ---- P0-1 實景外拍即時直播節點（Field-Trip Guest Stream） ----

export const FieldGuestCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, '邀請碼須為 6 位數字');

export const CreateFieldGuestInviteSchema = z.object({
  ttlMinutes: z.number().int().min(1).max(30).optional(),
});
export type CreateFieldGuestInviteInput = z.infer<typeof CreateFieldGuestInviteSchema>;

export const FieldGuestInviteSchema = z.object({
  id: z.string().uuid(),
  code: FieldGuestCodeSchema,
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type FieldGuestInvite = z.infer<typeof FieldGuestInviteSchema>;

export const CreateFieldGuestInviteResponseSchema = FieldGuestInviteSchema.extend({
  /** 原始邀請連結憑證；僅在建立當次回應出現，DB 只存雜湊。 */
  token: z.string().min(1),
  invitePath: z.string().min(1),
});
export type CreateFieldGuestInviteResponse = z.infer<
  typeof CreateFieldGuestInviteResponseSchema
>;

export const FieldGuestStreamItemSchema = z.object({
  guestId: z.string().uuid(),
  guestLabel: z.string().min(1),
  status: FieldGuestStatusSchema,
  livekitIdentity: z.string().min(1),
  approvedAt: z.string().nullable(),
  disconnectedAt: z.string().nullable(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type FieldGuestStreamItem = z.infer<typeof FieldGuestStreamItemSchema>;

export const FieldGuestStateResponseSchema = z.object({
  invites: z.array(FieldGuestInviteSchema),
  guests: z.array(FieldGuestStreamItemSchema),
});
export type FieldGuestStateResponse = z.infer<typeof FieldGuestStateResponseSchema>;

export const FieldGuestJoinSchema = z
  .object({
    code: z.string().trim().max(12).optional(),
    token: z.string().trim().max(200).optional(),
    guestLabel: z.string().trim().min(1).max(40),
  })
  .refine((value) => Boolean(value.code) || Boolean(value.token), {
    message: '請輸入邀請碼或使用邀請連結',
  });
export type FieldGuestJoinInput = z.infer<typeof FieldGuestJoinSchema>;

export const FieldGuestLiveKitSchema = z.object({
  url: z.string().min(1),
  token: z.string().min(1),
  roomName: z.string().min(1),
  expiresAt: z.string(),
  canPublish: z.boolean(),
  turnTlsEnabled: z.boolean().optional(),
});
export type FieldGuestLiveKit = z.infer<typeof FieldGuestLiveKitSchema>;

export const FieldGuestJoinResponseSchema = z.object({
  guestId: z.string().uuid(),
  sessionId: z.string().uuid(),
  guestLabel: z.string().min(1),
  anonAlias: z.string().min(1),
  status: z.literal('waiting_preview'),
  wsToken: z.string().min(1),
  expiresAt: z.string(),
  livekit: FieldGuestLiveKitSchema.nullable(),
});
export type FieldGuestJoinResponse = z.infer<typeof FieldGuestJoinResponseSchema>;

// ---- M5-D 防灌水計量與影響力證明 ----

const ImpactPeriodSchema = z
  .object({
    periodStart: z.string().refine((value) => !Number.isNaN(Date.parse(value)), '起始日期無效'),
    periodEnd: z.string().refine((value) => !Number.isNaN(Date.parse(value)), '結束日期無效'),
  })
  .refine((value) => Date.parse(value.periodStart) < Date.parse(value.periodEnd), {
    message: '結束日期需晚於起始日期',
  })
  .refine(
    (value) =>
      Date.parse(value.periodEnd) - Date.parse(value.periodStart) <= 366 * 24 * 60 * 60 * 1000,
    { message: '證明期間不得超過一年' },
  );

export const ImpactAttestationCreateSchema = ImpactPeriodSchema;
export type ImpactAttestationCreateInput = z.infer<typeof ImpactAttestationCreateSchema>;

export const ImpactAttestationStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['queued', 'processing', 'ready', 'failed']),
  periodStart: z.string(),
  periodEnd: z.string(),
  error: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()).nullable(),
  signature: z.string().nullable(),
  publicKey: z.string().nullable(),
  pdfSha256: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  verifyUrl: z.string(),
});
export type ImpactAttestationStatus = z.infer<typeof ImpactAttestationStatusSchema>;

export const ImpactVerificationSchema = z.object({
  attestationId: z.string().uuid(),
  payload: z.record(z.string(), z.unknown()),
  signature: z.string(),
  publicKey: z.string(),
  pdfSha256: z.string(),
  algorithm: z.literal('Ed25519'),
  canonicalization: z.string(),
  pdfUrl: z.string(),
});
export type ImpactVerification = z.infer<typeof ImpactVerificationSchema>;


// ── M7A 遠距參與 ─────────────────────────────────────────────

export const RemoteInviteCreateSchema = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(100),
});
export type RemoteInviteCreateInput = z.infer<typeof RemoteInviteCreateSchema>;

export const RemoteInviteSchema = z.object({
  userId: z.string().min(1),
  inviteId: z.string().min(1),
  /** 一次性原始 token；僅在建立邀請的回應出現一次，DB 只存 sha256 */
  token: z.string().min(1),
  expiresAt: z.string(),
});
export type RemoteInvite = z.infer<typeof RemoteInviteSchema>;

export const RemoteInviteListSchema = z.object({
  invites: z.array(RemoteInviteSchema),
});
export type RemoteInviteList = z.infer<typeof RemoteInviteListSchema>;

export const RemoteWaitingStatusSchema = z.enum(['waiting', 'admitted', 'rejected']);
export type RemoteWaitingStatus = z.infer<typeof RemoteWaitingStatusSchema>;

export const RemoteJoinSchema = z.object({
  token: z.string().trim().min(20).max(200),
});
export type RemoteJoinInput = z.infer<typeof RemoteJoinSchema>;

export const RemoteJoinResponseSchema = z.object({
  waitingId: z.string().min(1),
  sessionId: z.string().min(1),
  status: RemoteWaitingStatusSchema,
});
export type RemoteJoinResponse = z.infer<typeof RemoteJoinResponseSchema>;

export const RemoteWaitingDetailSchema = z.object({
  waitingId: z.string().min(1),
  sessionId: z.string().min(1),
  status: RemoteWaitingStatusSchema,
  participantId: z.string().nullable(),
  wsToken: z.string().optional(),
  decidedAt: z.string().nullable(),
});
export type RemoteWaitingDetail = z.infer<typeof RemoteWaitingDetailSchema>;

/** 教師核准回覆：不得包含學生 wsToken，避免教師代學生連線。 */
export const RemoteAdmitResponseSchema = RemoteWaitingDetailSchema.omit({ wsToken: true });
export type RemoteAdmitResponse = z.infer<typeof RemoteAdmitResponseSchema>;

export const RemoteWaitingListItemSchema = z.object({
  waitingId: z.string().min(1),
  userId: z.string().min(1),
  displayName: z.string().min(1),
  status: RemoteWaitingStatusSchema,
  requestedAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type RemoteWaitingListItem = z.infer<typeof RemoteWaitingListItemSchema>;

export const RemoteWaitingListSchema = z.object({
  waiting: z.array(RemoteWaitingListItemSchema),
});
export type RemoteWaitingList = z.infer<typeof RemoteWaitingListSchema>;

export const RemoteLeaveSchema = z.object({
  sessionId: z.string().uuid(),
});
export type RemoteLeaveInput = z.infer<typeof RemoteLeaveSchema>;

export const RemoteLeaveResponseSchema = z.object({
  closed: z.boolean(),
  minutes: z.number().int().nonnegative(),
});
export type RemoteLeaveResponse = z.infer<typeof RemoteLeaveResponseSchema>;

export const AttendanceModeSchema = z.enum(['present', 'remote', 'absent', 'excused']);
export type AttendanceMode = z.infer<typeof AttendanceModeSchema>;

export const AttendanceSourceSchema = z.enum(['auto', 'teacher']);
export const AttendanceReviewStatusSchema = z.enum(['pending', 'approved']);

export const AttendanceRecordSchema = z.object({
  participantId: z.string().min(1),
  userId: z.string().nullable(),
  displayName: z.string().min(1),
  anonAlias: z.string().min(1),
  mode: AttendanceModeSchema.nullable(),
  reason: z.string().nullable(),
  firstJoinedAt: z.string().nullable(),
  lastLeftAt: z.string().nullable(),
  minutes: z.number().int().nonnegative(),
  source: AttendanceSourceSchema.nullable(),
  reviewStatus: AttendanceReviewStatusSchema.nullable(),
});
export type AttendanceRecord = z.infer<typeof AttendanceRecordSchema>;

export const AttendanceListSchema = z.object({
  attendance: z.array(AttendanceRecordSchema),
});
export type AttendanceList = z.infer<typeof AttendanceListSchema>;

export const AttendanceUpdateSchema = z.object({
  mode: AttendanceModeSchema,
  reason: z.string().trim().max(500).optional(),
});
export type AttendanceUpdateInput = z.infer<typeof AttendanceUpdateSchema>;

export const AttendanceUpdateResponseSchema = z.object({
  userId: z.string().min(1),
  mode: AttendanceModeSchema,
  reason: z.string().nullable(),
  source: AttendanceSourceSchema,
  reviewStatus: AttendanceReviewStatusSchema,
  reviewedAt: z.string().nullable(),
});
export type AttendanceUpdateResponse = z.infer<typeof AttendanceUpdateResponseSchema>;

/** 教師端遠距面板使用的本班名冊：只有 courseEnrollments 的 student 角色。 */
export const RemoteRosterStudentSchema = z.object({
  userId: z.string().min(1),
  displayName: z.string().min(1),
});
export type RemoteRosterStudent = z.infer<typeof RemoteRosterStudentSchema>;

export const RemoteRosterSchema = z.object({
  students: z.array(RemoteRosterStudentSchema),
});
export type RemoteRoster = z.infer<typeof RemoteRosterSchema>;

export const SpeakingRequestSchema = z.object({
  sessionId: z.string().uuid(),
});
export type SpeakingRequestInput = z.infer<typeof SpeakingRequestSchema>;

export const SpeakingRequestResponseSchema = z.object({
  participantId: z.string().min(1),
  requested: z.boolean(),
});
export type SpeakingRequestResponse = z.infer<typeof SpeakingRequestResponseSchema>;

export const SpeakingParticipantSchema = z.object({
  participantId: z.string().min(1),
  userId: z.string().nullable(),
  displayName: z.string().min(1),
  anonAlias: z.string().min(1),
  speakingRequested: z.boolean(),
  speakingAllowed: z.boolean(),
});
export type SpeakingParticipant = z.infer<typeof SpeakingParticipantSchema>;

export const SpeakingListSchema = z.object({
  pending: z.array(SpeakingParticipantSchema),
  allowed: z.array(SpeakingParticipantSchema),
});
export type SpeakingList = z.infer<typeof SpeakingListSchema>;

export const SpeakingSetSchema = z.object({
  allowed: z.boolean(),
});
export type SpeakingSetInput = z.infer<typeof SpeakingSetSchema>;

export const SpeakingSetResponseSchema = z.object({
  participantId: z.string().min(1),
  allowed: z.boolean(),
});
export type SpeakingSetResponse = z.infer<typeof SpeakingSetResponseSchema>;
