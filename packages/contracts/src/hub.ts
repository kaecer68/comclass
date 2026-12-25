import { z } from 'zod';

export const HUB_RESOURCE_TYPES = [
  'lesson_pack',
  'interactive_video',
  'embedded_deck',
  'public_vod',
  'live_showcase',
] as const;
export const HubResourceTypeSchema = z.enum(HUB_RESOURCE_TYPES);

export const HUB_LICENSE_TYPES = [
  'cc_by',
  'cc_by_sa',
  'cc_by_nc_sa',
  'cc0',
  'external_embed_only',
  'all_rights_reserved',
] as const;
export const HubLicenseTypeSchema = z.enum(HUB_LICENSE_TYPES);

export const HubTrustTierSchema = z.enum(['ai_draft', 'classroom_tested', 'peer_verified']);
export const HubAiProvenanceSchema = z.enum(['human', 'ai_assisted', 'notebooklm_derived']);
export const HubHardwareTierSchema = z.enum(['projector_only', 'student_tablets', 'self_paced']);
export const HubVisibilitySchema = z.enum(['private', 'public']);
export const HubEmbedProviderSchema = z.enum([
  'none',
  'youtube',
  'canva',
  'google_slides',
  'phet',
  'openstax',
  'mit_ocw',
  'ntu_ocw',
  'hls_vod',
]);
export const HubPublisherSchema = z.enum([
  'kang_hsuan',
  'han_lin',
  'nan_yi',
  'lung_teng',
  'tai_yu',
  'san_min',
  'cross_disciplinary',
]);
export const HubUserRoleSchema = z.enum(['creator', 'learner', 'moderator', 'admin']);
export const HubMediaAssetTypeSchema = z.enum([
  'vod_hls',
  'caption_vtt',
  'audio_overview',
  'mindmap_image',
]);
export const HubTakedownCaseTypeSchema = z.enum([
  'copyright',
  'privacy_student',
  'child_safety',
  'broken_link',
]);
export const HubTakedownStatusSchema = z.enum([
  'open',
  'taken_down',
  'counter_noticed',
  'restored',
  'dismissed',
]);
export const HubPartnerTypeSchema = z.enum(['county_node', 'plc_showcase', 'creator_fellow']);
export const HubCollectionVisibilitySchema = z.enum(['private', 'unlisted', 'public', 'plc_showcase']);

export interface HubEmbedValidation {
  ok: boolean;
  provider: z.infer<typeof HubEmbedProviderSchema>;
  normalizedUrl: string | null;
}

function parseUrl(value: string): URL | null {
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim())
      ? value.trim()
      : `https://${value.trim()}`;
    return new URL(withScheme);
  } catch {
    return null;
  }
}

function cleanHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

/** 僅允許 S4 白名單來源；YouTube 一律正規化為 youtube-nocookie.com。 */
export function validateHubEmbedUrl(value: string | null | undefined): HubEmbedValidation {
  if (!value || !value.trim()) {
    return { ok: true, provider: 'none', normalizedUrl: null };
  }
  const url = parseUrl(value);
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    return { ok: false, provider: 'none', normalizedUrl: null };
  }
  const host = cleanHost(url.hostname);

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    let videoId = '';
    if (host === 'youtu.be') videoId = url.pathname.split('/').filter(Boolean)[0] ?? '';
    else if (url.pathname.startsWith('/embed/')) videoId = url.pathname.split('/')[2] ?? '';
    else if (url.pathname.startsWith('/shorts/')) videoId = url.pathname.split('/')[2] ?? '';
    else videoId = url.searchParams.get('v') ?? '';
    if (!/^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
      return { ok: false, provider: 'none', normalizedUrl: null };
    }
    return {
      ok: true,
      provider: 'youtube',
      normalizedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
    };
  }

  if (host === 'canva.com') {
    const match = url.pathname.match(/^\/design\/([A-Za-z0-9_-]+)(?:\/[^/]+)*\/view\/?$/);
    if (!match) return { ok: false, provider: 'none', normalizedUrl: null };
    const normalized = new URL(`https://www.canva.com/design/${match[1]}/view`);
    normalized.searchParams.set('embed', '');
    return { ok: true, provider: 'canva', normalizedUrl: normalized.toString().replace('embed=', 'embed') };
  }

  if (host === 'docs.google.com') {
    const match = url.pathname.match(/^\/presentation\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    if (!match) return { ok: false, provider: 'none', normalizedUrl: null };
    return {
      ok: true,
      provider: 'google_slides',
      normalizedUrl: `https://docs.google.com/presentation/d/${match[1]}/embed`,
    };
  }

  if (host === 'phet.colorado.edu') {
    return { ok: true, provider: 'phet', normalizedUrl: url.toString() };
  }
  if (host === 'openstax.org') {
    return { ok: true, provider: 'openstax', normalizedUrl: url.toString() };
  }
  if (host === 'ocw.mit.edu') {
    return { ok: true, provider: 'mit_ocw', normalizedUrl: url.toString() };
  }
  if (host === 'ocw.aca.ntu.edu.tw') {
    return { ok: true, provider: 'ntu_ocw', normalizedUrl: url.toString() };
  }
  return { ok: false, provider: 'none', normalizedUrl: null };
}

export const HUB_EMBED_ALLOWLIST = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'canva.com',
  'docs.google.com',
  'phet.colorado.edu',
  'openstax.org',
  'ocw.mit.edu',
  'ocw.aca.ntu.edu.tw',
] as const;

export function normalizeHubEmbedUrl(value: string | null | undefined): string | null {
  const result = validateHubEmbedUrl(value);
  return result.ok ? result.normalizedUrl : null;
}

export const HubCheckpointSchema = z.object({
  id: z.string().uuid().optional(),
  versionId: z.string().uuid().optional(),
  triggerType: z.enum(['timestamp_sec', 'slide_index']),
  triggerValue: z.number().int().min(0),
  promptType: z.enum(['single_choice', 'reflection', 'checkpoint_note']),
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type HubCheckpointInput = z.infer<typeof HubCheckpointSchema>;

export const HubCheckpointUpdateSchema = HubCheckpointSchema.partial();

export const HubTaxonomyInputSchema = z.object({
  publisher: HubPublisherSchema,
  unitLabel: z.string().default(''),
  curriculumCodes: z.array(z.string()).default([]),
  verifiedByCount: z.number().int().min(1).default(1),
});

export const HubCopyrightDeclarationsSchema = z.union([
  z.array(z.boolean()).length(4),
  z.record(z.string(), z.unknown()),
]);

export const HubResourceCreateSchema = z.object({
  title: z.string().trim().min(1),
  summary: z.string().default(''),
  subject: z.string().default(''),
  gradeBand: z.string().default(''),
  durationBucket: z.string().default(''),
  hardwareTier: HubHardwareTierSchema.default('projector_only'),
  resourceType: HubResourceTypeSchema.default('lesson_pack'),
  aiProvenance: HubAiProvenanceSchema.default('human'),
  licenseType: HubLicenseTypeSchema.default('cc_by'),
  commerceEligible: z.boolean().default(false),
  visibility: HubVisibilitySchema.default('private'),
  slug: z.string().optional(),
  embedUrl: z.string().nullable().optional(),
  snapshot: z.record(z.string(), z.unknown()).default({}),
  checkpoints: z.array(HubCheckpointSchema).default([]),
  taxonomy: z.array(HubTaxonomyInputSchema).default([]),
  coAuthors: z.array(z.unknown()).default([]),
  plcName: z.string().nullable().optional(),
  linkedObservationCount: z.number().int().min(0).default(0),
  copyrightDeclarations: HubCopyrightDeclarationsSchema.default({}),
  copyrightScan: z.record(z.string(), z.unknown()).optional(),
  forkedFromVersionId: z.string().uuid().nullable().optional(),
  forkLineageDepth: z.number().int().min(0).default(0),
});
export type HubResourceCreateInput = z.infer<typeof HubResourceCreateSchema>;

export const HubResourceQuerySchema = z.object({
  q: z.string().optional(),
  search: z.string().optional(),
  gradeBand: z.string().optional(),
  subject: z.string().optional(),
  publisher: HubPublisherSchema.optional(),
  hardwareTier: HubHardwareTierSchema.optional(),
  trustTier: HubTrustTierSchema.optional(),
  resourceType: HubResourceTypeSchema.optional(),
  licenseType: HubLicenseTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const HubProgressUpdateSchema = z.object({
  versionId: z.string().uuid().nullable().optional(),
  completedCheckpoints: z.array(z.union([z.string(), z.number()])).default([]),
  watchedSeconds: z.number().int().min(0).default(0),
  notesText: z.string().default(''),
});

export const HubReviewCreateSchema = z.object({
  easeScore: z.number().int().min(1).max(5),
  fitLevel: z.enum(['remedial', 'general', 'advanced']),
  classroomNote: z.string().max(2000).default(''),
  verifiedAdopted: z.boolean().default(false),
});
export type HubReviewCreateInput = z.infer<typeof HubReviewCreateSchema>;

export const HubBookmarkUpsertSchema = z.object({
  resourceId: z.string().uuid(),
  tagLabel: z.string().default(''),
  tagColor: z.string().default('yellow'),
  personalNote: z.string().default(''),
  lastSeenVersionNum: z.number().int().min(1).nullable().optional(),
});

export const HubCollectionCreateSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().default(''),
  visibility: HubCollectionVisibilitySchema.default('private'),
  plcName: z.string().nullable().optional(),
  countyCode: z.string().nullable().optional(),
});
export const HubCollectionUpdateSchema = HubCollectionCreateSchema.partial();
export type HubCollectionCreateInput = z.infer<typeof HubCollectionCreateSchema>;

export const HubCollectionItemSchema = z.object({
  resourceId: z.string().uuid(),
  sortOrder: z.number().int().min(0).default(0),
  curatorNote: z.string().default(''),
});

export const HubTakedownNoticeSchema = z.object({
  resourceId: z.string().uuid(),
  versionId: z.string().uuid().nullable().optional(),
  caseType: HubTakedownCaseTypeSchema,
  reporterEmail: z.string().email(),
  reporterName: z.string().trim().min(1),
  claimDetail: z.string().trim().min(1),
  goodFaithDeclaration: z.boolean().default(true),
});
export type HubTakedownNoticeInput = z.infer<typeof HubTakedownNoticeSchema>;

export const HubCounterNoticeSchema = z.object({
  counterDetail: z.string().trim().min(1),
  contactInfo: z.string().trim().min(1).optional(),
  goodFaithDeclaration: z.boolean().default(true),
});

export const HubPartnerApplicationSchema = z.object({
  partnerType: HubPartnerTypeSchema,
  orgName: z.string().trim().min(1),
  countyCode: z.string().nullable().optional(),
  contactName: z.string().trim().min(1),
  contactEmail: z.string().email(),
  subjectFocus: z.string().default(''),
});
export type HubPartnerApplicationInput = z.infer<typeof HubPartnerApplicationSchema>;

export const HubAuthRegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().trim().min(1),
  countyCode: z.string().nullable().optional(),
  schoolTier: z.string().nullable().optional(),
});
export const HubAuthLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type HubAuthRegisterInput = z.infer<typeof HubAuthRegisterSchema>;
export type HubAuthLoginInput = z.infer<typeof HubAuthLoginSchema>;

export const HubBridgePublishSchema = z.object({
  lessonId: z.string().uuid().optional(),
  resourceType: HubResourceTypeSchema.default('lesson_pack'),
  title: z.string().trim().min(1).optional(),
  summary: z.string().optional(),
  subject: z.string().optional(),
  gradeBand: z.string().optional(),
  durationBucket: z.string().optional(),
  hardwareTier: HubHardwareTierSchema.optional(),
  licenseType: HubLicenseTypeSchema.default('cc_by'),
  embedUrl: z.string().nullable().optional(),
  snapshot: z.record(z.string(), z.unknown()).optional(),
  checkpoints: z.array(HubCheckpointSchema).default([]),
  copyrightDeclarations: HubCopyrightDeclarationsSchema.default({}),
  containsStudentMedia: z.boolean().default(false),
  studentMediaRelease: z.boolean().default(false),
  studentImageRelease: z.boolean().optional(),
  coAuthors: z.array(z.unknown()).default([]),
  plcName: z.string().nullable().optional(),
  linkedObservationCount: z.number().int().min(0).default(0),
  aiProvenance: HubAiProvenanceSchema.default('human'),
});
export type HubBridgePublishInput = z.infer<typeof HubBridgePublishSchema>;

export const HubBridgeForkSchema = z.object({
  hubVersionId: z.string().uuid().optional(),
  versionId: z.string().uuid().optional(),
  licenseType: HubLicenseTypeSchema.optional(),
  countyCode: z.string().nullable().optional(),
});
export type HubBridgeForkInput = z.infer<typeof HubBridgeForkSchema>;

export const HubBridgeForkResponseSchema = z.object({
  lessonId: z.string().uuid(),
  title: z.string(),
  licenseType: HubLicenseTypeSchema,
  forkedFromHubVersionId: z.string().uuid(),
  attribution: z.record(z.string(), z.unknown()),
  sourceResourceId: z.string().uuid(),
});
export type HubBridgeForkResponse = z.infer<typeof HubBridgeForkResponseSchema>;

export const HubEvidenceReportSchema = z.object({
  generatedAt: z.string(),
  teacherName: z.string(),
  plcName: z.string().nullable(),
  coAuthors: z.array(z.unknown()),
  resources: z.array(z.record(z.string(), z.unknown())),
  linkedObservationCount: z.number().int(),
  totalResources: z.number().int(),
  markdown: z.string(),
  filename: z.string(),
});
export type HubEvidenceReport = z.infer<typeof HubEvidenceReportSchema>;

export const HubContributorCreditSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  delta: z.number().int(),
  reason: z.enum(['publish_verified', 'checkpoint_remix', 'ai_import_redeem']),
  referenceResourceId: z.string().uuid().nullable(),
  createdAt: z.string(),
});

export const HubTakedownCounterNoticeSchema = HubCounterNoticeSchema;
