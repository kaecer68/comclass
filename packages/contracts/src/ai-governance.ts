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
