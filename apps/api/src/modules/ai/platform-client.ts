import { createHmac } from 'node:crypto';
import {
  AI_PLATFORM_SIGNATURE_HEADER,
  AI_PLATFORM_TIMESTAMP_HEADER,
  AI_PLATFORM_TUTOR_HINT_PATH,
  AiTutorHintRequestSchema,
  AiTutorHintResponseSchema,
  aiPlatformSigningString,
  type AiTutorHintRequest,
  type AiTutorHintResponse,
} from '@comclass/contracts';

/** 與 contracts 的 LLM_TIMEOUT_MS（35s）同量級，預留平台回應緩衝。 */
export const AI_PLATFORM_TIMEOUT_MS = 40_000;

export interface AiTutorHintClient {
  hint(input: AiTutorHintRequest): Promise<AiTutorHintResponse | null>;
}

/** CE → 私有 AI 平台服務的 HTTP adapter（ADR-026 P2）。
 *  任何失敗（非 200、逾時、格式錯誤、網路錯誤）一律回 null，不重試。 */
export function createAiTutorHintClient(input: {
  url: string;
  hmacSecret: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}): AiTutorHintClient {
  const base = input.url.replace(/\/$/, '');
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? AI_PLATFORM_TIMEOUT_MS;
  const now = input.now ?? Date.now;
  return {
    async hint(request) {
      try {
        // JSON round-trip 移除 undefined 鍵，確保簽章用的 canonical JSON 與服務端解析結果一致。
        const payload = JSON.parse(
          JSON.stringify(AiTutorHintRequestSchema.parse(request)),
        ) as AiTutorHintRequest;
        const timestamp = String(now());
        const signature = createHmac('sha256', input.hmacSecret)
          .update(aiPlatformSigningString(AI_PLATFORM_TUTOR_HINT_PATH, timestamp, payload))
          .digest('hex');
        const response = await fetchImpl(`${base}${AI_PLATFORM_TUTOR_HINT_PATH}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [AI_PLATFORM_TIMESTAMP_HEADER]: timestamp,
            [AI_PLATFORM_SIGNATURE_HEADER]: signature,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) return null;
        const parsed = AiTutorHintResponseSchema.safeParse(await response.json());
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
  };
}
