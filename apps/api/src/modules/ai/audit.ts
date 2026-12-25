import { and, desc, eq, gte } from 'drizzle-orm';
import { aiAuditEvents, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import type { AiAuditEvent, AiAuditSummary } from '@comclass/contracts';

/** 稽核摘要視窗：最近 7 天。 */
export const AUDIT_WINDOW_DAYS = 7;

/** 摘要取樣上限：避免大量事件時拖慢治理頁。 */
export const AUDIT_SUMMARY_SAMPLE_LIMIT = 500;

/** 查詢結果列：只取治理必要欄位，刻意不選 inputHash／outputHash。 */
export interface AuditEventRow {
  id: string;
  createdAt: Date;
  eventType: string;
  taskKey: string | null;
  model: string | null;
  decision: string | null;
  reason: string | null;
}

export interface AuditEventInput {
  orgId: string;
  userId: string;
  limit: number;
  windowDays?: number;
}

const EVENT_COLUMNS = {
  id: aiAuditEvents.id,
  createdAt: aiAuditEvents.createdAt,
  eventType: aiAuditEvents.eventType,
  taskKey: aiAuditEvents.taskKey,
  model: aiAuditEvents.model,
  decision: aiAuditEvents.decision,
  reason: aiAuditEvents.reason,
};

/** 依 decision 值統計；blocked／allowed 為精確比對，其餘決策值保留在 byDecision。 */
export function buildAuditSummary(rows: AuditEventRow[]): AiAuditSummary {
  const byDecision: Record<string, number> = {};
  const byEventType: Record<string, number> = {};
  let blocked = 0;
  let allowed = 0;

  for (const row of rows) {
    const decision = row.decision ?? 'unknown';
    byDecision[decision] = (byDecision[decision] ?? 0) + 1;
    byEventType[row.eventType] = (byEventType[row.eventType] ?? 0) + 1;
    if (row.decision === 'blocked') blocked += 1;
    else if (row.decision === 'allowed') allowed += 1;
  }

  return { total: rows.length, blocked, allowed, byDecision, byEventType };
}

export function serializeAuditEvent(row: AuditEventRow): AiAuditEvent {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    eventType: row.eventType,
    taskKey: row.taskKey,
    model: row.model,
    decision: row.decision,
    reason: row.reason,
  };
}

/**
 * 稽核事件查詢與摘要。
 *
 * ai_audit_events 啟用 FORCE ROW LEVEL SECURITY（依 app.current_org_id 隔離），
 * 因此一律走 withTenantContext，並額外加上 orgId 條件做雙重保護。
 */
export async function listAuditEvents(
  db: Database,
  input: AuditEventInput,
): Promise<{ events: AuditEventRow[]; summary: AiAuditSummary; windowDays: number }> {
  const windowDays = input.windowDays ?? AUDIT_WINDOW_DAYS;
  const windowStart = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const events = await tx
      .select(EVENT_COLUMNS)
      .from(aiAuditEvents)
      .where(eq(aiAuditEvents.orgId, input.orgId))
      .orderBy(desc(aiAuditEvents.createdAt))
      .limit(input.limit);

    const windowRows = await tx
      .select(EVENT_COLUMNS)
      .from(aiAuditEvents)
      .where(
        and(
          eq(aiAuditEvents.orgId, input.orgId),
          gte(aiAuditEvents.createdAt, windowStart),
        ),
      )
      .orderBy(desc(aiAuditEvents.createdAt))
      .limit(AUDIT_SUMMARY_SAMPLE_LIMIT);

    return {
      events,
      summary: buildAuditSummary(windowRows),
      windowDays,
    };
  });
}
