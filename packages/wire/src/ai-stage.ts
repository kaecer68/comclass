import { z } from 'zod';

/** 學段：elementary（國小）< junior（國中）< high（高中） */
export const AiStageSchema = z.enum(['elementary', 'junior', 'high']);

export type AiStage = z.infer<typeof AiStageSchema>;
