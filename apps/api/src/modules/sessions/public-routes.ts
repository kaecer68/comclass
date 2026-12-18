import { randomUUID, timingSafeEqual } from 'node:crypto';
import { and, count, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  AuditSessionJoinSchema,
  AuditSessionResponseSchema,
  PublicLiveSessionSchema,
  createApiError,
} from '@comclass/contracts';
import {
  courseEnrollments,
  sessionParticipants,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { isCommunityScopedToken, isLtiTicketToken, isSessionScopedToken } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { signToken, verifyToken } from '../auth/jwt.js';
import { observerAlias } from './codes.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });

type PublicLiveRow = {
  session_id: string;
  lesson_id: string;
  lesson_title: string;
  course_id: string | null;
  course_name: string | null;
  subject: string | null;
  grade_band: string | null;
  teacher_display_name: string;
  started_at: string | null;
  audit_policy: 'public' | 'code_required';
  delivery_mode: 'online';
};

type AuditLookupRow = {
  session_id: string;
  org_id: string;
  status: string;
  course_id: string | null;
  delivery_mode: 'general' | 'online';
  audit_policy: 'enrolled_only' | 'public' | 'code_required';
  audit_code: string | null;
};

async function optionalAuth(
  request: FastifyRequest,
  jwtSecret: string,
): Promise<AuthClaims | null> {
  const header = request.headers.authorization;
  if (!header) return null;
  if (!header.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED', '登入憑證無效或已過期', 401);
  }
  try {
    const claims = await verifyToken(header.slice('Bearer '.length), jwtSecret);
    if (isLtiTicketToken(claims)) {
      throw new AppError('FORBIDDEN', 'LTI 啟動票券不可直接存取一般／課堂 API', 403);
    }
    return isSessionScopedToken(claims) || isCommunityScopedToken(claims) ? null : claims;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('UNAUTHORIZED', '登入憑證無效或已過期', 401);
  }
}

function codesMatch(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const actualBuffer = Buffer.from(actual, 'utf8');
  if (expectedBuffer.length !== actualBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, actualBuffer);
}

export function registerPublicSessionRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.get('/api/v1/public/live-sessions', async (_request, reply) => {
    const result = await deps.db.execute<PublicLiveRow>(
      sql`SELECT session_id, lesson_id, lesson_title, course_id, course_name, subject, grade_band, teacher_display_name, started_at, audit_policy, delivery_mode FROM list_public_live_sessions()`,
    );
    return reply.send(
      PublicLiveSessionSchema.array().parse(
        result.rows.map((row) => ({
          sessionId: row.session_id,
          lessonId: row.lesson_id,
          lessonTitle: row.lesson_title,
          courseId: row.course_id,
          courseName: row.course_name,
          subject: row.subject,
          gradeBand: row.grade_band,
          teacherDisplayName: row.teacher_display_name,
          startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
          deliveryMode: row.delivery_mode,
          auditPolicy: row.audit_policy,
          auditRequired: row.audit_policy === 'code_required',
        })),
      ),
    );
  });

  app.post(
    '/api/v1/sessions/:id/audit',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: { body: AuditSessionJoinSchema },
    },
    async (request, reply) => {
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
      }
      const body = AuditSessionJoinSchema.parse(request.body ?? {});
      const auth = await optionalAuth(request, deps.jwtSecret);

      const lookup = await deps.db.execute<AuditLookupRow>(
        sql`SELECT session_id, org_id, status, course_id, delivery_mode, audit_policy, audit_code FROM lookup_public_live_session(${params.data.id}::uuid)`,
      );
      const session = lookup.rows[0];
      if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
      if (session.status !== 'live') {
        throw new AppError('FORBIDDEN', '僅進行中的線上課堂可旁聽', 403);
      }
      if (session.delivery_mode !== 'online') {
        throw new AppError('FORBIDDEN', '一般教室不開放線上旁聽', 403);
      }
      if (session.audit_policy === 'enrolled_only') {
        throw new AppError('FORBIDDEN', '此課堂不開放旁聽', 403);
      }
      if (session.audit_policy === 'code_required') {
        if (!body.code || !session.audit_code || !codesMatch(session.audit_code, body.code)) {
          throw new AppError('FORBIDDEN', '旁聽碼不正確', 403);
        }
      }

      const participantId = randomUUID();
      const result = await withTenantContext(
        deps.db,
        { orgId: session.org_id, userId: auth?.sub ?? null },
        async (tx) => {
          if (auth && session.course_id) {
            const enrolled = await tx
              .select({ id: courseEnrollments.id })
              .from(courseEnrollments)
              .where(
                and(
                  eq(courseEnrollments.courseId, session.course_id),
                  eq(courseEnrollments.userId, auth.sub),
                  eq(courseEnrollments.courseRole, 'student'),
                ),
              );
            if (enrolled[0]) {
              throw new AppError('CONFLICT', '已修課請直接進入課堂，不需旁聽碼', 409);
            }
          }
          let displayName = body.displayName ?? '旁聽者';
          if (auth) {
            const userRows = await tx
              .select({ displayName: users.displayName })
              .from(users)
              .where(eq(users.id, auth.sub));
            if (userRows[0]?.displayName) displayName = userRows[0].displayName;
          }
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.session_id}, 0))`,
          );
          const totals = await tx
            .select({ value: count() })
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, session.session_id),
                eq(sessionParticipants.nodeRole, 'observer'),
              ),
            );
          const alias = observerAlias(Number(totals[0]?.value ?? 0) + 1);
          await tx.insert(sessionParticipants).values({
            id: participantId,
            sessionId: session.session_id,
            orgId: session.org_id,
            userId: auth?.sub ?? null,
            displayName,
            anonAlias: alias,
            nodeRole: 'observer',
            inPhysicalRoom: false,
            isGuest: !auth,
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          });
          return { alias, displayName };
        },
      );

      const wsToken = await signToken(
        {
          sub: auth?.sub ?? `observer-${participantId}`,
          orgId: session.org_id,
          role: auth?.role ?? 'student',
          sessionId: session.session_id,
          participantId,
          nodeRole: 'observer',
          displayName: result.displayName,
          anonAlias: result.alias,
          inPhysicalRoom: false,
        },
        deps.jwtSecret,
      );
      return reply.send(
        AuditSessionResponseSchema.parse({
          sessionId: session.session_id,
          participantId,
          nodeRole: 'observer',
          anonAlias: result.alias,
          wsToken,
        }),
      );
    },
  );
}
