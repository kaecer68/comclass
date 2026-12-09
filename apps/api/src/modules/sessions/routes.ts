import { randomUUID } from 'node:crypto';
import { and, count, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  lessons,
  quizSubmissions,
  sessionParticipants,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  CreateSessionSchema,
  JoinSessionSchema,
  PairProjectorSchema,
  PreClassSummarySchema,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateSessionInput,
  JoinSessionResponse,
  PairProjectorInput,
  PairProjectorResponse,
  SessionCreationResponse,
} from '@comclass/contracts';
import { z } from 'zod';
import { AppError } from '../../errors.js';
import { requireAuth, requireSessionScope, requireTeacher } from '../auth/guard.js';
import { signToken } from '../auth/jwt.js';
import { generateJoinCode, generatePairingCode, studentAlias } from './codes.js';
import { summarizePreClass } from './pre-class-summary.js';

const SessionParamsSchema = z.object({ id: z.string().uuid() });

const PAIRING_TTL_MS = 10 * 60 * 1000;

export function registerSessionRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.post(
    '/api/v1/sessions',
    { schema: { body: CreateSessionSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const body = request.body as CreateSessionInput;
      const status = body.startMode;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const result = await withTenantContext(
            deps.db,
            { orgId: auth.orgId, userId: auth.sub },
            async (tx) => {
              const lessonRows = await tx
                .select()
                .from(lessons)
                .where(eq(lessons.id, body.lessonId));
              const lesson = lessonRows[0];
              if (!lesson) throw new AppError('NOT_FOUND', '找不到教案', 404);

              const userRows = await tx
                .select({ displayName: users.displayName })
                .from(users)
                .where(eq(users.id, auth.sub));
              const displayName = userRows[0]?.displayName ?? '授課教師';

              const sessionId = randomUUID();
              const participantId = randomUUID();
              const joinCode = generateJoinCode();
              const pairingCode = generatePairingCode();
              const snapshot = structuredClone(lesson.astJson);
              const initialBlockId =
                status === 'scheduled'
                  ? null
                  : status === 'pre_class'
                    ? (snapshot.blocks.find((block) => block.phase === 'pre_class')?.id ?? null)
                    : (snapshot.blocks.find((block) => block.phase === 'in_class')?.id ?? null);

              await tx.insert(sessions).values({
                id: sessionId,
                orgId: auth.orgId,
                lessonId: lesson.id,
                lessonSnapshotJson: snapshot,
                leadTeacherId: auth.sub,
                status,
                joinCode,
                pairingCode,
                pairingExpiresAt: new Date(Date.now() + PAIRING_TTL_MS),
                activeBlockId: initialBlockId,
                startedAt: status === 'live' ? new Date() : null,
              });

              await tx.insert(sessionParticipants).values({
                id: participantId,
                sessionId,
                orgId: auth.orgId,
                userId: auth.sub,
                displayName,
                anonAlias: 'T-01',
                nodeRole: 'lead',
                inPhysicalRoom: true,
                isGuest: false,
              });

              return {
                sessionId,
                participantId,
                joinCode,
                pairingCode,
                displayName,
                status,
                activeBlockId: initialBlockId,
              };
            },
          );

          const token = await signToken(
            {
              sub: auth.sub,
              orgId: auth.orgId,
              role: auth.role,
              sessionId: result.sessionId,
              participantId: result.participantId,
              nodeRole: 'lead',
              displayName: result.displayName,
              anonAlias: 'T-01',
              inPhysicalRoom: true,
            },
            deps.jwtSecret,
          );
          const response: SessionCreationResponse = {
            sessionId: result.sessionId,
            participantId: result.participantId,
            joinCode: result.joinCode,
            pairingCode: result.pairingCode,
            wsToken: token,
            status: result.status,
            activeBlockId: result.activeBlockId,
          };
          return reply.status(201).send(response);
        } catch (error) {
          if (isUniqueViolation(error) && attempt < 4) continue;
          throw error;
        }
      }
      throw new AppError('INTERNAL_ERROR', '無法產生唯一課堂代碼', 500);
    },
  );

  app.post(
    '/api/v1/sessions/pair-projector',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { body: PairProjectorSchema },
    },
    async (request, reply) => {
      const body = request.body as PairProjectorInput;
      const lookup = await deps.db.execute<{
        session_id: string;
        org_id: string;
        pairing_expires_at: string;
      }>(sql`SELECT session_id, org_id, pairing_expires_at FROM session_lookup_by_pairing(${body.pairingCode})`);
      const session = lookup.rows[0];
      if (!session) throw new AppError('NOT_FOUND', '配對碼無效', 404);
      if (new Date(session.pairing_expires_at).getTime() < Date.now()) {
        throw new AppError('PAIRING_EXPIRED', '配對碼已過期', 410);
      }

      const participantId = randomUUID();
      await withTenantContext(
        deps.db,
        { orgId: session.org_id, userId: null },
        async (tx) => {
          await tx.insert(sessionParticipants).values({
            id: participantId,
            sessionId: session.session_id,
            orgId: session.org_id,
            displayName: '教室大屏',
            anonAlias: 'P-01',
            nodeRole: 'projector',
            inPhysicalRoom: true,
            isGuest: true,
          });
        },
      );

      const wsToken = await signToken(
        {
          sub: `projector-${participantId}`,
          orgId: session.org_id,
          role: 'projector',
          sessionId: session.session_id,
          participantId,
          nodeRole: 'projector',
          displayName: '教室大屏',
          anonAlias: 'P-01',
          inPhysicalRoom: true,
        },
        deps.jwtSecret,
      );
      const response: PairProjectorResponse = {
        sessionId: session.session_id,
        participantId,
        nodeRole: 'projector',
        wsToken,
      };
      return reply.send(response);
    },
  );

  app.post(
    '/api/v1/sessions/join',
    {
      config: { rateLimit: { max: 300, timeWindow: '1 minute' } },
      schema: { body: JoinSessionSchema },
    },
    async (request, reply) => {
      const body = request.body as z.infer<typeof JoinSessionSchema>;
      const lookup = await deps.db.execute<{ session_id: string; org_id: string }>(
        sql`SELECT session_id, org_id FROM session_lookup_by_join(${body.joinCode})`,
      );
      const session = lookup.rows[0];
      if (!session) throw new AppError('NOT_FOUND', '進班碼無效', 404);

      const participantId = randomUUID();
      const result = await withTenantContext(
        deps.db,
        { orgId: session.org_id, userId: null },
        async (tx) => {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.session_id}, 0))`,
          );
          const totals = await tx
            .select({ value: count() })
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, session.session_id),
                eq(sessionParticipants.nodeRole, 'student'),
              ),
            );
          const alias = studentAlias(Number(totals[0]?.value ?? 0) + 1);
          const displayName = body.displayName ?? '匿名學生';

          await tx.insert(sessionParticipants).values({
            id: participantId,
            sessionId: session.session_id,
            orgId: session.org_id,
            displayName,
            anonAlias: alias,
            nodeRole: 'student',
            inPhysicalRoom: body.inPhysicalRoom,
            isGuest: true,
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          });
          return { alias, displayName };
        },
      );

      const wsToken = await signToken(
        {
          sub: `student-${participantId}`,
          orgId: session.org_id,
          role: 'student',
          sessionId: session.session_id,
          participantId,
          nodeRole: 'student',
          displayName: result.displayName,
          anonAlias: result.alias,
          inPhysicalRoom: body.inPhysicalRoom,
        },
        deps.jwtSecret,
      );
      const response: JoinSessionResponse = {
        sessionId: session.session_id,
        participantId,
        nodeRole: 'student',
        anonAlias: result.alias,
        wsToken,
      };
      return reply.send(response);
    },
  );

  app.get('/api/v1/sessions/:id/pre-class-summary', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    requireSessionScope(auth, params.data.id);

    const summary = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        const participants = await tx
          .select({ id: sessionParticipants.id, nodeRole: sessionParticipants.nodeRole })
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, session.id));
        const submissions = await tx
          .select({
            blockId: quizSubmissions.blockId,
            participantId: quizSubmissions.participantId,
            answersJson: quizSubmissions.answersJson,
          })
          .from(quizSubmissions)
          .where(eq(quizSubmissions.sessionId, session.id));
        return summarizePreClass({
          sessionId: session.id,
          status: session.status,
          blocks: session.lessonSnapshotJson.blocks,
          participants,
          submissions,
        });
      },
    );
    return reply.send(PreClassSummarySchema.parse(summary));
  });

  app.post('/api/v1/sessions/:id/end', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .update(sessions)
          .set({ status: 'ended', endedAt: new Date() })
          .where(
            and(eq(sessions.id, params.data.id), eq(sessions.leadTeacherId, auth.sub)),
          )
          .returning({ id: sessions.id, status: sessions.status }),
    );
    const row = rows[0];
    if (!row) return reply.status(404).send(createApiError('NOT_FOUND', '找不到課堂', request.id));
    return reply.send(row);
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}
