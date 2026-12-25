import { z } from 'zod';
import { AiStageSchema } from './ai-stage.js';
import {
  PLATFORM_TIMESTAMP_WINDOW_MS,
  isPlatformTimestampFresh,
  platformSigningString,
} from './platform-signing.js';

/** ADR-026 P2 切片 1：CE → 私有 AI 平台服務的 tutor hint 網路契約。
 *  僅含教學所需上下文，不得納入學生真實姓名或其他個資。 */

export const AiTutorConversationTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

export const AiTutorHintRequestSchema = z
  .object({
    stage: AiStageSchema,
    subject: z.string().trim().min(1).max(120),
    gradeBand: z.string().trim().max(60).default(''),
    question: z.string().trim().min(1).max(2000),
    hintLevel: z.number().int().min(0).max(3).default(0),
    curriculumCodes: z.array(z.string().trim().min(1).max(64)).max(8).default([]),
    lessonContext: z.string().trim().max(4000).optional(),
    conversation: z.array(AiTutorConversationTurnSchema).max(10).optional(),
    /** 首次回覆含簡體字時由 CE 觸發的嚴格正體中文重試。 */
    zhHantStrict: z.boolean().optional(),
  })
  .strict();

export const AiTutorHintResponseSchema = z
  .object({
    reply: z.string().max(4000).nullable(),
    model: z.string().max(200).nullable(),
  })
  .strict();

export type AiTutorConversationTurn = z.infer<typeof AiTutorConversationTurnSchema>;
export type AiTutorHintRequest = z.infer<typeof AiTutorHintRequestSchema>;
export type AiTutorHintResponse = z.infer<typeof AiTutorHintResponseSchema>;

/** 平台服務 tutor hint 端點路徑。 */
export const AI_PLATFORM_TUTOR_HINT_PATH = '/internal/v1/tutor-hint';
/** 請求時間戳（epoch 毫秒字串）與 HMAC 簽章標頭。 */
export const AI_PLATFORM_TIMESTAMP_HEADER = 'x-ai-platform-timestamp';
export const AI_PLATFORM_SIGNATURE_HEADER = 'x-ai-platform-signature';
/** 防重放時窗：5 分鐘。 */
export const AI_PLATFORM_TIMESTAMP_WINDOW_MS = PLATFORM_TIMESTAMP_WINDOW_MS;

/** 簽章字串：`<timestamp>.<path>.<canonical JSON payload>`（通用平台簽章之相容別名）。 */
export const aiPlatformSigningString = platformSigningString;

/** 時間戳是否落在允許時窗內（未來或過期皆拒絕）。 */
export function isAiPlatformTimestampFresh(
  timestamp: string,
  nowMs: number = Date.now(),
  windowMs: number = AI_PLATFORM_TIMESTAMP_WINDOW_MS,
): boolean {
  return isPlatformTimestampFresh(timestamp, nowMs, windowMs);
}
