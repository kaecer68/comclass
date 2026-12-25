import { z } from 'zod';

export { SessionDeliveryModeSchema, SessionAuditPolicySchema } from './ws-protocol.js';

export const MODULE_FLAG_KEYS = [
  'remote_video',
  'recording_makeup',
  'ai_tutor',
  'field_capture',
  'learning_community',
  'student_group_start',
  'content_market',
  'student_open_resources',
  'portfolio_draft',
  'parent_digest',
  'self_assessment_errorlog',
  'self_directed_plan',
  'peer_review',
  'hub_commerce',
] as const;

export const ModuleFlagKeySchema = z.enum(MODULE_FLAG_KEYS);
export const ModuleFlagsSchema = z.object({
  remote_video: z.boolean(),
  recording_makeup: z.boolean(),
  ai_tutor: z.boolean(),
  field_capture: z.boolean(),
  learning_community: z.boolean(),
  student_group_start: z.boolean(),
  content_market: z.boolean(),
  student_open_resources: z.boolean(),
  portfolio_draft: z.boolean(),
  parent_digest: z.boolean(),
  self_assessment_errorlog: z.boolean(),
  self_directed_plan: z.boolean(),
  peer_review: z.boolean(),
  hub_commerce: z.boolean(),
});
export const ModuleFlagsPatchSchema = ModuleFlagsSchema.partial();
export type ModuleFlags = z.infer<typeof ModuleFlagsSchema>;
export type ModuleFlagsPatch = z.infer<typeof ModuleFlagsPatchSchema>;

export const DEFAULT_MODULE_FLAGS: ModuleFlags = {
  remote_video: true,
  recording_makeup: true,
  ai_tutor: true,
  field_capture: true,
  learning_community: true,
  student_group_start: false,
  content_market: true,
  student_open_resources: true,
  portfolio_draft: false,
  parent_digest: false,
  self_assessment_errorlog: false,
  self_directed_plan: true,
  peer_review: false,
  hub_commerce: false,
};

/** 學校端「學段一鍵預設」：套用後寫入 org default flags。 */
export const ModuleFlagStageSchema = z.enum(['elementary', 'junior', 'high']);
export type ModuleFlagStage = z.infer<typeof ModuleFlagStageSchema>;
export const MODULE_FLAG_STAGE_PRESETS: Record<ModuleFlagStage, ModuleFlags> = {
  elementary: {
    remote_video: true,
    recording_makeup: true,
    ai_tutor: true,
    field_capture: true,
    learning_community: true,
    student_group_start: false,
    content_market: true,
    student_open_resources: true,
    portfolio_draft: true,
    parent_digest: true,
    self_assessment_errorlog: false,
    self_directed_plan: false,
    peer_review: false,
    hub_commerce: false,
  },
  junior: {
    remote_video: true,
    recording_makeup: true,
    ai_tutor: true,
    field_capture: true,
    learning_community: true,
    student_group_start: false,
    content_market: true,
    student_open_resources: true,
    portfolio_draft: true,
    parent_digest: true,
    self_assessment_errorlog: true,
    self_directed_plan: true,
    peer_review: true,
    hub_commerce: false,
  },
  high: {
    remote_video: true,
    recording_makeup: true,
    ai_tutor: true,
    field_capture: true,
    learning_community: true,
    student_group_start: true,
    content_market: true,
    student_open_resources: true,
    portfolio_draft: true,
    parent_digest: true,
    self_assessment_errorlog: true,
    self_directed_plan: true,
    peer_review: true,
    hub_commerce: false,
  },
};

export const UpdateOrgModuleFlagsSchema = z.object({
  defaultModuleFlags: ModuleFlagsPatchSchema,
});
export const UpdateCourseModuleFlagsSchema = z.object({
  moduleFlags: ModuleFlagsPatchSchema,
  resetKeys: z.array(ModuleFlagKeySchema).max(MODULE_FLAG_KEYS.length).optional(),
});
export type UpdateOrgModuleFlagsInput = z.infer<typeof UpdateOrgModuleFlagsSchema>;
export type UpdateCourseModuleFlagsInput = z.infer<typeof UpdateCourseModuleFlagsSchema>;

export const ModuleFlagsResponseSchema = z.object({
  defaultModuleFlags: ModuleFlagsSchema,
  courseModuleFlags: ModuleFlagsPatchSchema.nullable(),
  effectiveModuleFlags: ModuleFlagsSchema,
});
export type ModuleFlagsResponse = z.infer<typeof ModuleFlagsResponseSchema>;

export const WeekdaySchema = z.number().int().min(1).max(7);
export const ClassTimeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, '時間格式需為 HH:MM');

export const SessionTypeSchema = z.enum(['general', 'online', 'class_link', 'other']);
export type SessionType = z.infer<typeof SessionTypeSchema>;

export const CreateCourseScheduleSchema = z
  .object({
    defaultLessonId: z.string().uuid().nullable().optional(),
    weekday: WeekdaySchema,
    periodNo: z.number().int().min(1).max(16),
    startTime: ClassTimeSchema,
    endTime: ClassTimeSchema,
    roomLabel: z.string().trim().max(60).optional(),
    sessionType: SessionTypeSchema.default('general'),
    sessionTypeLabel: z.string().trim().max(40).nullable().optional(),
    allowConflict: z.boolean().optional(),
  })
  .refine((value) => value.endTime > value.startTime, {
    message: '結束時間需晚於開始時間',
    path: ['endTime'],
  });
export type CreateCourseScheduleInput = z.infer<typeof CreateCourseScheduleSchema>;

export const UpdateCourseScheduleSchema = z
  .object({
    defaultLessonId: z.string().uuid().nullable().optional(),
    weekday: WeekdaySchema.optional(),
    periodNo: z.number().int().min(1).max(16).optional(),
    startTime: ClassTimeSchema.optional(),
    endTime: ClassTimeSchema.optional(),
    roomLabel: z.string().trim().max(60).nullable().optional(),
    sessionType: SessionTypeSchema.optional(),
    sessionTypeLabel: z.string().trim().max(40).nullable().optional(),
    allowConflict: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.defaultLessonId !== undefined ||
      value.weekday !== undefined ||
      value.periodNo !== undefined ||
      value.startTime !== undefined ||
      value.endTime !== undefined ||
      value.roomLabel !== undefined ||
      value.sessionType !== undefined ||
      value.sessionTypeLabel !== undefined,
    { message: '至少需提供一項課表更新欄位' },
  );
export type UpdateCourseScheduleInput = z.infer<typeof UpdateCourseScheduleSchema>;

export const CourseScheduleSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  courseId: z.string().uuid(),
  defaultLessonId: z.string().uuid().nullable(),
  weekday: WeekdaySchema,
  periodNo: z.number().int(),
  startTime: ClassTimeSchema,
  endTime: ClassTimeSchema,
  roomLabel: z.string().nullable(),
  sessionType: SessionTypeSchema,
  sessionTypeLabel: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CourseSchedule = z.infer<typeof CourseScheduleSchema>;

export const CourseVisualColorSchema = z.enum([
  'emerald',
  'sky',
  'amber',
  'rose',
  'violet',
  'slate',
]);
export type CourseVisualColor = z.infer<typeof CourseVisualColorSchema>;

export const CourseVisualPrefSchema = z.object({
  courseId: z.string().uuid(),
  colorKey: CourseVisualColorSchema,
  memoLabel: z.string().nullable(),
  updatedAt: z.string(),
});
export type CourseVisualPref = z.infer<typeof CourseVisualPrefSchema>;

export const CourseVisualPrefsResponseSchema = z.object({
  prefs: z.array(CourseVisualPrefSchema),
});
export type CourseVisualPrefsResponse = z.infer<typeof CourseVisualPrefsResponseSchema>;

export const UpdateCourseVisualPrefSchema = z
  .object({
    colorKey: CourseVisualColorSchema.optional(),
    memoLabel: z.string().trim().max(80).nullable().optional(),
  })
  .refine((value) => value.colorKey !== undefined || value.memoLabel !== undefined, {
    message: '至少需提供一項課表外觀設定',
  });
export type UpdateCourseVisualPrefInput = z.infer<typeof UpdateCourseVisualPrefSchema>;

export const WeekScheduleQuerySchema = z.object({
  weekday: z.coerce.number().int().min(1).max(7).optional(),
  courseId: z.string().uuid().optional(),
});
export type WeekScheduleQuery = z.infer<typeof WeekScheduleQuerySchema>;

export const WeekScheduleItemSchema = CourseScheduleSchema.extend({
  courseName: z.string(),
  subject: z.string(),
  gradeBand: z.string(),
  teacherDisplayName: z.string(),
  lessonTitle: z.string().nullable(),
  courseColorKey: CourseVisualColorSchema.nullable(),
  courseMemoLabel: z.string().nullable(),
});
export type WeekScheduleItem = z.infer<typeof WeekScheduleItemSchema>;

export const WeekScheduleResponseSchema = z.object({
  items: z.array(WeekScheduleItemSchema),
  prefs: z.array(CourseVisualPrefSchema),
});
export type WeekScheduleResponse = z.infer<typeof WeekScheduleResponseSchema>;

export const TodayScheduleItemSchema = CourseScheduleSchema.extend({
  courseName: z.string(),
  subject: z.string(),
  lessonTitle: z.string().nullable(),
  sessionId: z.string().uuid().nullable(),
  status: z.string().nullable(),
  activeSessionId: z.string().uuid().nullable(),
});
export type TodayScheduleItem = z.infer<typeof TodayScheduleItemSchema>;

export const TodayScheduleResponseSchema = z.object({
  date: z.string(),
  weekday: WeekdaySchema,
  items: z.array(TodayScheduleItemSchema),
});
export type TodayScheduleResponse = z.infer<typeof TodayScheduleResponseSchema>;

export const UpcomingScheduleItemSchema = TodayScheduleItemSchema.extend({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type UpcomingScheduleItem = z.infer<typeof UpcomingScheduleItemSchema>;

export const UpcomingScheduleResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  items: z.array(UpcomingScheduleItemSchema),
});
export type UpcomingScheduleResponse = z.infer<typeof UpcomingScheduleResponseSchema>;

export const CalendarVisibilitySchema = z.enum(['public', 'org']);
export const SchoolCalendarEventSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  title: z.string().min(1),
  category: z.string().min(1),
  startAt: z.string(),
  endAt: z.string(),
  visibility: CalendarVisibilitySchema,
  location: z.string().nullable(),
});
export type SchoolCalendarEvent = z.infer<typeof SchoolCalendarEventSchema>;

export const PublicCalendarEventSchema = SchoolCalendarEventSchema.omit({ orgId: true }).extend({
  orgName: z.string(),
});
export type PublicCalendarEvent = z.infer<typeof PublicCalendarEventSchema>;

export const CreateCalendarEventSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    category: z.string().trim().min(1).max(40).default('general'),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    visibility: CalendarVisibilitySchema.default('org'),
    location: z.string().trim().max(120).optional(),
  })
  .refine((value) => Date.parse(value.endAt) >= Date.parse(value.startAt), {
    message: '結束時間不可早於開始時間',
    path: ['endAt'],
  });
export type CreateCalendarEventInput = z.infer<typeof CreateCalendarEventSchema>;

export const UpdateCalendarEventSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    category: z.string().trim().min(1).max(40).optional(),
    startAt: z.string().datetime().optional(),
    endAt: z.string().datetime().optional(),
    visibility: CalendarVisibilitySchema.optional(),
    location: z.string().trim().max(120).nullable().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.category !== undefined ||
      value.startAt !== undefined ||
      value.endAt !== undefined ||
      value.visibility !== undefined ||
      value.location !== undefined,
    { message: '至少需提供一項行事曆更新欄位' },
  )
  .refine(
    (value) =>
      value.startAt === undefined ||
      value.endAt === undefined ||
      Date.parse(value.endAt) >= Date.parse(value.startAt),
    { message: '結束時間不可早於開始時間', path: ['endAt'] },
  );
export type UpdateCalendarEventInput = z.infer<typeof UpdateCalendarEventSchema>;

export const PublicLiveSessionSchema = z.object({
  sessionId: z.string().uuid(),
  lessonId: z.string().uuid(),
  lessonTitle: z.string().min(1),
  courseId: z.string().uuid().nullable(),
  courseName: z.string().nullable(),
  subject: z.string().nullable(),
  gradeBand: z.string().nullable(),
  teacherDisplayName: z.string().min(1),
  startedAt: z.string().nullable(),
  deliveryMode: z.literal('online'),
  auditPolicy: z.enum(['public', 'code_required']),
  auditRequired: z.boolean(),
});
export type PublicLiveSession = z.infer<typeof PublicLiveSessionSchema>;

export const AuditSessionJoinSchema = z.object({
  code: z.string().trim().regex(/^[0-9]{6}$/, '旁聽碼必須是 6 位數字').optional(),
  displayName: z.string().trim().min(1).max(40).optional(),
});
export type AuditSessionJoinInput = z.infer<typeof AuditSessionJoinSchema>;

export const AuditSessionResponseSchema = z.object({
  sessionId: z.string().uuid(),
  participantId: z.string().uuid(),
  nodeRole: z.literal('observer'),
  anonAlias: z.string().min(1),
  wsToken: z.string().min(1),
});
export type AuditSessionResponse = z.infer<typeof AuditSessionResponseSchema>;



export const RecommendedLessonQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(6),
});
export type RecommendedLessonQuery = z.infer<typeof RecommendedLessonQuerySchema>;

export const RecommendedLessonLiveSessionSchema = z.object({
  sessionId: z.string().uuid(),
  status: z.literal('live'),
  deliveryMode: z.literal('online'),
  auditPolicy: z.enum(['public', 'code_required']),
  auditRequired: z.boolean(),
});
export type RecommendedLessonLiveSession = z.infer<typeof RecommendedLessonLiveSessionSchema>;

export const RecommendedLessonSchema = z.object({
  lessonId: z.string().uuid(),
  title: z.string().min(1),
  subject: z.string(),
  gradeBand: z.string(),
  contentLicense: z.enum(['cc_by', 'cc_by_sa', 'cc_by_nc_sa', 'all_rights_reserved']),
  teacherDisplayName: z.string().min(1),
  orgName: z.string().min(1),
  matchReason: z.enum(['same_subject', 'same_grade', 'public_featured']),
  matchLabel: z.string().min(1),
  updatedAt: z.string(),
  liveSession: RecommendedLessonLiveSessionSchema.nullable(),
});
export type RecommendedLesson = z.infer<typeof RecommendedLessonSchema>;

export const RecommendedLessonsResponseSchema = z.object({
  items: z.array(RecommendedLessonSchema),
});
export type RecommendedLessonsResponse = z.infer<typeof RecommendedLessonsResponseSchema>;

export const WhiteboardExportSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  title: z.string().min(1),
  mimeType: z.enum(['image/png', 'application/pdf']),
  sizeBytes: z.number().int().nonnegative(),
  downloadUrl: z.string().url().nullable(),
  createdAt: z.string(),
});
export type WhiteboardExport = z.infer<typeof WhiteboardExportSchema>;

export const WhiteboardExportsResponseSchema = z.object({
  sessionId: z.string().uuid(),
  exports: z.array(WhiteboardExportSchema),
});
export type WhiteboardExportsResponse = z.infer<typeof WhiteboardExportsResponseSchema>;
