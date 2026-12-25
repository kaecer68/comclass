import { and, asc, eq } from 'drizzle-orm';
import type { AiStage } from '@comclass/contracts';
import { aiTaskRegistry } from './schema.js';
import type { Database } from './client.js';

export interface AiTaskRegistryEntry {
  id: string;
  taskKey: string;
  provider: string;
  model: string;
  displayName: string;
  minStage: AiStage;
  maxStage: AiStage;
  enabled: boolean;
  approvalStatus: 'approved' | 'pending' | 'blocked';
  costTier: 'low' | 'medium' | 'high';
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const STAGE_ORDER: Record<AiStage, number> = {
  elementary: 0,
  junior: 1,
  high: 2,
};

const COST_TIER_ORDER: Record<AiTaskRegistryEntry['costTier'], number> = {
  low: 0,
  medium: 1,
  high: 2,
};

/** 平台治理的任務登錄表為全域資料，不走租戶上下文。 */
export async function listRegistry(db: Database): Promise<AiTaskRegistryEntry[]> {
  const rows = await db
    .select()
    .from(aiTaskRegistry)
    .orderBy(asc(aiTaskRegistry.taskKey), asc(aiTaskRegistry.model));
  return rows.map((row) => ({ ...row }));
}

async function approvedEntriesForStage(
  db: Database,
  input: { taskKey: string; stage: AiStage },
): Promise<AiTaskRegistryEntry[]> {
  const rows = await db
    .select()
    .from(aiTaskRegistry)
    .where(
      and(
        eq(aiTaskRegistry.taskKey, input.taskKey),
        eq(aiTaskRegistry.enabled, true),
        eq(aiTaskRegistry.approvalStatus, 'approved'),
      ),
    );
  const stageRank = STAGE_ORDER[input.stage];
  return rows
    .map((row) => ({ ...row }))
    .filter(
      (row) => STAGE_ORDER[row.minStage] <= stageRank && stageRank <= STAGE_ORDER[row.maxStage],
    );
}

/** 依任務與學段選模：僅 enabled + approved，且學段落於 min/max 區間。
 *  找不到一律回 null（fail closed，呼叫端不得自行降級到未核准模型）。 */
export async function resolveModel(
  db: Database,
  input: { taskKey: string; stage: AiStage },
): Promise<AiTaskRegistryEntry | null> {
  const candidates = await approvedEntriesForStage(db, input);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const byCost = COST_TIER_ORDER[a.costTier] - COST_TIER_ORDER[b.costTier];
    if (byCost !== 0) return byCost;
    return a.model.localeCompare(b.model);
  });
  return candidates[0]!;
}

/** 列出該 (taskKey, stage) 所有 enabled + approved 且學段落於區間的模型名稱（去重排序）。
 *  供平台模式驗證平台回傳模型是否在核准集合內。 */
export async function approvedModelsForStage(
  db: Database,
  input: { taskKey: string; stage: AiStage },
): Promise<string[]> {
  const entries = await approvedEntriesForStage(db, input);
  return [...new Set(entries.map((entry) => entry.model))].sort();
}
