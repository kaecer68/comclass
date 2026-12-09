import { and, eq, gt, ne, sql } from 'drizzle-orm';
import {
  sessionEvents,
  sessionMetrics,
  sessionParticipants,
  type TenantTransaction,
} from '@comclass/db';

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
    const windowStart = new Date(session.startedAt.getTime() - DUPLICATE_WINDOW_HOURS * 3_600_000);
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
