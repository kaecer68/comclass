import { z } from 'zod';
import {
  CustomHubRuleSchema,
  HubPublishModeSchema,
  OrgVideoPolicySchema,
  RecordingDefaultSchema,
  VideoStorageTargetSchema,
} from './video-policy.js';

export const VideoRecordingStatusSchema = z.enum([
  'requested',
  'recording',
  'processing',
  'ready',
  'failed',
  'withdrawn',
  'deleted',
]);
export type VideoRecordingStatus = z.infer<typeof VideoRecordingStatusSchema>;

export const VideoCaptionStatusSchema = z.enum(['pending', 'processing', 'ready', 'failed']);

export const VideoRecordingSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  courseId: z.string().uuid().nullable(),
  title: z.string().min(1),
  status: VideoRecordingStatusSchema,
  source: z.enum(['livekit_egress', 'upload']),
  durationSeconds: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative(),
  captionsStatus: VideoCaptionStatusSchema,
  publishedSchool: z.boolean(),
  error: z.string().nullable(),
  createdAt: z.string(),
  readyAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
});
export type VideoRecording = z.infer<typeof VideoRecordingSchema>;

export const VideoRecordingListSchema = z.object({
  recordings: z.array(VideoRecordingSchema),
});

export const StartRecordingSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
});

export const UpdateRecordingSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  publishedSchool: z.boolean().optional(),
});

export const VideoPolicyResponseSchema = z.object({
  policy: OrgVideoPolicySchema,
});

export const UpdateVideoPolicySchema = z.object({
  recordingDefault: RecordingDefaultSchema.optional(),
  recordingRetentionDays: z.number().int().min(1).max(3650).optional(),
  storageTarget: VideoStorageTargetSchema.optional(),
  schoolPublishDefault: z.literal('all_open').optional(),
  hubPublishMode: HubPublishModeSchema.optional(),
  customHubRule: CustomHubRuleSchema.nullable().optional(),
});

export const VideoCaptionSchema = z.object({
  language: z.string(),
  status: VideoCaptionStatusSchema,
  url: z.string().nullable(),
});

export type VideoCaption = z.infer<typeof VideoCaptionSchema>;

export const PlaybackSessionSchema = z.object({
  url: z.string(),
  captions: z.array(VideoCaptionSchema),
  expiresAt: z.string(),
});

export type PlaybackSession = z.infer<typeof PlaybackSessionSchema>;

export const VideoProgressSchema = z.object({
  watchedSeconds: z.number().int().nonnegative(),
});

export const MakeupAssignmentSchema = z.object({
  id: z.string().uuid(),
  recordingId: z.string().uuid(),
  studentId: z.string().uuid(),
  status: z.enum(['assigned', 'watched', 'completed']),
  requiredSeconds: z.number().int().nonnegative(),
  watchedSeconds: z.number().int().nonnegative(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  recordingTitle: z.string(),
});

export type MakeupAssignment = z.infer<typeof MakeupAssignmentSchema>;

export const MakeupListSchema = z.object({
  assignments: z.array(MakeupAssignmentSchema),
});

export const AssignMakeupSchema = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(500),
});

export const VideoConsentSchema = z.object({
  purpose: z.enum(['hub_publish', 'audience', 'ai_training']),
  granted: z.boolean(),
  noticeVersion: z.string().trim().min(1).max(80),
});

export const DeletionAssetSchema = z.object({
  objectKey: z.string(),
  kind: z.enum(['source', 'hls', 'caption', 'thumbnail', 'transcript']),
  status: z.enum(['pending', 'deleted', 'failed']),
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  deletedAt: z.string().nullable(),
});

export type DeletionAsset = z.infer<typeof DeletionAssetSchema>;

export const DeletionReceiptSchema = z.object({
  recordingId: z.string().uuid(),
  status: VideoRecordingStatusSchema,
  withdrawnAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  assets: z.array(DeletionAssetSchema),
});

export type DeletionReceipt = z.infer<typeof DeletionReceiptSchema>;
export type MakeupList = z.infer<typeof MakeupListSchema>;

export const LiveKitTokenSchema = z.object({
  url: z.string().min(1),
  token: z.string().min(1),
  roomName: z.string().min(1),
  canPublish: z.boolean(),
  expiresAt: z.string(),
});
export type LiveKitToken = z.infer<typeof LiveKitTokenSchema>;
