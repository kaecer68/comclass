import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const hubUsers = pgTable('hub_users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  role: text('role').$type<'creator' | 'learner' | 'moderator' | 'admin'>().notNull().default('creator'),
  linkedSchoolOrgHash: text('linked_school_org_hash'),
  countyCode: text('county_code'),
  schoolTier: text('school_tier'),
  bio: text('bio'),
  plcBadge: text('plc_badge'),
  infringementStrikes: integer('infringement_strikes').notNull().default(0),
  publishingSuspended: boolean('publishing_suspended').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubResources = pgTable(
  'hub_resources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id').notNull(),
    slug: text('slug').notNull().unique(),
    resourceType: text('resource_type').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    subject: text('subject').notNull().default(''),
    gradeBand: text('grade_band').notNull().default(''),
    durationBucket: text('duration_bucket').notNull().default(''),
    hardwareTier: text('hardware_tier').notNull().default('projector_only'),
    trustTier: text('trust_tier').notNull().default('ai_draft'),
    aiProvenance: text('ai_provenance').notNull().default('human'),
    licenseType: text('license_type').notNull(),
    visibility: text('visibility').notNull().default('private'),
    commerceEligible: boolean('commerce_eligible').notNull().default(false),
    latestVersionId: uuid('latest_version_id'),
    forkedFromVersionId: uuid('forked_from_version_id'),
    forkLineageDepth: integer('fork_lineage_depth').notNull().default(0),
    adoptedSchoolsCount: integer('adopted_schools_count').notNull().default(0),
    adoptedCountiesCount: integer('adopted_counties_count').notNull().default(0),
    forkCount: integer('fork_count').notNull().default(0),
    bookmarkCount: integer('bookmark_count').notNull().default(0),
    status: text('status').notNull().default('active'),
    searchTsv: text('search_tsv'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('hub_resources_author_idx').on(table.authorId)],
);

export const hubContentVersions = pgTable(
  'hub_content_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resourceId: uuid('resource_id').notNull(),
    versionNum: integer('version_num').notNull(),
    snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull().default({}),
    embedProvider: text('embed_provider').notNull().default('none'),
    embedUrl: text('embed_url'),
    linkStatus: text('link_status').notNull().default('healthy'),
    linkCheckedAt: timestamp('link_checked_at', { withTimezone: true }),
    linkFailureSince: timestamp('link_failure_since', { withTimezone: true }),
    coAuthors: jsonb('co_authors').$type<unknown[]>().notNull().default([]),
    plcName: text('plc_name'),
    linkedObservationCount: integer('linked_observation_count').notNull().default(0),
    copyrightDeclarationJson: jsonb('copyright_declaration_json').$type<Record<string, unknown>>().notNull().default({}),
    provenanceSignature: text('provenance_signature'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('hub_content_versions_resource_version_uq').on(table.resourceId, table.versionNum)],
);

export const hubResourceTaxonomy = pgTable('hub_resource_taxonomy', {
  id: uuid('id').primaryKey().defaultRandom(),
  resourceId: uuid('resource_id').notNull(),
  publisher: text('publisher').notNull(),
  unitLabel: text('unit_label').notNull().default(''),
  curriculumCodes: text('curriculum_codes').array().notNull().default([]),
  verifiedByCount: integer('verified_by_count').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubVideoCheckpoints = pgTable('hub_video_checkpoints', {
  id: uuid('id').primaryKey().defaultRandom(),
  versionId: uuid('version_id').notNull(),
  triggerType: text('trigger_type').notNull(),
  triggerValue: integer('trigger_value').notNull(),
  promptType: text('prompt_type').notNull(),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubMediaAssets = pgTable('hub_media_assets', {
  id: uuid('id').primaryKey().defaultRandom(),
  versionId: uuid('version_id').notNull(),
  assetType: text('asset_type').notNull(),
  originalKey: text('original_key'),
  cleanKey: text('clean_key'),
  mimeType: text('mime_type'),
  sizeBytes: integer('size_bytes'),
  scanStatus: text('scan_status').notNull().default('pending'),
  exifStripped: boolean('exif_stripped').notNull().default(false),
  studentReleaseVerified: boolean('student_release_verified').notNull().default(false),
  scanResult: text('scan_result'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubCollections = pgTable('hub_collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  visibility: text('visibility').notNull().default('private'),
  plcName: text('plc_name'),
  countyCode: text('county_code'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubCollectionItems = pgTable('hub_collection_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  collectionId: uuid('collection_id').notNull(),
  resourceId: uuid('resource_id').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  curatorNote: text('curator_note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubBookmarks = pgTable('hub_bookmarks', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  resourceId: uuid('resource_id').notNull(),
  tagLabel: text('tag_label').notNull().default(''),
  tagColor: text('tag_color').notNull().default('yellow'),
  personalNote: text('personal_note').notNull().default(''),
  lastSeenVersionNum: integer('last_seen_version_num'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubLearnerProgress = pgTable('hub_learner_progress', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  resourceId: uuid('resource_id').notNull(),
  versionId: uuid('version_id'),
  completedCheckpoints: jsonb('completed_checkpoints').$type<unknown[]>().notNull().default([]),
  watchedSeconds: integer('watched_seconds').notNull().default(0),
  notesText: text('notes_text').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubPracticeReviews = pgTable('hub_practice_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  resourceId: uuid('resource_id').notNull(),
  reviewerId: uuid('reviewer_id').notNull(),
  easeScore: integer('ease_score').notNull(),
  fitLevel: text('fit_level').notNull(),
  classroomNote: text('classroom_note').notNull().default(''),
  verifiedAdopted: boolean('verified_adopted').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubTakedownCases = pgTable('hub_takedown_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  resourceId: uuid('resource_id').notNull(),
  versionId: uuid('version_id'),
  caseType: text('case_type').notNull(),
  reporterEmail: text('reporter_email').notNull(),
  reporterName: text('reporter_name').notNull(),
  claimDetail: text('claim_detail').notNull(),
  status: text('status').notNull().default('open'),
  takedownAt: timestamp('takedown_at', { withTimezone: true }),
  counterNoticeAt: timestamp('counter_notice_at', { withTimezone: true }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  auditTrailJson: jsonb('audit_trail_json').$type<unknown[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubContributorCredits = pgTable('hub_contributor_credits', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull(),
  delta: integer('delta').notNull(),
  reason: text('reason').notNull(),
  referenceResourceId: uuid('reference_resource_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubPartnerApplications = pgTable('hub_partner_applications', {
  id: uuid('id').primaryKey().defaultRandom(),
  partnerType: text('partner_type').notNull(),
  orgName: text('org_name').notNull(),
  countyCode: text('county_code'),
  contactName: text('contact_name').notNull(),
  contactEmail: text('contact_email').notNull(),
  subjectFocus: text('subject_focus').notNull().default(''),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hubResourceAdoptions = pgTable(
  'hub_resource_adoptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    resourceId: uuid('resource_id').notNull(),
    schoolOrgHash: text('school_org_hash').notNull(),
    countyCode: text('county_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('hub_resource_adoptions_resource_school_uq').on(table.resourceId, table.schoolOrgHash)],
);
