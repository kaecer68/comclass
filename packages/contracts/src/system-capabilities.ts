import { z } from 'zod';

/**
 * 系統能力宣告（ADR-026 P1b）。
 *
 * GET /api/v1/system/capabilities 的回應契約：公開唯讀、無需認證，
 * 只含版本別與布林能力開關，不含任何個資、憑證或內部設定值。
 */
export const SystemCapabilitiesSchema = z.object({
  /** 部署版本別（ce＝開源自架、platform＝官方平台） */
  edition: z.enum(['ce', 'platform']),
  /** Learn Hub 橋接（需 hub-api 位址＋HMAC 金鑰皆設定） */
  learnHub: z.boolean(),
  /** AI 蘇格拉底助教（需 LLM 端點與模型皆設定） */
  aiTutor: z.boolean(),
  /** 跨校聯網（P3 前無 env 閘門，恆 true） */
  crossSchoolBridge: z.boolean(),
  /** 外景訪客串流（P3 前無 env 閘門，恆 true） */
  fieldGuestStream: z.boolean(),
});

export type SystemCapabilities = z.infer<typeof SystemCapabilitiesSchema>;
