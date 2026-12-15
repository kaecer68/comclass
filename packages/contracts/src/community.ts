import { z } from 'zod';

export const COMMUNITY_ATTACHMENT_LIMITS = {
  documentMaxBytes: 25 * 1024 * 1024,
  mediaMaxBytes: 50 * 1024 * 1024,
  retentionDays: 365,
  maxAttachmentsPerMessage: 10,
  maxContentLength: 4000,
  maxPinsPerStudent: 2,
  withdrawWindowMs: 5 * 60 * 1000,
  wsTokenTtlSeconds: 600,
  stickyNoteMaxLength: 60,
} as const;

export const COMMUNITY_WS_TOKEN_SCOPE = 'community' as const;

export const COMMUNITY_DOCUMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
] as const;

export const COMMUNITY_MEDIA_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/webm',
  'audio/ogg',
  'video/webm',
  'video/mp4',
] as const;

export type CommunityDocumentMime = (typeof COMMUNITY_DOCUMENT_MIME_TYPES)[number];
export type CommunityMediaMime = (typeof COMMUNITY_MEDIA_MIME_TYPES)[number];

export function normalizeCommunityMimeType(mimeType: string): string {
  return mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function validateCommunityAttachmentInput(input: {
  mimeType: string;
  sizeBytes: number;
  kind?: 'file' | 'voice';
}): { ok: true; mimeType: string; kind: 'file' | 'voice'; maxBytes: number } | {
  ok: false;
  message: string;
} {
  const normalized = normalizeCommunityMimeType(input.mimeType);
  const isMedia =
    (COMMUNITY_MEDIA_MIME_TYPES as readonly string[]).includes(normalized) ||
    normalized.startsWith('audio/') ||
    normalized.startsWith('video/');
  const isDocument = (COMMUNITY_DOCUMENT_MIME_TYPES as readonly string[]).includes(normalized);
  if (!isMedia && !isDocument) {
    return { ok: false, message: '不支援的附件類型' };
  }
  const maxBytes = isMedia
    ? COMMUNITY_ATTACHMENT_LIMITS.mediaMaxBytes
    : COMMUNITY_ATTACHMENT_LIMITS.documentMaxBytes;
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > maxBytes) {
    return {
      ok: false,
      message: isMedia
        ? '語音或影音檔案不可超過 50MB'
        : '文件或圖片不可超過 25MB',
    };
  }
  const kind = input.kind ?? (normalized.startsWith('audio/') ? 'voice' : 'file');
  if (kind === 'voice' && !normalized.startsWith('audio/')) {
    return { ok: false, message: '語音留言必須是音訊格式' };
  }
  return { ok: true, mimeType: normalized, kind, maxBytes };
}

export const CommunityGroupKindSchema = z.enum(['course', 'class', 'custom']);
export const CommunityGroupModeSchema = z.enum(['discussion', 'announcement']);
export const CommunityMemberRoleSchema = z.enum(['teacher', 'student']);
export const CommunityMessageKindSchema = z.enum(['message', 'announcement', 'system']);
export const CommunityAttachmentKindSchema = z.enum(['file', 'voice']);
export const CommunityAttachmentStatusSchema = z.enum([
  'pending',
  'scanning',
  'ready',
  'failed',
  'quarantined',
  'deleted',
]);
export const CommunityPinTargetTypeSchema = z.enum(['message', 'attachment']);
export const CommunityStickyNoteColorSchema = z.enum([
  'emerald',
  'sky',
  'amber',
  'rose',
  'violet',
  'slate',
]);
export type CommunityGroupKind = z.infer<typeof CommunityGroupKindSchema>;
export type CommunityGroupMode = z.infer<typeof CommunityGroupModeSchema>;
export type CommunityMemberRole = z.infer<typeof CommunityMemberRoleSchema>;
export type CommunityMessageKind = z.infer<typeof CommunityMessageKindSchema>;
export type CommunityAttachmentKind = z.infer<typeof CommunityAttachmentKindSchema>;
export type CommunityAttachmentStatus = z.infer<typeof CommunityAttachmentStatusSchema>;
export type CommunityPinTargetType = z.infer<typeof CommunityPinTargetTypeSchema>;
export type CommunityStickyNoteColor = z.infer<typeof CommunityStickyNoteColorSchema>;

export const CommunityAttachmentSchema = z.object({
  id: z.string().uuid(),
  groupId: z.string().uuid(),
  messageId: z.string().uuid().nullable(),
  uploaderUserId: z.string().uuid(),
  uploaderDisplayName: z.string(),
  kind: CommunityAttachmentKindSchema,
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  status: CommunityAttachmentStatusSchema,
  exifStripped: z.boolean(),
  pinId: z.string().uuid().nullable(),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
});
export type CommunityAttachment = z.infer<typeof CommunityAttachmentSchema>;

export const CommunityMessageSchema = z.object({
  id: z.string().uuid(),
  groupId: z.string().uuid(),
  senderUserId: z.string().uuid().nullable(),
  senderDisplayName: z.string(),
  senderRole: z.enum(['teacher', 'student', 'system']),
  kind: CommunityMessageKindSchema,
  content: z.string(),
  attachments: z.array(CommunityAttachmentSchema),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
  pinId: z.string().uuid().nullable(),
});
export type CommunityMessage = z.infer<typeof CommunityMessageSchema>;

export const CommunityPinSchema = z.object({
  id: z.string().uuid(),
  groupId: z.string().uuid(),
  targetType: CommunityPinTargetTypeSchema,
  targetMessageId: z.string().uuid().nullable(),
  targetAttachmentId: z.string().uuid().nullable(),
  pinnedByUserId: z.string().uuid(),
  pinnedByDisplayName: z.string(),
  pinnedByRole: CommunityMemberRoleSchema,
  createdAt: z.string(),
});
export type CommunityPin = z.infer<typeof CommunityPinSchema>;

export const CommunityGroupPrefSchema = z.object({
  groupId: z.string().uuid(),
  sortOrder: z.number().int(),
  stickyNoteText: z.string().nullable(),
  stickyNoteColor: CommunityStickyNoteColorSchema.nullable(),
  updatedAt: z.string(),
});
export type CommunityGroupPref = z.infer<typeof CommunityGroupPrefSchema>;

export const CommunityGroupMemberSchema = z.object({
  userId: z.string().uuid(),
  displayName: z.string(),
  memberRole: CommunityMemberRoleSchema,
});
export type CommunityGroupMember = z.infer<typeof CommunityGroupMemberSchema>;

export const CommunityAnnouncementPreviewSchema = z.object({
  id: z.string().uuid(),
  content: z.string(),
  senderDisplayName: z.string(),
  createdAt: z.string(),
});
export type CommunityAnnouncementPreview = z.infer<typeof CommunityAnnouncementPreviewSchema>;

export const CommunityGroupSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  kind: CommunityGroupKindSchema,
  courseId: z.string().uuid().nullable(),
  sessionId: z.string().uuid().nullable(),
  mode: CommunityGroupModeSchema,
  autoCloseAt: z.string().nullable(),
  isClosed: z.boolean(),
  memberCount: z.number().int().nonnegative(),
  myRole: CommunityMemberRoleSchema,
  unreadCount: z.number().int().nonnegative(),
  lastMessage: z
    .object({
      id: z.string().uuid(),
      content: z.string(),
      senderDisplayName: z.string(),
      createdAt: z.string(),
    })
    .nullable(),
  pinnedAnnouncement: CommunityAnnouncementPreviewSchema.nullable(),
  prefs: CommunityGroupPrefSchema,
});
export type CommunityGroup = z.infer<typeof CommunityGroupSchema>;

export const CommunityGroupDetailSchema = CommunityGroupSchema.extend({
  pins: z.array(CommunityPinSchema),
  members: z.array(CommunityGroupMemberSchema),
});
export type CommunityGroupDetail = z.infer<typeof CommunityGroupDetailSchema>;

export const CommunityGroupListResponseSchema = z.object({
  enabled: z.boolean(),
  groups: z.array(CommunityGroupSchema),
});
export type CommunityGroupListResponse = z.infer<typeof CommunityGroupListResponseSchema>;

export const CommunityMessagesResponseSchema = z.object({
  messages: z.array(CommunityMessageSchema),
  hasMore: z.boolean(),
});
export type CommunityMessagesResponse = z.infer<typeof CommunityMessagesResponseSchema>;

export const CommunityFilesResponseSchema = z.object({
  files: z.array(CommunityAttachmentSchema),
  hasMore: z.boolean(),
});
export type CommunityFilesResponse = z.infer<typeof CommunityFilesResponseSchema>;

export const CommunityAttachmentUploadResponseSchema = z.object({
  attachment: CommunityAttachmentSchema,
  uploadUrl: z.string(),
  expiresInSeconds: z.number().int().positive(),
});
export type CommunityAttachmentUploadResponse = z.infer<typeof CommunityAttachmentUploadResponseSchema>;

export const CommunityAttachmentMetadataResponseSchema = CommunityAttachmentSchema.extend({
  url: z.string().nullable(),
});
export type CommunityAttachmentMetadataResponse = z.infer<typeof CommunityAttachmentMetadataResponseSchema>;

export const CommunityAttachmentDownloadResponseSchema = z.object({
  url: z.string(),
  expiresInSeconds: z.number().int().positive(),
});
export type CommunityAttachmentDownloadResponse = z.infer<typeof CommunityAttachmentDownloadResponseSchema>;

export const CommunityContactSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string(),
  role: z.enum(['teacher', 'student', 'org_admin']),
});
export type CommunityContact = z.infer<typeof CommunityContactSchema>;

export const CommunityContactsResponseSchema = z.object({
  contacts: z.array(CommunityContactSchema),
});
export type CommunityContactsResponse = z.infer<typeof CommunityContactsResponseSchema>;

export const CommunityWsTokenResponseSchema = z.object({
  wsToken: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
});
export type CommunityWsTokenResponse = z.infer<typeof CommunityWsTokenResponseSchema>;

export const CreateCommunityGroupSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  kind: z.enum(['class', 'custom']).optional(),
  memberIds: z.array(z.string().uuid()).max(100).optional(),
  sessionId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  autoCloseAt: z.string().datetime().nullable().optional(),
});
export type CreateCommunityGroupInput = z.infer<typeof CreateCommunityGroupSchema>;

export const UpdateCommunityGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    autoCloseAt: z.string().datetime().nullable().optional(),
    mode: CommunityGroupModeSchema.optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined || value.autoCloseAt !== undefined || value.mode !== undefined,
    { message: '至少需提供一項群組更新欄位' },
  );
export type UpdateCommunityGroupInput = z.infer<typeof UpdateCommunityGroupSchema>;

export const UpdateCommunityPrefsSchema = z
  .object({
    sortOrder: z.number().int().min(0).max(100000).optional(),
    stickyNoteText: z
      .string()
      .trim()
      .max(COMMUNITY_ATTACHMENT_LIMITS.stickyNoteMaxLength)
      .nullable()
      .optional(),
    stickyNoteColor: CommunityStickyNoteColorSchema.nullable().optional(),
  })
  .refine(
    (value) =>
      value.sortOrder !== undefined ||
      value.stickyNoteText !== undefined ||
      value.stickyNoteColor !== undefined,
    { message: '至少需提供一項偏好設定' },
  );
export type UpdateCommunityPrefsInput = z.infer<typeof UpdateCommunityPrefsSchema>;

export const CreateCommunityMessageSchema = z
  .object({
    content: z.string().trim().max(COMMUNITY_ATTACHMENT_LIMITS.maxContentLength).optional(),
    clientMutationId: z.string().min(1).max(120),
    attachmentIds: z
      .array(z.string().uuid())
      .max(COMMUNITY_ATTACHMENT_LIMITS.maxAttachmentsPerMessage)
      .optional(),
  })
  .refine((value) => Boolean(value.content?.trim()) || (value.attachmentIds?.length ?? 0) > 0, {
    message: '訊息需有文字內容或附件',
  });
export type CreateCommunityMessageInput = z.infer<typeof CreateCommunityMessageSchema>;

export const EditCommunityMessageSchema = z.object({
  content: z.string().trim().min(1).max(COMMUNITY_ATTACHMENT_LIMITS.maxContentLength),
});
export type EditCommunityMessageInput = z.infer<typeof EditCommunityMessageSchema>;

export const CreateCommunityAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(120),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(COMMUNITY_ATTACHMENT_LIMITS.mediaMaxBytes),
  kind: CommunityAttachmentKindSchema.optional(),
  durationMs: z.number().int().nonnegative().max(3_600_000).optional(),
});
export type CreateCommunityAttachmentInput = z.infer<typeof CreateCommunityAttachmentSchema>;

export const CreateCommunityPinSchema = z.object({
  targetType: CommunityPinTargetTypeSchema,
  targetId: z.string().uuid(),
});
export type CreateCommunityPinInput = z.infer<typeof CreateCommunityPinSchema>;

export const CreateCommunityAnnouncementSchema = z.object({
  content: z.string().trim().min(1).max(COMMUNITY_ATTACHMENT_LIMITS.maxContentLength),
  clientMutationId: z.string().min(1).max(120),
});
export type CreateCommunityAnnouncementInput = z.infer<typeof CreateCommunityAnnouncementSchema>;

export const CommunityPinResponseSchema = z.object({ pin: CommunityPinSchema });
export type CommunityPinResponse = z.infer<typeof CommunityPinResponseSchema>;

export const CommunityStartClassResponseSchema = z.object({
  sessionId: z.string().uuid(),
  participantId: z.string().uuid(),
  joinCode: z.string(),
  pairingCode: z.string(),
  wsToken: z.string(),
  status: z.literal('live'),
  activeBlockId: z.string().nullable(),
  deliveryMode: z.literal('online'),
  auditPolicy: z.literal('enrolled_only'),
  auditCode: z.string().nullable(),
});
export type CommunityStartClassResponse = z.infer<typeof CommunityStartClassResponseSchema>;

export const CommunityMessageSendCommandSchema = z.object({
  type: z.literal('community.message.send'),
  clientMutationId: z.string().min(1).max(120),
  content: z.string().trim().max(COMMUNITY_ATTACHMENT_LIMITS.maxContentLength).optional(),
  attachmentIds: z
    .array(z.string().uuid())
    .max(COMMUNITY_ATTACHMENT_LIMITS.maxAttachmentsPerMessage)
    .optional(),
});

export const CommunityPingCommandSchema = z.object({
  type: z.literal('community.ping'),
});

export const CommunityClientMessageSchema = z.discriminatedUnion('type', [
  CommunityMessageSendCommandSchema,
  CommunityPingCommandSchema,
]);
export type CommunityClientMessage = z.infer<typeof CommunityClientMessageSchema>;

export const CommunityServerReadySchema = z.object({
  type: z.literal('community.ready'),
  groupId: z.string().uuid(),
  latestMessageAt: z.string().nullable(),
});

export const CommunityServerMessageCreatedSchema = z.object({
  type: z.literal('community.message.created'),
  message: CommunityMessageSchema,
  deduplicated: z.boolean().optional(),
});

export const CommunityServerMessageUpdatedSchema = z.object({
  type: z.literal('community.message.updated'),
  message: CommunityMessageSchema,
});

export const CommunityServerMessageDeletedSchema = z.object({
  type: z.literal('community.message.deleted'),
  messageId: z.string().uuid(),
  groupId: z.string().uuid(),
});

export const CommunityServerAnnouncementCreatedSchema = z.object({
  type: z.literal('community.announcement.created'),
  message: CommunityMessageSchema,
});

export const CommunityServerPinCreatedSchema = z.object({
  type: z.literal('community.pin.created'),
  pin: CommunityPinSchema,
});

export const CommunityServerPinRemovedSchema = z.object({
  type: z.literal('community.pin.removed'),
  pinId: z.string().uuid(),
  groupId: z.string().uuid(),
});

export const CommunityServerGroupUpdatedSchema = z.object({
  type: z.literal('community.group.updated'),
  group: CommunityGroupSchema,
});

export const CommunityServerNotificationSchema = z.object({
  type: z.literal('community.notification'),
  groupId: z.string().uuid(),
  kind: z.enum(['announcement', 'pin_revoked']),
  text: z.string(),
  messageId: z.string().uuid().optional(),
  createdAt: z.string(),
});

export const CommunityServerErrorSchema = z.object({
  type: z.literal('community.error'),
  code: z.string(),
  message: z.string(),
  clientMutationId: z.string().optional(),
});

export const CommunityServerMessageSchema = z.discriminatedUnion('type', [
  CommunityServerReadySchema,
  CommunityServerMessageCreatedSchema,
  CommunityServerMessageUpdatedSchema,
  CommunityServerMessageDeletedSchema,
  CommunityServerAnnouncementCreatedSchema,
  CommunityServerPinCreatedSchema,
  CommunityServerPinRemovedSchema,
  CommunityServerGroupUpdatedSchema,
  CommunityServerNotificationSchema,
  CommunityServerErrorSchema,
]);
export type CommunityServerMessage = z.infer<typeof CommunityServerMessageSchema>;
export type CommunityServerMessageCreated = z.infer<typeof CommunityServerMessageCreatedSchema>;
export type CommunityServerMessageUpdated = z.infer<typeof CommunityServerMessageUpdatedSchema>;
export type CommunityServerMessageDeleted = z.infer<typeof CommunityServerMessageDeletedSchema>;
export type CommunityServerAnnouncementCreated = z.infer<typeof CommunityServerAnnouncementCreatedSchema>;
export type CommunityServerPinCreated = z.infer<typeof CommunityServerPinCreatedSchema>;
export type CommunityServerPinRemoved = z.infer<typeof CommunityServerPinRemovedSchema>;
export type CommunityServerGroupUpdated = z.infer<typeof CommunityServerGroupUpdatedSchema>;
export type CommunityServerNotification = z.infer<typeof CommunityServerNotificationSchema>;
export type CommunityServerError = z.infer<typeof CommunityServerErrorSchema>;
export type CommunityServerReady = z.infer<typeof CommunityServerReadySchema>;
