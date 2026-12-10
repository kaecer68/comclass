import { and, asc, eq, gt, gte, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { sessionEvents } from './schema.js';
import { sessionMetrics, sessionParticipants, sessions } from './schema.js';
import type { TenantTransaction } from './tenant.js';

export const MIN_SESSION_MINUTES = 15;
export const MIN_STUDENT_COUNT = 5;
export const DUPLICATE_WINDOW_HOURS = 24;

export interface ComputedSessionMetrics {
  durationMinutes: number;
  studentCount: number;
  counted: boolean;
  excludedReason: string | null;
}

interface SessionLike {
  id: string;
  orgId: string;
  lessonId: string;
  courseId: string | null;
  leadTeacherId: string;
  startedAt: Date | null;
  endedAt: Date | null;
}

/**
 * 防灌水判定：有效課堂需 ≥15 分鐘、≥5 名實際參與學生（有課堂事件、非訪客、具帳號），
 * 且同教師同教案 24 小時內只計一次。結果以 session_id upsert 保存。
 */
export async function computeSessionMetrics(
  tx: TenantTransaction,
  session: SessionLike,
): Promise<ComputedSessionMetrics> {
  const durationMinutes =
    session.startedAt && session.endedAt
      ? Math.max(0, Math.floor((session.endedAt.getTime() - session.startedAt.getTime()) / 60_000))
      : 0;

  const studentRows = await tx
    .select({ count: sql<number>`count(DISTINCT ${sessionParticipants.userId})` })
    .from(sessionParticipants)
    .innerJoin(
      sessionEvents,
      and(
        eq(sessionEvents.actorParticipantId, sessionParticipants.id),
        eq(sessionEvents.sessionId, sessionParticipants.sessionId),
      ),
    )
    .where(
      and(
        eq(sessionParticipants.sessionId, session.id),
        eq(sessionParticipants.nodeRole, 'student'),
        eq(sessionParticipants.isGuest, false),
        sql`${sessionParticipants.userId} IS NOT NULL`,
      ),
    );
  const studentCount = Number(studentRows[0]?.count ?? 0);

  let excludedReason: string | null = null;
  if (!session.startedAt) {
    excludedReason = 'not_started';
  } else if (durationMinutes < MIN_SESSION_MINUTES) {
    excludedReason = 'duration_below_minimum';
  } else if (studentCount < MIN_STUDENT_COUNT) {
    excludedReason = 'students_below_minimum';
  } else {
    const windowMs = DUPLICATE_WINDOW_HOURS * 3_600_000;
    const windowStart = new Date(session.startedAt.getTime() - windowMs);
    const windowEnd = new Date(session.startedAt.getTime() + windowMs);
    const duplicates = await tx
      .select({ sessionId: sessionMetrics.sessionId })
      .from(sessionMetrics)
      .where(
        and(
          eq(sessionMetrics.leadTeacherId, session.leadTeacherId),
          eq(sessionMetrics.lessonId, session.lessonId),
          eq(sessionMetrics.counted, true),
          ne(sessionMetrics.sessionId, session.id),
          gt(sessionMetrics.startedAt, windowStart),
          lt(sessionMetrics.startedAt, windowEnd),
        ),
      )
      .limit(1);
    if (duplicates.length > 0) excludedReason = 'duplicate_within_24h';
  }

  const counted = excludedReason === null;
  const values = {
    sessionId: session.id,
    orgId: session.orgId,
    lessonId: session.lessonId,
    leadTeacherId: session.leadTeacherId,
    courseId: session.courseId,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    durationMinutes,
    studentCount,
    counted,
    excludedReason,
    computedAt: new Date(),
  };
  await tx
    .insert(sessionMetrics)
    .values(values)
    .onConflictDoUpdate({ target: sessionMetrics.sessionId, set: values });

  return { durationMinutes, studentCount, counted, excludedReason };
}

/**
 * 延遲補算：針對期間內 status='ended' 但尚無 session_metrics 的課堂逐筆計算。
 * 依 startedAt 升序處理，確保 24 小時重複判定只保留最早的一堂。
 */
export async function backfillSessionMetrics(
  tx: TenantTransaction,
  input: { orgId: string; teacherId: string; periodStart: Date; periodEnd: Date },
): Promise<number> {
  const rows = await tx
    .select({
      id: sessions.id,
      orgId: sessions.orgId,
      lessonId: sessions.lessonId,
      courseId: sessions.courseId,
      leadTeacherId: sessions.leadTeacherId,
      startedAt: sessions.startedAt,
      endedAt: sessions.endedAt,
    })
    .from(sessions)
    .leftJoin(sessionMetrics, eq(sessionMetrics.sessionId, sessions.id))
    .where(
      and(
        eq(sessions.orgId, input.orgId),
        eq(sessions.leadTeacherId, input.teacherId),
        eq(sessions.status, 'ended'),
        gte(sessions.startedAt, input.periodStart),
        lte(sessions.startedAt, input.periodEnd),
        isNull(sessionMetrics.sessionId),
      ),
    )
    .orderBy(asc(sessions.startedAt));

  for (const row of rows) await computeSessionMetrics(tx, row);
  return rows.length;
}
