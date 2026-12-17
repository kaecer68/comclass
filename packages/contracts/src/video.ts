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
  watchedSeconds: z.number().int().nonnegative().max(24 * 60 * 60),
});

/** VTT 時間戳：`HH:MM:SS.mmm` 或 `MM:SS.mmm`。 */
export function parseVttTimestamp(value: string): number | null {
  const match = /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/.exec(value.trim());
  if (!match) return null;
  const hours = match[1] ? Number.parseInt(match[1], 10) : 0;
  const minutes = Number.parseInt(match[2]!, 10);
  const seconds = Number.parseInt(match[3]!, 10);
  const millis = Number.parseInt(match[4]!, 10);
  if (minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function formatVttTimestamp(totalSeconds: number): string {
  const totalMillis = Math.round(Math.max(0, totalSeconds) * 1000);
  const hours = Math.floor(totalMillis / 3_600_000);
  const minutes = Math.floor((totalMillis % 3_600_000) / 60_000);
  const seconds = Math.floor((totalMillis % 60_000) / 1000);
  const millis = totalMillis % 1000;
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${pad(millis, 3)}`;
}

function escapeVttText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/-->/g, '→');
}

/** 由 STT 片段產生 WebVTT；結束時間必須大於開始時間。 */
export function buildWebVtt(
  cues: Array<{ start: number; end: number; text: string }>,
  language = 'zh-TW',
): string {
  const lines = ['WEBVTT', `Language: ${language}`, ''];
  for (const cue of cues) {
    const text = cue.text.trim();
    if (!text) continue;
    const start = Math.max(0, cue.start);
    const end = Math.max(start + 0.001, cue.end);
    lines.push(`${formatVttTimestamp(start)} --> ${formatVttTimestamp(end)}`, escapeVttText(text), '');
  }
  return lines.join('\n');
}

/** 驗證教師校訂的 VTT：至少一個 cue、時間碼合法且依序遞增。 */
export function validateWebVtt(vtt: string): string[] {
  const errors: string[] = [];
  const normalized = vtt.replace(/\r\n/g, '\n').trim();
  if (!normalized.startsWith('WEBVTT')) errors.push('必須以 WEBVTT 開頭');
  const blocks = normalized.split(/\n\n+/).slice(1);
  let cueCount = 0;
  let previousStart = -1;
  for (const block of blocks) {
    const lines = block.split('\n');
    const timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex === -1) continue;
    const timing = lines[timingIndex]!.trim();
    const [startRaw, endRawWithSettings] = timing.split('-->').map((part) => part.trim());
    const endRaw = endRawWithSettings?.split(/\s+/)[0];
    const start = startRaw ? parseVttTimestamp(startRaw) : null;
    const end = endRaw ? parseVttTimestamp(endRaw) : null;
    if (start === null || end === null) {
      errors.push(`第 ${cueCount + 1} 個字幕時間碼格式錯誤`);
      continue;
    }
    if (end <= start) errors.push(`第 ${cueCount + 1} 個字幕結束時間必須大於開始時間`);
    if (start < previousStart) errors.push(`第 ${cueCount + 1} 個字幕時間未依序遞增`);
    previousStart = start;
    if (!lines.slice(timingIndex + 1).join('\n').trim()) {
      errors.push(`第 ${cueCount + 1} 個字幕沒有文字`);
    }
    cueCount += 1;
  }
  if (cueCount === 0) errors.push('至少需要一個字幕 cue');
  return errors;
}

export const WebVttSchema = z
  .string()
  .min(6)
  .max(2_000_000)
  .superRefine((value, ctx) => {
    for (const message of validateWebVtt(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    }
  });

export const UpdateCaptionSchema = z.object({
  vtt: WebVttSchema,
});

export const CaptionSourceSchema = z.object({
  language: z.string(),
  status: VideoCaptionStatusSchema,
  vtt: z.string().nullable(),
  error: z.string().nullable(),
});
export type CaptionSource = z.infer<typeof CaptionSourceSchema>;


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

export function accumulateWatchProgress(input: {
  durationSeconds: number;
  watchedSeconds: number;
  lastPositionSeconds: number;
  positionSeconds: number;
  elapsedSeconds: number;
}): { watchedSeconds: number; lastPositionSeconds: number } {
  const duration = Math.max(0, input.durationSeconds);
  const position = Math.min(Math.max(0, input.positionSeconds), duration);
  const maxDelta = Math.min(30, Math.floor(Math.max(0, input.elapsedSeconds)));
  const delta = Math.max(0, position - input.lastPositionSeconds);
  return {
    watchedSeconds: Math.min(
      duration,
      input.watchedSeconds + Math.min(delta, maxDelta),
    ),
    lastPositionSeconds: position,
  };
}

export function requiredMakeupSeconds(durationSeconds: number): number {
  if (durationSeconds <= 0) return 60;
  return Math.min(durationSeconds, Math.max(60, Math.ceil(durationSeconds * 0.9)));
}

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
  deletionDueAt: z.string().nullable(),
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
  /** 後端是否已設定 TURN over TLS；僅非敏感旗標，供預檢顯示。 */
  turnTlsEnabled: z.boolean(),
});
export type LiveKitToken = z.infer<typeof LiveKitTokenSchema>;
