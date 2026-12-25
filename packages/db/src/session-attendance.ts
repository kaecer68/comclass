import { and, eq, isNull, sql } from 'drizzle-orm';
import type { TenantTransaction } from './tenant.js';
import { sessionAttendance, sessionAttendanceIntervals, sessions } from './schema.js';

export interface AttendanceIntervalRow {
  joinedAt: Date;
  leftAt: Date | null;
}

/** 依區間計算分鐘，所有未關閉區間以 capAtMs 封頂。 */
export function attendanceMinutes(
  intervals: AttendanceIntervalRow[],
  capAtMs: number,
): number {
  let totalMs = 0;
  for (const interval of intervals) {
    const end = Math.min(interval.leftAt?.getTime() ?? capAtMs, capAtMs);
    totalMs += Math.max(0, end - interval.joinedAt.getTime());
  }
  return Math.floor(totalMs / 60_000);
}

async function minutesCap(tx: TenantTransaction, sessionId: string, at: Date): Promise<number> {
  const rows = await tx
    .select({ endedAt: sessions.endedAt })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  const endedAt = rows[0]?.endedAt;
  return Math.min(at.getTime(), endedAt?.getTime() ?? at.getTime());
}

/**
 * 關閉遠距出席的未結束區間並重算分鐘；可指定單一使用者，未指定則處理全課堂。
 * 供 REST 離場、WS 斷線與課堂結束共用。
 */
export async function closeOpenAttendanceIntervals(
  tx: TenantTransaction,
  input: { sessionId: string; at: Date; userId?: string },
): Promise<{ closed: number; minutesByUser: Record<string, number> }> {
  const scope = input.userId
    ? and(
        eq(sessionAttendanceIntervals.sessionId, input.sessionId),
        eq(sessionAttendanceIntervals.userId, input.userId),
      )
    : eq(sessionAttendanceIntervals.sessionId, input.sessionId);
  const all = await tx
    .select({
      userId: sessionAttendanceIntervals.userId,
      joinedAt: sessionAttendanceIntervals.joinedAt,
      leftAt: sessionAttendanceIntervals.leftAt,
    })
    .from(sessionAttendanceIntervals)
    .where(scope);
  const openUserIds = [...new Set(all.filter((row) => row.leftAt === null).map((row) => row.userId))];
  if (openUserIds.length === 0) {
    return { closed: 0, minutesByUser: {} };
  }

  const openScope = input.userId
    ? and(scope, isNull(sessionAttendanceIntervals.leftAt))
    : and(
        eq(sessionAttendanceIntervals.sessionId, input.sessionId),
        isNull(sessionAttendanceIntervals.leftAt),
      );
  const closedRows = await tx
    .update(sessionAttendanceIntervals)
    .set({ leftAt: input.at })
    .where(openScope)
    .returning({ id: sessionAttendanceIntervals.id });

  const capAtMs = await minutesCap(tx, input.sessionId, input.at);
  const minutesByUser: Record<string, number> = {};
  for (const userId of openUserIds) {
    const intervals = all
      .filter((row) => row.userId === userId)
      .map((row) => ({ joinedAt: row.joinedAt, leftAt: row.leftAt ?? input.at }));
    const minutes = attendanceMinutes(intervals, capAtMs);
    minutesByUser[userId] = minutes;
    await tx
      .update(sessionAttendance)
      .set({ lastLeftAt: input.at, minutes })
      .where(
        and(
          eq(sessionAttendance.sessionId, input.sessionId),
          eq(sessionAttendance.userId, userId),
        ),
      );
  }
  return { closed: closedRows.length, minutesByUser };
}

/** 遠距學生重連時，若尚無開啟區間則補開一段。 */
export async function openRemoteAttendanceInterval(
  tx: TenantTransaction,
  input: { sessionId: string; userId: string; at: Date },
): Promise<boolean> {
  const sessionRows = await tx
    .select({ status: sessions.status })
    .from(sessions)
    .where(eq(sessions.id, input.sessionId));
  if (!sessionRows[0] || sessionRows[0].status === 'ended') return false;

  const attendanceRows = await tx
    .select({ id: sessionAttendance.id, orgId: sessionAttendance.orgId, mode: sessionAttendance.mode })
    .from(sessionAttendance)
    .where(
      and(
        eq(sessionAttendance.sessionId, input.sessionId),
        eq(sessionAttendance.userId, input.userId),
      ),
    );
  const attendance = attendanceRows[0];
  if (!attendance || attendance.mode !== 'remote') return false;

  const open = await tx
    .select({ id: sessionAttendanceIntervals.id })
    .from(sessionAttendanceIntervals)
    .where(
      and(
        eq(sessionAttendanceIntervals.sessionId, input.sessionId),
        eq(sessionAttendanceIntervals.userId, input.userId),
        isNull(sessionAttendanceIntervals.leftAt),
      ),
    )
    .limit(1);
  if (open.length > 0) return false;

  const inserted = await tx
    .insert(sessionAttendanceIntervals)
    .values({
      orgId: attendance.orgId,
      sessionId: input.sessionId,
      userId: input.userId,
      joinedAt: input.at,
      source: 'auto',
    })
    .onConflictDoNothing()
    .returning({ id: sessionAttendanceIntervals.id });
  if (!inserted[0]) return false;
  await tx
    .update(sessionAttendance)
    .set({ firstJoinedAt: sql`coalesce(${sessionAttendance.firstJoinedAt}, ${input.at})` })
    .where(eq(sessionAttendance.id, attendance.id));
  return true;
}
