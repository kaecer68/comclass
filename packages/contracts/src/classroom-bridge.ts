import { z } from 'zod';

export const BridgeScopeSchema = z.enum(['same_school', 'cross_school']);
export type BridgeScope = z.infer<typeof BridgeScopeSchema>;

export const BridgeAllowedScopeSchema = z.enum(['same_school', 'cross_school', 'both']);
export type BridgeAllowedScope = z.infer<typeof BridgeAllowedScopeSchema>;

export const BridgeClassGroupSchema = z.object({
  classGroupId: z.string().min(1),
  memberOrgId: z.string().min(1),
  classLabel: z.string().min(1),
  scope: BridgeScopeSchema,
  isCurrentLead: z.boolean(),
  isOriginHost: z.boolean(),
  micActive: z.boolean(),
  speakRequested: z.boolean(),
  localPracticePaused: z.boolean(),
  studentsLocked: z.boolean(),
  connectedCount: z.number().int().nonnegative(),
});
export type BridgeClassGroup = z.infer<typeof BridgeClassGroupSchema>;

export const GroupWorkCardSchema = z.object({
  groupId: z.string().min(1),
  classGroupId: z.string().min(1),
  displayLabel: z.string().min(1),
  progressPct: z.number().min(0).max(100),
  stuck: z.boolean(),
  summary: z.string(),
  updatedAtMs: z.number().nonnegative(),
});
export type GroupWorkCard = z.infer<typeof GroupWorkCardSchema>;

export const ProjectedWhisperSchema = z.object({
  whisperId: z.string().min(1),
  senderLabel: z.string().min(1),
  senderClassGroupId: z.string().min(1).nullable().optional(),
  message: z.string().min(1),
  isQuickAlert: z.boolean().default(false),
  createdAtMs: z.number().nonnegative(),
});
export type ProjectedWhisper = z.infer<typeof ProjectedWhisperSchema>;

export const ForwardedHandSchema = z.object({
  participantId: z.string().min(1),
  classGroupId: z.string().min(1),
  anonAlias: z.string().min(1),
  displayLabel: z.string().min(1),
  question: z.string().optional(),
  forwardedAtMs: z.number().nonnegative(),
});
export type ForwardedHand = z.infer<typeof ForwardedHandSchema>;

export const BridgeInviteSchema = z.object({
  inviteId: z.string().min(1),
  inviteCode: z.string().min(6).max(12),
  allowedScope: BridgeAllowedScopeSchema,
  maxClasses: z.number().int().min(2).max(6),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type BridgeInvite = z.infer<typeof BridgeInviteSchema>;

export const CreateBridgeInviteSchema = z.object({
  allowedScope: BridgeAllowedScopeSchema.default('both'),
  maxClasses: z.number().int().min(2).max(6).default(6),
  expiresInMinutes: z.number().int().positive().max(1440).default(120),
  expiresAt: z.string().datetime().optional(),
  classLabel: z.string().trim().min(1).optional(),
  courseId: z.string().uuid().optional(),
});
export type CreateBridgeInviteInput = z.infer<typeof CreateBridgeInviteSchema>;

export const CreateBridgeInviteResponseSchema = z.object({
  invite: BridgeInviteSchema,
  sessionId: z.string().min(1),
});
export type CreateBridgeInviteResponse = z.infer<typeof CreateBridgeInviteResponseSchema>;

export const BridgeStateResponseSchema = z.object({
  sessionId: z.string().min(1),
  bridgeActive: z.boolean(),
  leadClassGroupId: z.string().min(1).nullable(),
  activeSpeakerClassGroupId: z.string().min(1).nullable(),
  classGroups: z.array(BridgeClassGroupSchema),
  invites: z.array(BridgeInviteSchema).optional(),
});
export type BridgeStateResponse = z.infer<typeof BridgeStateResponseSchema>;

export const JoinBridgeSchema = z.object({
  inviteCode: z.string().trim().min(6).max(12).transform((value) => value.toUpperCase()),
  classLabel: z.string().trim().min(1).optional(),
  courseId: z.string().uuid().optional(),
});
export type JoinBridgeInput = z.infer<typeof JoinBridgeSchema>;

export const JoinBridgeResponseSchema = z.object({
  sessionId: z.string().min(1),
  classGroupId: z.string().min(1),
  participantId: z.string().min(1),
  nodeRole: z.literal('co_teacher'),
  memberOrgId: z.string().min(1),
  classLabel: z.string().min(1),
  scope: BridgeScopeSchema,
  wsToken: z.string().min(1),
});
export type JoinBridgeResponse = z.infer<typeof JoinBridgeResponseSchema>;

export const LeaveBridgeResponseSchema = z.object({
  sessionId: z.string().min(1),
  classGroupId: z.string().min(1),
  leftAt: z.string(),
  bridgeActive: z.boolean(),
});
export type LeaveBridgeResponse = z.infer<typeof LeaveBridgeResponseSchema>;
