import type { Env, SystemCapabilities } from '@comclass/contracts';

export type CapabilitiesEnvSource = Pick<
  Env,
  | 'COMCLASS_EDITION'
  | 'HUB_API_URL'
  | 'HUB_BRIDGE_HMAC_SECRET'
  | 'AI_BASE_URL'
  | 'LLM_MODEL'
  | 'AI_PLATFORM_URL'
  | 'AI_PLATFORM_HMAC_SECRET'
  // ADR-026 P3：接受但不作為閘門（B1 定案，capabilities 非授權點）。
  | 'BRIDGE_PLATFORM_URL'
  | 'BRIDGE_PLATFORM_HMAC_SECRET'
  | 'BRIDGE_DEPLOYMENT_ID'
>;

/**
 * 由環境變數推導系統能力（ADR-026 P1b）。
 *
 * - edition：COMCLASS_EDITION（契約預設 'ce'）。
 * - learnHub：HUB_API_URL 與 HUB_BRIDGE_HMAC_SECRET 皆已設定。
 *   依據：ADR-020 網路邊界，api↔hub-api 橋接需要位址與 HMAC 金鑰兩者才可用。
 * - aiTutor：AI_PLATFORM_URL 與 AI_PLATFORM_HMAC_SECRET 皆已設定（ADR-026 P2 平台服務），
 *   或 AI_BASE_URL 與 LLM_MODEL 皆已設定（本機 LLM）。
 *   依據：平台模式以 HMAC 橋接呼叫私有 AI 服務；本機模式對齊 server.ts 呼叫
 *   createLlmClient({ baseUrl, apiKey, model }) 的啟用條件——該函式在 baseUrl 或 model
 *   為空時回傳 null（AI 降級）；AI_API_KEY 為可選，故不列入判斷。
 * - crossSchoolBridge／fieldGuestStream：恆 true（ADR-026 P3 S4 定案，B1 界線）。
 *   班班相聯與外景 guest 屬 CE 本地能力（單部署多 org 免費）；capabilities 是公開無租戶
 *   的 UI 提示、不是授權點。跨部署（官方 bridge rendezvous）授權由 platform-bridge 的
 *   admit 以 fail-closed 403 LICENSE_REQUIRED 強制（S3），不在此推導。
 *   故 platform 模式（已設 BRIDGE_PLATFORM_URL 等）亦不影響此二值。
 */
export function deriveSystemCapabilities(
  env: Partial<CapabilitiesEnvSource>,
): SystemCapabilities {
  return {
    edition: env.COMCLASS_EDITION ?? 'ce',
    learnHub: Boolean(env.HUB_API_URL && env.HUB_BRIDGE_HMAC_SECRET),
    aiTutor: Boolean(
      (env.AI_PLATFORM_URL && env.AI_PLATFORM_HMAC_SECRET) ||
        (env.AI_BASE_URL && env.LLM_MODEL),
    ),
    crossSchoolBridge: true,
    fieldGuestStream: true,
  };
}
