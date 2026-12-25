// 相容層（ADR-026 補註：線路契約已移至 MIT 的 @comclass/wire；公開 API 不變）。
export {
  AI_PLATFORM_SIGNATURE_HEADER,
  AI_PLATFORM_TIMESTAMP_HEADER,
  AI_PLATFORM_TIMESTAMP_WINDOW_MS,
  AI_PLATFORM_TUTOR_HINT_PATH,
  AiTutorConversationTurnSchema,
  AiTutorHintRequestSchema,
  AiTutorHintResponseSchema,
  aiPlatformSigningString,
  isAiPlatformTimestampFresh,
  type AiTutorConversationTurn,
  type AiTutorHintRequest,
  type AiTutorHintResponse,
} from '@comclass/wire';
