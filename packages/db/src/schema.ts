import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  time,
  primaryKey,
  text,
  varchar,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { LessonAST } from '@comclass/contracts';

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  plan: text('plan').$type<'self_hosted' | 'free_edu' | 'hosted_ai'>().notNull(),
  settingsJson: jsonb('settings_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    email: text('email').notNull(),
    passwordHash: text('password_hash'),
    displayName: text('display_name').notNull(),
    role: text('role')
      .$type<'super_admin' | 'org_admin' | 'teacher' | 'student' | 'parent'>()
      .notNull(),
    oidcProvider: text('oidc_provider'),
    oidcSub: text('oidc_sub'),
    sourcedId: text('sourced_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('users_org_email_uq').on(table.orgId, table.email), index('users_org_sourced_id_idx').on(table.orgId, table.sourcedId)],
);

export const lessons = pgTable(
  'lessons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    authorId: uuid('author_id').notNull(),
    title: text('title').notNull(),
    subject: text('subject').notNull(),
    gradeBand: text('grade_band').notNull(),
    astJson: jsonb('ast_json').$type<LessonAST>().notNull(),
    version: integer('version').notNull().default(1),
    visibility: text('visibility').$type<'private' | 'org_plc' | 'public'>().notNull(),
    contentLicense: text('content_license')
      .$type<'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved'>()
      .notNull(),
    forkedFromId: uuid('forked_from_id'),
    forkedFromHubVersionId: uuid('forked_from_hub_version_id'),
    forkedFromHubAttribution: jsonb('forked_from_hub_attribution').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lessons_org_idx').on(table.orgId)],
);

export const curriculumStandards = pgTable(
  'curriculum_standards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull().unique(),
    subject: text('subject').notNull(),
    stage: text('stage').notNull(),
    domain: text('domain'),
    text: text('text').notNull(),
    embedding: vector('embedding', { dimensions: 1024 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('curriculum_standards_subject_idx').on(table.subject, table.stage)],
);

export const lessonImportJobs = pgTable(
  'lesson_import_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    status: text('status')
      .$type<'uploading' | 'queued' | 'processing' | 'draft' | 'failed' | 'applied'>()
      .notNull()
      .default('uploading'),
    error: text('error'),
    pageCount: integer('page_count'),
    draft: jsonb('draft').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lesson_import_jobs_org_idx').on(table.orgId, table.createdAt)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    lessonId: uuid('lesson_id').notNull(),
    courseId: uuid('course_id'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    lessonSnapshotJson: jsonb('lesson_snapshot_json').$type<LessonAST>().notNull(),
    leadTeacherId: uuid('lead_teacher_id').notNull(),
    status: text('status')
      .$type<'scheduled' | 'pre_class' | 'live' | 'paused' | 'ended'>()
      .notNull(),
    joinCode: text('join_code').notNull(),
    pairingCode: text('pairing_code').notNull(),
    pairingExpiresAt: timestamp('pairing_expires_at', { withTimezone: true }).notNull(),
    activeBlockId: text('active_block_id'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    aiTutorEnabled: boolean('ai_tutor_enabled').notNull().default(false),
    aiTutorMaxHint: integer('ai_tutor_max_hint').notNull().default(2),
    deliveryMode: text('delivery_mode').$type<'general' | 'online'>().notNull().default('general'),
    auditPolicy: text('audit_policy')
      .$type<'enrolled_only' | 'public' | 'code_required'>()
      .notNull()
      .default('enrolled_only'),
    auditCode: text('audit_code'),
    isTestFixture: boolean('is_test_fixture').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sessions_join_code_uq').on(table.joinCode),
    uniqueIndex('sessions_pairing_code_uq').on(table.pairingCode),
    index('sessions_org_idx').on(table.orgId),
  ],
);


export const courses = pgTable(
  'courses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    name: text('name').notNull(),
    subject: text('subject').notNull(),
    gradeBand: text('grade_band').notNull(),
    academicTerm: text('academic_term').notNull(),
    enrollCode: text('enroll_code').notNull(),
    createdBy: uuid('created_by').notNull(),
    sourcedId: text('sourced_id'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('courses_org_enroll_code_uq').on(table.orgId, table.enrollCode),
    index('courses_org_idx').on(table.orgId),
    index('courses_org_sourced_id_idx').on(table.orgId, table.sourcedId),
  ],
);

export const courseEnrollments = pgTable(
  'course_enrollments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    courseId: uuid('course_id').notNull(),
    userId: uuid('user_id').notNull(),
    courseRole: text('course_role')
      .$type<'teacher' | 'co_teacher' | 'student'>()
      .notNull(),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('course_enrollments_course_user_uq').on(table.courseId, table.userId),
    index('course_enrollments_org_user_idx').on(table.orgId, table.userId),
  ],
);

export const parentStudentLinks = pgTable(
  'parent_student_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    parentUserId: uuid('parent_user_id').notNull(),
    studentUserId: uuid('student_user_id').notNull(),
    status: text('status')
      .$type<'pending' | 'approved' | 'revoked'>()
      .notNull()
      .default('pending'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('parent_student_links_pair_uq').on(
      table.orgId,
      table.parentUserId,
      table.studentUserId,
    ),
  ],
);

export const courseSchedules = pgTable(
  'course_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    courseId: uuid('course_id').notNull(),
    defaultLessonId: uuid('default_lesson_id'),
    weekday: integer('weekday').notNull(),
    periodNo: integer('period_no').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    roomLabel: text('room_label'),
    sessionType: text('session_type')
      .$type<'general' | 'online' | 'class_link' | 'other'>()
      .notNull()
      .default('general'),
    sessionTypeLabel: text('session_type_label'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('course_schedules_course_slot_uq').on(
      table.courseId,
      table.weekday,
      table.periodNo,
    ),
    index('course_schedules_org_weekday_idx').on(table.orgId, table.weekday, table.startTime),
    index('course_schedules_course_idx').on(table.courseId),
  ],
);

export const schoolCalendarEvents = pgTable(
  'school_calendar_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull().default('general'),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    visibility: text('visibility').$type<'public' | 'org'>().notNull().default('org'),
    location: text('location'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('school_calendar_events_org_start_idx').on(table.orgId, table.startAt),
    index('school_calendar_events_public_start_idx').on(table.visibility, table.startAt),
  ],
);

export const moduleFlags = pgTable(
  'module_flags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    scope: text('scope').$type<'org' | 'course'>().notNull(),
    courseId: uuid('course_id'),
    flags: jsonb('flags').$type<Record<string, boolean>>().notNull().default({}),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('module_flags_org_idx').on(table.orgId),
  ],
);

export const sessionParticipants = pgTable(
  'session_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id').notNull(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id'),
    displayName: text('display_name').notNull(),
    anonAlias: text('anon_alias').notNull(),
    nodeRole: text('node_role')
      .$type<'lead' | 'co_teacher' | 'projector' | 'student' | 'field' | 'observer'>()
      .notNull(),
    groupId: uuid('group_id'),
    classGroupId: uuid('class_group_id'),
    memberOrgId: uuid('member_org_id'),
    inPhysicalRoom: boolean('in_physical_room').notNull().default(false),
    isGuest: boolean('is_guest').notNull().default(false),
    speakingAllowed: boolean('speaking_allowed').notNull().default(false),
    speakingRequested: boolean('speaking_requested').notNull().default(false),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('session_participants_session_idx').on(table.sessionId),
    uniqueIndex('session_participants_student_alias_uq')
      .on(table.sessionId, table.anonAlias)
      .where(sql`node_role = 'student'`),
  ],
);

export const sessionRemoteInvites = pgTable(
  'session_remote_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status')
      .$type<'pending' | 'used' | 'revoked'>()
      .notNull()
      .default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (table) => [
    index('session_remote_invites_session_user_idx').on(
      table.sessionId,
      table.userId,
      table.status,
    ),
  ],
);

export const sessionWaitingRoom = pgTable(
  'session_waiting_room',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    inviteId: uuid('invite_id')
      .notNull()
      .unique()
      .references(() => sessionRemoteInvites.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    status: text('status')
      .$type<'waiting' | 'admitted' | 'rejected'>()
      .notNull()
      .default('waiting'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decidedBy: uuid('decided_by').references(() => users.id),
  },
  (table) => [
    index('session_waiting_room_session_status_idx').on(table.sessionId, table.status),
  ],
);

export const sessionAttendance = pgTable(
  'session_attendance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mode: text('mode')
      .$type<'present' | 'remote' | 'absent' | 'excused'>()
      .notNull(),
    reason: text('reason'),
    firstJoinedAt: timestamp('first_joined_at', { withTimezone: true }),
    lastLeftAt: timestamp('last_left_at', { withTimezone: true }),
    minutes: integer('minutes').notNull().default(0),
    source: text('source').$type<'auto' | 'teacher'>().notNull().default('auto'),
    reviewStatus: text('review_status')
      .$type<'pending' | 'approved'>()
      .notNull()
      .default('pending'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('session_attendance_session_user_uq').on(table.sessionId, table.userId),
  ],
);

export const sessionAttendanceIntervals = pgTable(
  'session_attendance_intervals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp('left_at', { withTimezone: true }),
    source: text('source').$type<'auto' | 'teacher'>().notNull().default('auto'),
  },
  (table) => [
    index('session_attendance_intervals_session_user_idx').on(
      table.sessionId,
      table.userId,
      table.joinedAt,
    ),
  ],
);

export const sessionEvents = pgTable(
  'session_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id').notNull(),
    orgId: uuid('org_id').notNull(),
    version: integer('version').notNull(),
    actorParticipantId: uuid('actor_participant_id'),
    verb: text('verb').notNull(),
    objectType: text('object_type').notNull(),
    objectId: text('object_id').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('session_events_session_version_uq').on(table.sessionId, table.version),
  ],
);

export const quizSubmissions = pgTable(
  'quiz_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id').notNull(),
    orgId: uuid('org_id').notNull(),
    blockId: text('block_id').notNull(),
    participantId: uuid('participant_id').notNull(),
    answersJson: jsonb('answers_json').$type<Record<string, unknown>>().notNull(),
    clientMutationId: text('client_mutation_id').notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('quiz_submissions_mutation_uq').on(table.clientMutationId),
    index('quiz_submissions_session_block_idx').on(table.sessionId, table.blockId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    actorUserId: uuid('actor_user_id'),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('audit_logs_org_idx').on(table.orgId)],
);

export const sessionGroups = pgTable(
  'session_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id').notNull(),
    orgId: uuid('org_id').notNull(),
    name: text('name').notNull(),
    orderIndex: integer('order_index').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('session_groups_session_name_uq').on(table.sessionId, table.name),
    index('session_groups_org_idx').on(table.orgId),
  ],
);

export const whiteboardDocuments = pgTable(
  'whiteboard_documents',
  {
    orgId: uuid('org_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    blockId: text('block_id').notNull(),
    scope: text('scope')
      .$type<'class' | 'group' | 'individual'>()
      .notNull(),
    scopeId: text('scope_id').notNull().default(''),
    stateBase64: text('state_base64').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.sessionId, table.blockId, table.scope, table.scopeId],
      name: 'whiteboard_documents_document_uq',
    }),
    index('whiteboard_documents_org_idx').on(table.orgId),
    index('whiteboard_documents_lookup_idx').on(
      table.orgId,
      table.sessionId,
      table.blockId,
    ),
  ],
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    sessionId: uuid('session_id'),
    uploaderParticipantId: uuid('uploader_participant_id'),
    originalKey: text('original_key').notNull(),
    s3Key: text('s3_key'),
    origin: text('origin').$type<'whiteboard' | 'field'>().notNull().default('whiteboard'),
    purpose: text('purpose')
      .$type<'attachment' | 'whiteboard_export'>()
      .notNull()
      .default('attachment'),
    caption: text('caption'),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    status: text('status')
      .$type<
        'pending' | 'scanning' | 'processing' | 'ready' | 'failed' | 'quarantined' | 'deleted'
      >()
      .notNull()
      .default('pending'),
    exifStripped: boolean('exif_stripped').notNull().default(false),
    coarseGpsJson: jsonb('coarse_gps_json').$type<Record<string, number> | null>(),
    receivedBytes: integer('received_bytes').notNull().default(0),
    scanResult: text('scan_result'),
    moderationStatus: text('moderation_status')
      .$type<'pending' | 'approved' | 'rejected'>()
      .notNull()
      .default('approved'),
    moderationReason: text('moderation_reason'),
    moderatedBy: uuid('moderated_by'),
    moderatedAt: timestamp('moderated_at', { withTimezone: true }),
    retentionPolicy: text('retention_policy')
      .$type<'standard' | 'extended' | 'legal_hold'>()
      .notNull()
      .default('standard'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('media_assets_org_idx').on(table.orgId),
    index('media_assets_session_idx').on(table.sessionId),
    index('media_assets_status_idx').on(table.status),
    index('media_assets_expires_idx').on(table.status, table.expiresAt),
  ],
);

export const sessionMetrics = pgTable(
  'session_metrics',
  {
    sessionId: uuid('session_id').primaryKey(),
    orgId: uuid('org_id').notNull(),
    lessonId: uuid('lesson_id').notNull(),
    leadTeacherId: uuid('lead_teacher_id').notNull(),
    courseId: uuid('course_id'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationMinutes: integer('duration_minutes').notNull().default(0),
    studentCount: integer('student_count').notNull().default(0),
    counted: boolean('counted').notNull().default(false),
    excludedReason: text('excluded_reason'),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('session_metrics_org_idx').on(table.orgId, table.computedAt),
    index('session_metrics_teacher_idx').on(table.leadTeacherId, table.startedAt),
    index('session_metrics_lesson_idx').on(table.lessonId, table.startedAt),
  ],
);

export const aiTaskRegistry = pgTable(
  'ai_task_registry',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskKey: text('task_key').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    displayName: text('display_name').notNull(),
    minStage: text('min_stage').$type<'elementary' | 'junior' | 'high'>().notNull(),
    maxStage: text('max_stage').$type<'elementary' | 'junior' | 'high'>().notNull(),
    enabled: boolean('enabled').notNull().default(true),
    approvalStatus: text('approval_status')
      .$type<'approved' | 'pending' | 'blocked'>()
      .notNull()
      .default('pending'),
    costTier: text('cost_tier').$type<'low' | 'medium' | 'high'>().notNull().default('medium'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ai_task_registry_task_provider_model_uq').on(
      table.taskKey,
      table.provider,
      table.model,
    ),
    index('ai_task_registry_task_idx').on(table.taskKey, table.enabled, table.approvalStatus),
  ],
);

export const aiByokKeys = pgTable(
  'ai_byok_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    label: text('label').notNull(),
    ciphertext: text('ciphertext').notNull(),
    nonce: text('nonce').notNull(),
    tag: text('tag').notNull(),
    keyFingerprint: text('key_fingerprint').notNull(),
    status: text('status').$type<'active' | 'revoked'>().notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [index('ai_byok_keys_org_user_idx').on(table.orgId, table.userId, table.createdAt)],
);

export const aiAuditEvents = pgTable(
  'ai_audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    sessionId: uuid('session_id'),
    eventType: text('event_type').notNull(),
    taskKey: text('task_key'),
    model: text('model'),
    decision: text('decision'),
    reason: text('reason'),
    inputHash: text('input_hash'),
    outputHash: text('output_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ai_audit_events_org_idx').on(table.orgId, table.createdAt),
    index('ai_audit_events_session_user_idx').on(
      table.orgId,
      table.sessionId,
      table.userId,
      table.eventType,
    ),
  ],
);

export const impactAttestations = pgTable(
  'impact_attestations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    status: text('status')
      .$type<'queued' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('queued'),
    error: text('error'),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown> | null>(),
    signature: text('signature'),
    publicKey: text('public_key'),
    pdfSha256: text('pdf_sha256'),
    pdfKey: text('pdf_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('impact_attestations_org_user_idx').on(table.orgId, table.userId, table.createdAt),
  ],
);

export const videoRecordings = pgTable(
  'video_recordings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    courseId: uuid('course_id'),
    createdBy: uuid('created_by').notNull(),
    title: text('title').notNull(),
    status: text('status')
      .$type<
        'requested' | 'recording' | 'processing' | 'ready' | 'failed' | 'withdrawn' | 'deleted'
      >()
      .notNull()
      .default('requested'),
    source: text('source').$type<'livekit_egress' | 'upload'>().notNull().default('livekit_egress'),
    egressId: text('egress_id'),
    hlsPrefix: text('hls_prefix'),
    playlistKey: text('playlist_key'),
    thumbnailKey: text('thumbnail_key'),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull().default(0),
    captionsStatus: text('captions_status')
      .$type<'pending' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('pending'),
    transcriptKey: text('transcript_key'),
    publishedSchool: boolean('published_school').notNull().default(true),
    containsStudentMedia: boolean('contains_student_media').notNull().default(true),
    releaseGranted: boolean('release_granted').notNull().default(false),
    retentionDays: integer('retention_days').notNull().default(90),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    error: text('error'),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    localCleanedAt: timestamp('local_cleaned_at', { withTimezone: true }),
    deleteReceiptJson: jsonb('delete_receipt_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('video_recordings_session_idx').on(table.sessionId, table.createdAt),
    index('video_recordings_org_status_idx').on(table.orgId, table.status, table.createdAt),
  ],
);

export const videoCaptions = pgTable(
  'video_captions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    recordingId: uuid('recording_id').notNull(),
    language: text('language').notNull().default('zh-TW'),
    status: text('status')
      .$type<'pending' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('pending'),
    vttKey: text('vtt_key'),
    transcriptKey: text('transcript_key'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('video_captions_recording_language_uq').on(table.recordingId, table.language)],
);

export const videoConsents = pgTable(
  'video_consents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    userId: uuid('user_id').notNull(),
    purpose: text('purpose').$type<'hub_publish' | 'audience' | 'ai_training'>().notNull(),
    granted: boolean('granted').notNull(),
    noticeVersion: text('notice_version').notNull(),
    capturedBy: uuid('captured_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('video_consents_session_user_purpose_idx').on(
      table.sessionId,
      table.userId,
      table.purpose,
      table.createdAt,
    ),
  ],
);

export const videoMakeupAssignments = pgTable(
  'video_makeup_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    recordingId: uuid('recording_id').notNull(),
    studentId: uuid('student_id').notNull(),
    assignedBy: uuid('assigned_by'),
    status: text('status')
      .$type<'assigned' | 'watched' | 'completed'>()
      .notNull()
      .default('assigned'),
    requiredSeconds: integer('required_seconds').notNull().default(0),
    watchedSeconds: integer('watched_seconds').notNull().default(0),
    lastPositionSeconds: integer('last_position_seconds').notNull().default(0),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('video_makeup_recording_student_uq').on(table.recordingId, table.studentId),
    index('video_makeup_student_idx').on(table.studentId, table.status, table.createdAt),
  ],
);

export const videoDeletionAssets = pgTable(
  'video_deletion_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    recordingId: uuid('recording_id').notNull(),
    objectKey: text('object_key').notNull(),
    kind: text('kind').$type<'source' | 'hls' | 'caption' | 'thumbnail' | 'transcript'>().notNull(),
    status: text('status')
      .$type<'pending' | 'deleted' | 'failed'>()
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('video_deletion_assets_recording_key_uq').on(table.recordingId, table.objectKey),
  ],
);

export const aiArtifacts = pgTable(
  'ai_artifacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    courseId: uuid('course_id'),
    studentUserId: uuid('student_user_id').notNull(),
    artifactType: text('artifact_type')
      .$type<'portfolio_draft' | 'rubric_assessment' | 'parent_report'>()
      .notNull(),
    status: text('status')
      .$type<'draft' | 'teacher_approved' | 'published'>()
      .notNull()
      .default('draft'),
    contentJson: jsonb('content_json').$type<Record<string, unknown>>().notNull().default({}),
    transparencyJson: jsonb('transparency_json').$type<Record<string, unknown> | null>(),
    transparencyHidden: boolean('transparency_hidden').notNull().default(false),
    generationMode: text('generation_mode')
      .$type<'ai' | 'template_fallback'>()
      .notNull()
      .default('template_fallback'),
    model: text('model'),
    promptVersion: text('prompt_version'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    publishedBy: uuid('published_by'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ai_artifacts_session_student_type_uq').on(
      table.sessionId,
      table.studentUserId,
      table.artifactType,
    ),
    index('ai_artifacts_org_student_idx').on(table.orgId, table.studentUserId, table.createdAt),
    index('ai_artifacts_session_type_status_idx').on(
      table.sessionId,
      table.artifactType,
      table.status,
    ),
  ],
);

export const aiArtifactExports = pgTable(
  'ai_artifact_exports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    artifactId: uuid('artifact_id').notNull(),
    format: text('format')
      .$type<'pdf' | 'markdown' | 'image_pack' | 'moe_summary'>()
      .notNull(),
    status: text('status')
      .$type<'queued' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('queued'),
    s3Key: text('s3_key'),
    sha256: text('sha256'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull().default(0),
    error: text('error'),
    requestedBy: uuid('requested_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ai_artifact_exports_artifact_idx').on(table.artifactId, table.createdAt),
  ],
);

export const userCourseVisualPrefs = pgTable(
  'user_course_visual_prefs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    userId: uuid('user_id').notNull(),
    courseId: uuid('course_id').notNull(),
    colorKey: text('color_key')
      .$type<'emerald' | 'sky' | 'amber' | 'rose' | 'violet' | 'slate'>()
      .notNull()
      .default('emerald'),
    memoLabel: text('memo_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('user_course_visual_prefs_user_course_uq').on(table.userId, table.courseId),
    index('user_course_visual_prefs_org_user_idx').on(table.orgId, table.userId),
  ],
);

export const communityGroups = pgTable(
  'community_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    courseId: uuid('course_id'),
    sessionId: uuid('session_id'),
    kind: text('kind').$type<'course' | 'class' | 'custom'>().notNull().default('course'),
    name: text('name').notNull(),
    mode: text('mode').$type<'discussion' | 'announcement'>().notNull().default('discussion'),
    autoCloseAt: timestamp('auto_close_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('community_groups_course_uq')
      .on(table.orgId, table.courseId)
      .where(sql`course_id IS NOT NULL`),
    index('community_groups_org_session_idx').on(table.orgId, table.sessionId),
    index('community_groups_org_updated_idx').on(table.orgId, table.updatedAt),
  ],
);

export const communityGroupMembers = pgTable(
  'community_group_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    groupId: uuid('group_id').notNull(),
    userId: uuid('user_id').notNull(),
    memberRole: text('member_role').$type<'teacher' | 'student'>().notNull(),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull().defaultNow(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('community_group_members_group_user_uq').on(table.groupId, table.userId),
    index('community_group_members_org_user_idx').on(table.orgId, table.userId),
    index('community_group_members_group_role_idx').on(table.groupId, table.memberRole),
  ],
);

export const communityMessages = pgTable(
  'community_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    groupId: uuid('group_id').notNull(),
    senderUserId: uuid('sender_user_id'),
    kind: text('kind').$type<'message' | 'announcement' | 'system'>().notNull().default('message'),
    content: text('content').notNull(),
    clientMutationId: text('client_mutation_id'),
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('community_messages_idempotency_uq')
      .on(table.groupId, table.senderUserId, table.clientMutationId)
      .where(sql`client_mutation_id IS NOT NULL`),
    index('community_messages_group_time_idx').on(table.groupId, table.createdAt),
  ],
);

export const communityAttachments = pgTable(
  'community_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    groupId: uuid('group_id').notNull(),
    messageId: uuid('message_id'),
    uploaderUserId: uuid('uploader_user_id').notNull(),
    kind: text('kind').$type<'file' | 'voice'>().notNull().default('file'),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull().default(0),
    durationMs: integer('duration_ms'),
    originalKey: text('original_key').notNull(),
    s3Key: text('s3_key'),
    status: text('status')
      .$type<'pending' | 'scanning' | 'ready' | 'failed' | 'quarantined' | 'deleted'>()
      .notNull()
      .default('pending'),
    scanResult: text('scan_result'),
    exifStripped: boolean('exif_stripped').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    index('community_attachments_group_time_idx').on(table.groupId, table.createdAt),
    index('community_attachments_group_status_idx').on(table.groupId, table.status),
    index('community_attachments_expires_idx').on(table.expiresAt),
  ],
);

export const communityPins = pgTable(
  'community_pins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    groupId: uuid('group_id').notNull(),
    targetType: text('target_type').$type<'message' | 'attachment'>().notNull(),
    targetMessageId: uuid('target_message_id'),
    targetAttachmentId: uuid('target_attachment_id'),
    pinnedByUserId: uuid('pinned_by_user_id').notNull(),
    pinnedByRole: text('pinned_by_role').$type<'teacher' | 'student'>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('community_pins_group_message_uq')
      .on(table.groupId, table.targetMessageId)
      .where(sql`target_message_id IS NOT NULL`),
    uniqueIndex('community_pins_group_attachment_uq')
      .on(table.groupId, table.targetAttachmentId)
      .where(sql`target_attachment_id IS NOT NULL`),
    index('community_pins_group_idx').on(table.groupId, table.createdAt),
  ],
);

export const communityGroupUserPrefs = pgTable(
  'community_group_user_prefs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    groupId: uuid('group_id').notNull(),
    userId: uuid('user_id').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    stickyNoteText: text('sticky_note_text'),
    stickyNoteColor: text('sticky_note_color').$type<
      'emerald' | 'sky' | 'amber' | 'rose' | 'violet' | 'slate'
    >(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('community_group_user_prefs_group_user_uq').on(table.groupId, table.userId),
    index('community_group_user_prefs_org_user_idx').on(
      table.orgId,
      table.userId,
      table.sortOrder,
    ),
  ],
);

export const rubricTemplates = pgTable(
  'rubric_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    title: text('title').notNull(),
    visibility: text('visibility').$type<'private' | 'school' | 'public'>().notNull().default('private'),
    criteria: jsonb('criteria').$type<unknown[]>().notNull().default([]),
    usageCount: integer('usage_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('rubric_templates_org_owner_idx').on(table.orgId, table.ownerId, table.updatedAt),
    index('rubric_templates_org_visibility_idx').on(table.orgId, table.visibility),
  ],
);

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    teacherId: uuid('teacher_id').notNull(),
    lessonId: uuid('lesson_id'),
    title: text('title').notNull(),
    unitName: text('unit_name'),
    description: text('description').notNull().default(''),
    attachments: jsonb('attachments').$type<unknown[]>().notNull().default([]),
    competencyTags: jsonb('competency_tags').$type<string[]>().notNull().default([]),
    submissionMode: text('submission_mode').$type<'individual' | 'group'>().notNull().default('individual'),
    gradingMode: text('grading_mode').$type<'none' | 'points' | 'four_level'>().notNull().default('four_level'),
    maxScore: numeric('max_score', { precision: 6, scale: 2, mode: 'number' }).notNull().default(30),
    rubricSnapshot: jsonb('rubric_snapshot').$type<Record<string, unknown> | null>(),
    showRubricToStudents: boolean('show_rubric_to_students').notNull().default(true),
    peerReviewEnabled: boolean('peer_review_enabled').notNull().default(false),
    peerReviewCount: integer('peer_review_count').notNull().default(2),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('assignments_org_teacher_idx').on(table.orgId, table.teacherId, table.createdAt)],
);

export const assignmentDistributions = pgTable(
  'assignment_distributions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    assignmentId: uuid('assignment_id').notNull(),
    courseId: uuid('course_id').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    allowLate: boolean('allow_late').notNull().default(true),
    gradesPublishedAt: timestamp('grades_published_at', { withTimezone: true }),
    peerReviewDueAt: timestamp('peer_review_due_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('assignment_distributions_assignment_course_uq').on(table.assignmentId, table.courseId),
    index('assignment_distributions_org_course_due_idx').on(table.orgId, table.courseId, table.dueAt),
  ],
);

export const assignmentGroups = pgTable(
  'assignment_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    distributionId: uuid('distribution_id').notNull(),
    groupName: text('group_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('assignment_groups_distribution_name_uq').on(table.distributionId, table.groupName),
    index('assignment_groups_org_dist_idx').on(table.orgId, table.distributionId),
  ],
);

export const assignmentGroupMembers = pgTable(
  'assignment_group_members',
  {
    orgId: uuid('org_id').notNull(),
    groupId: uuid('group_id').notNull(),
    studentId: uuid('student_id').notNull(),
    isRepresentative: boolean('is_representative').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.studentId], name: 'assignment_group_members_pk' }),
    index('assignment_group_members_org_student_idx').on(table.orgId, table.studentId),
  ],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    distributionId: uuid('distribution_id').notNull(),
    studentId: uuid('student_id'),
    groupId: uuid('group_id'),
    currentVersionNo: integer('current_version_no').notNull().default(1),
    status: text('status').$type<'submitted' | 'returned'>().notNull().default('submitted'),
    returnReason: text('return_reason'),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    isLate: boolean('is_late').notNull().default(false),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_submissions_individual')
      .on(table.distributionId, table.studentId)
      .where(sql`student_id IS NOT NULL`),
    uniqueIndex('uq_submissions_group')
      .on(table.distributionId, table.groupId)
      .where(sql`group_id IS NOT NULL`),
    index('submissions_org_dist_status_idx').on(table.orgId, table.distributionId, table.status),
  ],
);

export const submissionVersions = pgTable(
  'submission_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    submissionId: uuid('submission_id').notNull(),
    versionNo: integer('version_no').notNull(),
    uploadedBy: uuid('uploaded_by').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    originalKey: text('original_key'),
    s3Key: text('s3_key'),
    contentSha256: text('content_sha256'),
    scanStatus: text('scan_status')
      .$type<'pending' | 'scanning' | 'ready' | 'failed' | 'quarantined' | 'deleted'>()
      .notNull()
      .default('pending'),
    scanResult: text('scan_result'),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    exifStripped: boolean('exif_stripped').notNull().default(false),
    previewText: text('preview_text'),
    studentNote: text('student_note'),
    rotationDeg: integer('rotation_deg').notNull().default(0),
    annotations: jsonb('annotations').$type<unknown[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('submission_versions_submission_version_uq').on(table.submissionId, table.versionNo),
    index('submission_versions_org_submission_idx').on(table.orgId, table.submissionId, table.versionNo),
  ],
);

export const gradeEntries = pgTable(
  'grade_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    distributionId: uuid('distribution_id').notNull(),
    studentId: uuid('student_id').notNull(),
    submissionId: uuid('submission_id'),
    rubricSelections: jsonb('rubric_selections').$type<Record<string, unknown>>().notNull().default({}),
    baseScore: numeric('base_score', { precision: 6, scale: 2, mode: 'number' }),
    individualAdjustment: numeric('individual_adjustment', { precision: 6, scale: 2, mode: 'number' }).notNull().default(0),
    finalScore: numeric('final_score', { precision: 6, scale: 2, mode: 'number' }),
    teacherComment: text('teacher_comment').notNull().default(''),
    aiPregradeDraft: jsonb('ai_pregrade_draft').$type<Record<string, unknown> | null>(),
    gradingStatus: text('grading_status').$type<'ungraded' | 'draft' | 'published'>().notNull().default('ungraded'),
    gradedBy: uuid('graded_by'),
    gradedAt: timestamp('graded_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('grade_entries_distribution_student_uq').on(table.distributionId, table.studentId),
    index('grade_entries_org_dist_status_idx').on(table.orgId, table.distributionId, table.gradingStatus),
  ],
);

export const gradeAuditLogs = pgTable(
  'grade_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    gradeEntryId: uuid('grade_entry_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    beforeScore: numeric('before_score', { precision: 6, scale: 2, mode: 'number' }),
    afterScore: numeric('after_score', { precision: 6, scale: 2, mode: 'number' }),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('grade_audit_logs_org_entry_idx').on(table.orgId, table.gradeEntryId, table.createdAt)],
);

export const peerReviewAssignments = pgTable(
  'peer_review_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    distributionId: uuid('distribution_id').notNull(),
    reviewerStudentId: uuid('reviewer_student_id').notNull(),
    targetSubmissionId: uuid('target_submission_id').notNull(),
    blindLabel: text('blind_label').notNull(),
    status: text('status').$type<'pending' | 'completed'>().notNull().default('pending'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('peer_review_assignments_reviewer_target_uq').on(
      table.reviewerStudentId,
      table.targetSubmissionId,
    ),
    index('peer_review_assignments_org_dist_idx').on(table.orgId, table.distributionId),
  ],
);

export const peerReviews = pgTable(
  'peer_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    peerReviewAssignmentId: uuid('peer_review_assignment_id').notNull(),
    rubricSelections: jsonb('rubric_selections').$type<Record<string, unknown>>().notNull().default({}),
    comment: text('comment').notNull().default(''),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    isOutlierFlagged: boolean('is_outlier_flagged').notNull().default(false),
    isExcluded: boolean('is_excluded').notNull().default(false),
    excludedReason: text('excluded_reason'),
    excludedBy: uuid('excluded_by'),
  },
  (table) => [
    uniqueIndex('peer_reviews_assignment_uq').on(table.peerReviewAssignmentId),
    index('peer_reviews_org_idx').on(table.orgId, table.submittedAt),
  ],
);

export const assignmentReminders = pgTable(
  'assignment_reminders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    distributionId: uuid('distribution_id').notNull(),
    sentBy: uuid('sent_by').notNull(),
    targetStudentIds: jsonb('target_student_ids').$type<string[]>().notNull().default([]),
    message: text('message').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('assignment_reminders_org_dist_time_idx').on(table.orgId, table.distributionId, table.createdAt)],
);


export const selfDirectedPlans = pgTable(
  'self_directed_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    studentId: uuid('student_id').notNull(),
    courseId: uuid('course_id'),
    advisorTeacherId: uuid('advisor_teacher_id'),
    academicTerm: text('academic_term').notNull(),
    category: text('category').$type<'coding' | 'language' | 'science' | 'humanities' | 'other'>().notNull(),
    title: text('title').notNull(),
    motivation: text('motivation').notNull().default(''),
    targetHours: numeric('target_hours', { precision: 5, scale: 1, mode: 'number' }).notNull().default(18),
    milestones: jsonb('milestones').$type<unknown[]>().notNull().default([]),
    status: text('status')
      .$type<'draft' | 'pending_approval' | 'active' | 'completed' | 'archived'>()
      .notNull()
      .default('draft'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('self_directed_plans_org_student_idx').on(table.orgId, table.studentId, table.createdAt),
    index('self_directed_plans_org_advisor_idx').on(table.orgId, table.advisorTeacherId, table.status),
    index('self_directed_plans_org_status_idx').on(table.orgId, table.status, table.updatedAt),
  ],
);

export const selfDirectedPlanRevisions = pgTable(
  'self_directed_plan_revisions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    planId: uuid('plan_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    revisionType: text('revision_type')
      .$type<'student_revision' | 'teacher_feedback' | 'approval'>()
      .notNull(),
    reason: text('reason').notNull(),
    snapshotBefore: jsonb('snapshot_before').$type<Record<string, unknown> | null>(),
    snapshotAfter: jsonb('snapshot_after').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('self_directed_plan_revisions_org_plan_idx').on(table.orgId, table.planId, table.createdAt),
  ],
);

export const selfDirectedLogs = pgTable(
  'self_directed_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    planId: uuid('plan_id').notNull(),
    studentId: uuid('student_id').notNull(),
    weekNo: integer('week_no').notNull(),
    hoursSpent: numeric('hours_spent', { precision: 4, scale: 1, mode: 'number' }).notNull(),
    moodStatus: text('mood_status').$type<'smooth' | 'stuck' | 'adjust'>().notNull().default('smooth'),
    summary: text('summary').notNull(),
    originalKey: text('original_key'),
    s3Key: text('s3_key'),
    mimeType: text('mime_type'),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    contentSha256: text('content_sha256'),
    scanStatus: text('scan_status')
      .$type<'none' | 'pending' | 'scanning' | 'ready' | 'failed' | 'quarantined' | 'deleted'>()
      .notNull()
      .default('none'),
    exifStripped: boolean('exif_stripped').notNull().default(false),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    teacherAcknowledgedAt: timestamp('teacher_acknowledged_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('self_directed_logs_org_plan_week_idx').on(table.orgId, table.planId, table.weekNo),
    index('self_directed_logs_org_student_idx').on(table.orgId, table.studentId, table.createdAt),
  ],
);

export const selfDirectedExports = pgTable(
  'self_directed_exports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    planId: uuid('plan_id').notNull(),
    studentId: uuid('student_id').notNull(),
    reflection: text('reflection').notNull().default(''),
    status: text('status')
      .$type<'pending' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('pending'),
    s3Key: text('s3_key'),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    within4mbLimit: boolean('within_4mb_limit'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [index('self_directed_exports_org_plan_idx').on(table.orgId, table.planId, table.createdAt)],
);

export const errorNotebookEntries = pgTable(
  'error_notebook_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    studentId: uuid('student_id').notNull(),
    courseId: uuid('course_id'),
    sourceType: text('source_type').$type<'photo' | 'self_assessment'>().notNull().default('photo'),
    sourceQuestionId: uuid('source_question_id'),
    subject: text('subject').notNull(),
    unitName: text('unit_name').notNull(),
    title: text('title').notNull(),
    questionText: text('question_text').notNull().default(''),
    causes: jsonb('causes').$type<string[]>().notNull().default([]),
    solutionNote: text('solution_note').notNull().default(''),
    masteredCount: integer('mastered_count').notNull().default(0),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }),
    originalKey: text('original_key'),
    s3Key: text('s3_key'),
    mimeType: text('mime_type'),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    contentSha256: text('content_sha256'),
    scanStatus: text('scan_status')
      .$type<'none' | 'pending' | 'scanning' | 'ready' | 'failed' | 'quarantined' | 'deleted'>()
      .notNull()
      .default('none'),
    exifStripped: boolean('exif_stripped').notNull().default(false),
    scannedAt: timestamp('scanned_at', { withTimezone: true }),
    rotationDeg: integer('rotation_deg').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('error_notebook_entries_org_student_subject_idx').on(
      table.orgId,
      table.studentId,
      table.subject,
      table.unitName,
    ),
    index('error_notebook_entries_org_student_next_review_idx').on(
      table.orgId,
      table.studentId,
      table.nextReviewAt,
    ),
  ],
);

export const errorReviewLogs = pgTable(
  'error_review_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    entryId: uuid('entry_id').notNull(),
    studentId: uuid('student_id').notNull(),
    outcome: text('outcome').$type<'mastered' | 'needs_practice'>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('error_review_logs_org_entry_idx').on(table.orgId, table.entryId, table.createdAt)],
);

export const selfAssessments = pgTable(
  'self_assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    courseId: uuid('course_id').notNull(),
    createdBy: uuid('created_by').notNull(),
    subject: text('subject').notNull(),
    unitName: text('unit_name').notNull(),
    title: text('title').notNull(),
    phase: text('phase').$type<'pre' | 'post' | 'practice'>().notNull().default('post'),
    isPublished: boolean('is_published').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('self_assessments_org_course_idx').on(table.orgId, table.courseId, table.createdAt),
  ],
);

export const selfAssessmentQuestions = pgTable(
  'self_assessment_questions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    orderIndex: integer('order_index').notNull(),
    conceptTag: text('concept_tag').notNull(),
    stem: text('stem').notNull(),
    options: jsonb('options').$type<string[]>().notNull(),
    correctIndex: integer('correct_index').notNull(),
    explanation: text('explanation').notNull().default(''),
  },
  (table) => [
    index('self_assessment_questions_org_assessment_idx').on(
      table.orgId,
      table.assessmentId,
      table.orderIndex,
    ),
  ],
);

export const selfAssessmentAttempts = pgTable(
  'self_assessment_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    studentId: uuid('student_id').notNull(),
    answers: jsonb('answers').$type<Record<string, unknown>>().notNull(),
    correctCount: integer('correct_count').notNull(),
    totalCount: integer('total_count').notNull(),
    wrongQuestionIds: jsonb('wrong_question_ids').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('self_assessment_attempts_org_assessment_student_idx').on(
      table.orgId,
      table.assessmentId,
      table.studentId,
      table.createdAt,
    ),
  ],
);

export const errorNotebookPrintExports = pgTable(
  'error_notebook_print_exports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull(),
    studentId: uuid('student_id').notNull(),
    subject: text('subject'),
    unitName: text('unit_name'),
    entryIds: jsonb('entry_ids').$type<string[]>().notNull(),
    status: text('status')
      .$type<'pending' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('pending'),
    s3Key: text('s3_key'),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('error_notebook_print_exports_org_student_idx').on(
      table.orgId,
      table.studentId,
      table.createdAt,
    ),
  ],
);

export const sessionClassGroups = pgTable(
  'session_class_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    memberOrgId: uuid('member_org_id').notNull(),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    classLabel: text('class_label').notNull(),
    scope: text('scope').$type<'same_school' | 'cross_school'>().notNull(),
    roleInBridge: text('role_in_bridge')
      .$type<'origin_host' | 'co_class'>()
      .notNull()
      .default('co_class'),
    isCurrentLead: boolean('is_current_lead').notNull().default(false),
    localPracticePaused: boolean('local_practice_paused').notNull().default(false),
    studentsLocked: boolean('students_locked').notNull().default(false),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp('left_at', { withTimezone: true }),
  },
  (table) => [
    index('session_class_groups_org_session_idx').on(
      table.orgId,
      table.sessionId,
      table.joinedAt,
    ),
    uniqueIndex('uq_bridge_single_lead')
      .on(table.sessionId)
      .where(sql`is_current_lead = true`),
  ],
);

export const sessionBridgeInvites = pgTable(
  'session_bridge_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    inviteCode: varchar('invite_code', { length: 12 }).notNull().unique(),
    allowedScope: text('allowed_scope')
      .$type<'same_school' | 'cross_school' | 'both'>()
      .notNull()
      .default('both'),
    maxClasses: integer('max_classes').notNull().default(6),
    createdBy: uuid('created_by').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('session_bridge_invites_org_session_idx').on(
      table.orgId,
      table.sessionId,
      table.createdAt,
    ),
  ],
);

export const sessionTeacherWhispers = pgTable(
  'session_teacher_whispers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    senderUserId: uuid('sender_user_id').notNull(),
    senderClassGroupId: uuid('sender_class_group_id').references(() => sessionClassGroups.id, {
      onDelete: 'set null',
    }),
    senderLabel: text('sender_label').notNull(),
    message: text('message').notNull(),
    isQuickAlert: boolean('is_quick_alert').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('session_teacher_whispers_org_session_idx').on(
      table.orgId,
      table.sessionId,
      table.createdAt,
    ),
  ],
);


export const fieldGuestInvites = pgTable(
  'field_guest_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 6 }).notNull(),
    tokenHash: text('token_hash').notNull(),
    createdBy: uuid('created_by').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('field_guest_invites_code_uq').on(table.code),
    uniqueIndex('field_guest_invites_token_hash_uq').on(table.tokenHash),
    index('field_guest_invites_org_session_idx').on(
      table.orgId,
      table.sessionId,
      table.createdAt,
    ),
  ],
);

export const fieldGuestStreams = pgTable(
  'field_guest_streams',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    inviteId: uuid('invite_id')
      .notNull()
      .references(() => fieldGuestInvites.id, { onDelete: 'cascade' }),
    guestLabel: text('guest_label').notNull(),
    livekitIdentity: text('livekit_identity').notNull(),
    status: text('status')
      .$type<'waiting_preview' | 'approved_on_stage' | 'disconnected'>()
      .notNull()
      .default('waiting_preview'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    disconnectedAt: timestamp('disconnected_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('field_guest_streams_org_session_idx').on(
      table.orgId,
      table.sessionId,
      table.createdAt,
    ),
    index('field_guest_streams_session_status_idx').on(table.sessionId, table.status),
    uniqueIndex('field_guest_streams_livekit_identity_uq').on(table.livekitIdentity),
  ],
);

export const integrationEndpoints = pgTable(
  'integration_endpoints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kind: text('kind')
      .$type<'xapi_lrs' | 'byos_s3' | 'byos_webdav' | 'byos_google_drive' | 'byos_onedrive'>()
      .notNull(),
    name: text('name').notNull(),
    configJson: jsonb('config_json').$type<Record<string, unknown>>().notNull().default({}),
    credentialsEnc: text('credentials_enc'),
    enabled: boolean('enabled').notNull().default(true),
    purgeAfterArchive: boolean('purge_after_archive').notNull().default(false),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('integration_endpoints_org_kind_idx').on(table.orgId, table.kind, table.createdAt),
  ],
);

export const integrationDeliveryLogs = pgTable(
  'integration_delivery_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    endpointId: uuid('endpoint_id')
      .notNull()
      .references(() => integrationEndpoints.id, { onDelete: 'cascade' }),
    deliveryKind: text('delivery_kind').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status')
      .$type<'pending' | 'delivered' | 'failed' | 'purged'>()
      .notNull()
      .default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    payloadSha256: text('payload_sha256'),
    remoteKey: text('remote_key'),
    purgedAt: timestamp('purged_at', { withTimezone: true }),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('integration_delivery_logs_org_kind_idem_uq').on(
      table.orgId,
      table.deliveryKind,
      table.idempotencyKey,
    ),
    index('integration_delivery_logs_org_endpoint_idx').on(
      table.orgId,
      table.endpointId,
      table.createdAt,
    ),
    index('integration_delivery_logs_status_idx').on(table.orgId, table.status, table.createdAt),
  ],
);


export const ltiPlatforms = pgTable(
  'lti_platforms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    issuer: text('issuer').notNull(),
    clientId: text('client_id').notNull(),
    deploymentId: text('deployment_id').notNull(),
    authLoginUrl: text('auth_login_url').notNull(),
    authTokenUrl: text('auth_token_url').notNull(),
    keysetUrl: text('keyset_url').notNull(),
    defaultLaunchMode: text('default_launch_mode')
      .$type<'new_tab' | 'iframe'>()
      .notNull()
      .default('new_tab'),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lti_platforms_org_issuer_idx').on(
      table.orgId,
      table.issuer,
      table.clientId,
      table.deploymentId,
    ),
  ],
);

export const ltiToolKeys = pgTable(
  'lti_tool_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    kid: text('kid').notNull().unique(),
    alg: text('alg').$type<'RS256'>().notNull().default('RS256'),
    publicJwk: jsonb('public_jwk').$type<Record<string, unknown>>().notNull(),
    privateKeyEnc: text('private_key_enc').notNull(),
    status: text('status').$type<'active' | 'next' | 'retired'>().notNull().default('active'),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lti_tool_keys_org_status_idx').on(table.orgId, table.status)],
);

export const ltiLoginStates = pgTable(
  'lti_login_states',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    platformId: uuid('platform_id')
      .notNull()
      .references(() => ltiPlatforms.id, { onDelete: 'cascade' }),
    state: text('state').notNull().unique(),
    nonce: text('nonce').notNull(),
    targetLinkUri: text('target_link_uri').notNull(),
    storageMode: text('storage_mode').$type<'post_message' | 'top_level'>().notNull().default('top_level'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ticketJti: text('ticket_jti').unique(),
    ticketUsedAt: timestamp('ticket_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lti_login_states_org_expiry_idx').on(table.orgId, table.expiresAt)],
);

export const ltiResourceLinks = pgTable(
  'lti_resource_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    platformId: uuid('platform_id')
      .notNull()
      .references(() => ltiPlatforms.id, { onDelete: 'cascade' }),
    resourceLinkId: text('resource_link_id').notNull(),
    contextId: text('context_id'),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    lessonId: uuid('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
    assignmentId: uuid('assignment_id').references(() => assignments.id, { onDelete: 'set null' }),
    agsLineitemsUrl: text('ags_lineitems_url'),
    nrpsContextUrl: text('nrps_context_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lti_resource_links_org_idx').on(table.orgId, table.platformId),
    uniqueIndex('lti_resource_links_platform_link_ctx_uq').on(
      table.platformId,
      table.resourceLinkId,
      table.contextId,
    ),
  ],
);

export const ltiGradeSyncLogs = pgTable(
  'lti_grade_sync_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    resourceLinkId: uuid('resource_link_id')
      .notNull()
      .references(() => ltiResourceLinks.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    scoreGiven: numeric('score_given', { precision: 8, scale: 2, mode: 'number' }).notNull(),
    scoreMaximum: numeric('score_maximum', { precision: 8, scale: 2, mode: 'number' }).notNull(),
    status: text('status').$type<'pending' | 'synced' | 'failed'>().notNull().default('pending'),
    errorMessage: text('error_message'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('lti_grade_sync_logs_org_idx').on(table.orgId, table.resourceLinkId, table.createdAt),
  ],
);
