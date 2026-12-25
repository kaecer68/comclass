import { z } from 'zod';

export const IntegrationEndpointKindSchema = z.enum([
  'xapi_lrs',
  'byos_s3',
  'byos_webdav',
  'byos_google_drive',
  'byos_onedrive',
]);
export type IntegrationEndpointKind = z.infer<typeof IntegrationEndpointKindSchema>;

export const IntegrationEndpointSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  kind: IntegrationEndpointKindSchema,
  name: z.string().min(1),
  config: z.record(z.string(), z.unknown()),
  hasCredentials: z.boolean(),
  enabled: z.boolean(),
  purgeAfterArchive: z.boolean(),
  createdBy: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IntegrationEndpoint = z.infer<typeof IntegrationEndpointSchema>;

export const IntegrationEndpointListResponseSchema = z.object({
  endpoints: z.array(IntegrationEndpointSchema),
});
export type IntegrationEndpointListResponse = z.infer<typeof IntegrationEndpointListResponseSchema>;

export const CreateIntegrationEndpointSchema = z.object({
  kind: IntegrationEndpointKindSchema,
  name: z.string().trim().min(1).max(120),
  config: z.record(z.string(), z.unknown()).default({}),
  credentials: z.record(z.string(), z.string()).optional(),
  enabled: z.boolean().default(true),
  purgeAfterArchive: z.boolean().default(false),
});
export type CreateIntegrationEndpointInput = z.infer<typeof CreateIntegrationEndpointSchema>;

export const UpdateIntegrationEndpointSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  credentials: z.record(z.string(), z.string()).optional(),
  enabled: z.boolean().optional(),
  purgeAfterArchive: z.boolean().optional(),
});
export type UpdateIntegrationEndpointInput = z.infer<typeof UpdateIntegrationEndpointSchema>;

export const IntegrationDeliveryLogSchema = z.object({
  id: z.string().uuid(),
  orgId: z.string().uuid(),
  endpointId: z.string().uuid(),
  deliveryKind: z.string().min(1),
  idempotencyKey: z.string().min(1),
  status: z.enum(['pending', 'delivered', 'failed', 'purged']),
  attemptCount: z.number().int().nonnegative(),
  payloadSha256: z.string().nullable(),
  remoteKey: z.string().nullable(),
  purgedAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
});
export type IntegrationDeliveryLog = z.infer<typeof IntegrationDeliveryLogSchema>;

export const IntegrationDeliveryLogListResponseSchema = z.object({
  logs: z.array(IntegrationDeliveryLogSchema),
});
export type IntegrationDeliveryLogListResponse = z.infer<typeof IntegrationDeliveryLogListResponseSchema>;

export const OidcTemplateStatusSchema = z.object({
  id: z.string(),
  label: z.string(),
  issuer: z.string(),
  scopes: z.string(),
  enabled: z.boolean(),
  claimMapping: z.record(z.string(), z.string()),
});
export type OidcTemplateStatus = z.infer<typeof OidcTemplateStatusSchema>;

export const OidcStatusResponseSchema = z.object({
  templates: z.array(OidcTemplateStatusSchema),
  configuredProviders: z.array(z.object({ id: z.string(), label: z.string() })),
  defaultRole: z.enum(['teacher', 'student']),
  allowedEmailDomains: z.array(z.string()),
  claimMappingOverride: z.record(z.string(), z.string()).nullable(),
});
export type OidcStatusResponse = z.infer<typeof OidcStatusResponseSchema>;

export const RosterEncodingSchema = z.enum(['auto', 'utf-8', 'big5']);
export const RosterImportRequestSchema = z
  .object({
    content: z.string().optional(),
    contentBase64: z.string().optional(),
    encoding: RosterEncodingSchema.default('auto'),
    columnMapping: z.record(z.string(), z.string()).optional(),
    defaultSubject: z.string().trim().min(1).default('綜合'),
    defaultGradeBand: z.string().trim().min(1).default('國中'),
    defaultAcademicTerm: z.string().trim().min(1).default('2026-1'),
    defaultCourseName: z.string().trim().min(1).optional(),
  })
  .refine((value) => Boolean(value.content?.trim() || value.contentBase64?.trim()), {
    message: '請提供名冊文字或檔案內容',
  });
export type RosterImportRequest = z.infer<typeof RosterImportRequestSchema>;

export const RosterImportWarningSchema = z.object({
  row: z.number().int().positive(),
  field: z.string(),
  message: z.string(),
});
export type RosterImportWarning = z.infer<typeof RosterImportWarningSchema>;

export const RosterPreviewResponseSchema = z.object({
  detectedColumns: z.array(z.string()),
  mapping: z.record(z.string(), z.string()),
  totalRows: z.number().int().nonnegative(),
  validRows: z.number().int().nonnegative(),
  warnings: z.array(RosterImportWarningSchema),
  estimatedNewUsers: z.number().int().nonnegative(),
  estimatedUpdatedUsers: z.number().int().nonnegative(),
  estimatedNewCourses: z.number().int().nonnegative(),
  estimatedNewEnrollments: z.number().int().nonnegative(),
  courses: z.array(z.string()),
  encodingUsed: z.enum(['utf-8', 'big5']),
});
export type RosterPreviewResponse = z.infer<typeof RosterPreviewResponseSchema>;

export const RosterApplyResponseSchema = RosterPreviewResponseSchema.extend({
  createdUsers: z.number().int().nonnegative(),
  updatedUsers: z.number().int().nonnegative(),
  createdCourses: z.number().int().nonnegative(),
  createdEnrollments: z.number().int().nonnegative(),
});
export type RosterApplyResponse = z.infer<typeof RosterApplyResponseSchema>;

export const GradeExportFormatSchema = z.enum(['csv', 'xlsx']);
export const GradeExportQuerySchema = z.object({
  courseId: z.string().uuid(),
  format: GradeExportFormatSchema.default('csv'),
  mode: z.enum(['standard', 'quanyi', 'xinhe']).default('quanyi'),
});
export type GradeExportQuery = z.infer<typeof GradeExportQuerySchema>;

export const XapiVersionSchema = z.enum(['1.0.3', '2.0.0']);
export type XapiVersion = z.infer<typeof XapiVersionSchema>;

const XapiLanguageMapSchema = z.record(z.string(), z.string());

const XapiActorSchema = z
  .object({
    objectType: z.literal('Agent').optional(),
    name: z.string().min(1).optional(),
    mbox: z.string().regex(/^mailto:[^@\s]+@[^@\s]+$/i).optional(),
    account: z
      .object({
        homePage: z.string().url(),
        name: z.string().min(1),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((actor) => Boolean(actor.mbox || actor.account), {
    message: 'xAPI actor 必須提供 mbox 或 account',
  });

const XapiVerbSchema = z
  .object({
    id: z.string().url(),
    display: XapiLanguageMapSchema.optional(),
  })
  .strict();

const XapiActivityDefinitionSchema = z
  .object({
    name: XapiLanguageMapSchema.optional(),
    description: XapiLanguageMapSchema.optional(),
    type: z.string().url().optional(),
    moreInfo: z.string().url().optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const XapiObjectSchema = z
  .object({
    id: z.string().url(),
    objectType: z.literal('Activity').optional(),
    definition: XapiActivityDefinitionSchema.optional(),
  })
  .strict();

const XapiScoreSchema = z
  .object({
    scaled: z.number().min(-1).max(1).optional(),
    raw: z.number().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
  })
  .strict();

const XapiResultSchema = z
  .object({
    score: XapiScoreSchema.optional(),
    success: z.boolean().optional(),
    completion: z.boolean().optional(),
    duration: z.string().min(1).optional(),
    response: z.string().optional(),
  })
  .strict();

const XapiContextSchema = z
  .object({
    language: z.string().min(1).optional(),
    extensions: z.record(z.string(), z.unknown()).optional(),
    contextActivities: z.record(z.string(), z.array(z.unknown())).optional(),
  })
  .strict();

export const XapiStatementSchema = z
  .object({
    id: z.string().uuid(),
    actor: XapiActorSchema,
    verb: XapiVerbSchema,
    object: XapiObjectSchema,
    result: XapiResultSchema.optional(),
    context: XapiContextSchema.optional(),
    timestamp: z.string().datetime().optional(),
    authority: XapiActorSchema.optional(),
    version: XapiVersionSchema.optional(),
  })
  .strict();
export type XapiStatement = z.infer<typeof XapiStatementSchema>;

export const XapiStatementBatchSchema = z.object({
  statements: z.array(XapiStatementSchema).min(1),
});
export type XapiStatementBatch = z.infer<typeof XapiStatementBatchSchema>;

export const XapiExportQuerySchema = z.object({
  format: z.enum(['json', 'ndjson']).default('json'),
  courseId: z.string().uuid().optional(),
  assignmentId: z.string().uuid().optional(),
});
export type XapiExportQuery = z.infer<typeof XapiExportQuerySchema>;

export const XapiPushRequestSchema = z.object({
  endpointId: z.string().uuid(),
  courseId: z.string().uuid().optional(),
  assignmentId: z.string().uuid().optional(),
});
export type XapiPushRequest = z.infer<typeof XapiPushRequestSchema>;

export const ByosArchiveRequestSchema = z.object({
  courseId: z.string().uuid().optional(),
  remoteKey: z.string().trim().min(1).max(512).optional(),
  contentBase64: z.string().optional(),
  contentType: z.string().min(1).max(160).default('application/zip'),
  idempotencyKey: z.string().trim().min(1).max(240).optional(),
  tempKey: z.string().trim().min(1).max(512).optional(),
});
export type ByosArchiveRequest = z.infer<typeof ByosArchiveRequestSchema>;

export const ByosArchiveResponseSchema = z.object({
  deliveryId: z.string().uuid(),
  status: z.enum(['pending', 'delivered', 'failed', 'purged']),
  remoteKey: z.string().nullable(),
  payloadSha256: z.string().nullable(),
  purged: z.boolean(),
  attemptCount: z.number().int().nonnegative(),
  errorMessage: z.string().nullable(),
});
export type ByosArchiveResponse = z.infer<typeof ByosArchiveResponseSchema>;

export const PADS_PROFILE_VERSION = '1.0.0';
export const PADS_ALIGNMENT_EXTENSION_KEY =
  'https://w3id.org/xapi/acrossx/extensions/alignment';
export const PADS_ACTOR_HOMEPAGE = 'https://comclass.org';
