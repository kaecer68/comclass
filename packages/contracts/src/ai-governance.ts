import { z } from 'zod';

/** 學段：elementary（國小）< junior（國中）< high（高中） */
export const AiStageSchema = z.enum(['elementary', 'junior', 'high']);

export type AiStage = z.infer<typeof AiStageSchema>;

export const AiTaskApprovalStatusSchema = z.enum(['approved', 'pending', 'blocked']);
export const AiCostTierSchema = z.enum(['low', 'medium', 'high']);

export const AiTaskRegistryEntrySchema = z.object({
  id: z.string().min(1),
  taskKey: z.string().min(1).max(120),
  provider: z.string().min(1).max(40),
  model: z.string().min(1).max(120),
  displayName: z.string().min(1).max(120),
  minStage: AiStageSchema,
  maxStage: AiStageSchema,
  enabled: z.boolean(),
  approvalStatus: AiTaskApprovalStatusSchema,
  costTier: AiCostTierSchema,
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const AiTaskRegistryListSchema = z.object({
  entries: z.array(AiTaskRegistryEntrySchema),
});

export const AiByokCreateSchema = z.object({
  label: z.string().trim().min(1).max(60),
  apiKey: z.string().min(8).max(4096),
  provider: z.string().min(1).max(40).optional(),
});

export const AiByokMetadataSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(60),
  fingerprint: z.string().min(1).max(16),
  status: z.enum(['active', 'revoked']),
  createdAt: z.string(),
});

export const AiByokListSchema = z.object({
  keys: z.array(AiByokMetadataSchema),
});

export const AiTutorRequestSchema = z
  .object({
    sessionId: z.string().uuid().optional(),
    lessonId: z.string().uuid().optional(),
    message: z.string().trim().min(1).max(2000),
    hintLevel: z.number().int().min(0).max(3).default(0),
  })
  .refine((value) => value.sessionId !== undefined || value.lessonId !== undefined, {
    message: '必須提供 sessionId 或 lessonId 其中一項',
  });

/** 蘇格拉底助教回應：僅含提示與元資料，不帶學生訊息全文。 */
export const AiTutorResponseSchema = z.object({
  reply: z.string().min(1),
  hintLevel: z.number().int().min(0).max(3),
  citations: z.array(z.string()).max(8),
  flagged: z.boolean(),
  category: z.string().nullable(),
});

export const AiTutorSettingsSchema = z.object({
  enabled: z.boolean(),
  maxHintLevel: z.number().int().min(0).max(3),
});

/** 教師部分更新 AI 助教設定：至少提供一個欄位。 */
export const UpdateAiTutorSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    maxHintLevel: z.number().int().min(0).max(3).optional(),
  })
  .refine((value) => value.enabled !== undefined || value.maxHintLevel !== undefined, {
    message: '至少需要更新一個欄位',
  });

/**
 * M6-D AI 治理稽核摘要。
 *
 * 隱私邊界：稽核事件只回治理必要欄位（id／時間／事件型別／任務／模型／決策／原因），
 * 絕不回傳 inputHash／outputHash、提示詞全文、學生訊息或金鑰。
 * schema 以 .strict() 拒絕任何額外欄位，避免日後擴欄時意外外洩敏感資料。
 */

/** 已知決策值：allowed（放行）、blocked（攔截）、flagged（安全標記但仍回覆）。 */
export const AiAuditDecisionSchema = z.enum(['allowed', 'blocked', 'flagged']);

/** 查詢參數：limit 1–200，預設 50。 */
export const AiAuditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const AiAuditEventSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: z.string(),
    eventType: z.string().min(1).max(80),
    taskKey: z.string().max(120).nullable(),
    model: z.string().max(160).nullable(),
    decision: z.string().max(40).nullable(),
    reason: z.string().max(200).nullable(),
  })
  .strict();

export const AiAuditSummarySchema = z
  .object({
    /** 視窗內取樣的事件數（最多取最近 500 筆）。 */
    total: z.number().int().min(0),
    blocked: z.number().int().min(0),
    allowed: z.number().int().min(0),
    /** decision 完整分布（含 allowed／blocked／flagged），避免遺漏第三種決策值。 */
    byDecision: z.record(z.string(), z.number().int().min(0)),
    byEventType: z.record(z.string(), z.number().int().min(0)),
  })
  .strict();

export const AiAuditResponseSchema = z
  .object({
    windowDays: z.number().int().positive(),
    summary: AiAuditSummarySchema,
    events: z.array(AiAuditEventSchema),
  })
  .strict();

export type AiByokCreate = z.infer<typeof AiByokCreateSchema>;
export type AiByokMetadata = z.infer<typeof AiByokMetadataSchema>;
export type AiByokList = z.infer<typeof AiByokListSchema>;
export type AiTaskRegistryEntry = z.infer<typeof AiTaskRegistryEntrySchema>;
export type AiTaskRegistryList = z.infer<typeof AiTaskRegistryListSchema>;
export type AiAuditEvent = z.infer<typeof AiAuditEventSchema>;
export type AiAuditSummary = z.infer<typeof AiAuditSummarySchema>;
export type AiAuditResponse = z.infer<typeof AiAuditResponseSchema>;

export type AiTutorResponse = z.infer<typeof AiTutorResponseSchema>;
export type AiTutorSettings = z.infer<typeof AiTutorSettingsSchema>;
export type UpdateAiTutorSettings = z.infer<typeof UpdateAiTutorSettingsSchema>;

/**
 * 由教案學段字串映射治理學段；未知或空白一律回 null，由呼叫端 fail closed。
 * 先比對明確學段詞（國小／國中／高中），再比對年級數字，
 * 避免「高中一年級」被「一年級」規則誤判為國小。
 */
export function stageFromGradeBand(gradeBand: string): AiStage | null {
  const band = gradeBand.trim().toLowerCase();
  if (!band) return null;

  if (/國小|小學|elementary/.test(band)) return 'elementary';
  if (/國中|初中|junior/.test(band)) return 'junior';
  if (/高中|高職|high/.test(band)) return 'high';

  if (/^小[一二三四五六]$/.test(band) || /[一二三四五六]年級/.test(band)) return 'elementary';
  if (/^國[一二三]$/.test(band) || /[七八九]年級/.test(band)) return 'junior';
  if (/^高[一二三]$/.test(band) || /十[一二]?年級/.test(band)) return 'high';
  if (/grade\s*[1-6]\b/.test(band)) return 'elementary';
  if (/grade\s*[7-9]\b/.test(band)) return 'junior';
  if (/grade\s*1[0-2]\b/.test(band)) return 'high';
  return null;
}
