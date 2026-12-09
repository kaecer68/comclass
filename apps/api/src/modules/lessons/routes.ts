import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { lessons, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  CreateLessonSchema,
  UpdateLessonSchema,
  createApiError,
} from '@comclass/contracts';
import type { CreateLessonInput, UpdateLessonInput } from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';

const LessonParamsSchema = z.object({ id: z.string().uuid() });

type LessonRow = typeof lessons.$inferSelect;

function toLessonDto(row: LessonRow) {
  return {
    id: row.id,
    orgId: row.orgId,
    authorId: row.authorId,
    title: row.title,
    subject: row.subject,
    gradeBand: row.gradeBand,
    visibility: row.visibility,
    contentLicense: row.contentLicense,
    version: row.version,
    ast: row.astJson,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function registerLessonRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.post(
    '/api/v1/lessons',
    { schema: { body: CreateLessonSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const body = request.body as CreateLessonInput;
      const rows = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .insert(lessons)
            .values({
              orgId: auth.orgId,
              authorId: auth.sub,
              title: body.title,
              subject: body.subject,
              gradeBand: body.gradeBand,
              astJson: body.ast,
              visibility: body.visibility,
              contentLicense: body.contentLicense,
            })
            .returning(),
      );
      const row = rows[0];
      if (!row) throw new AppError('INTERNAL_ERROR', '建立教案失敗', 500);
      return reply.status(201).send(toLessonDto(row));
    },
  );

  app.get('/api/v1/lessons', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => tx.select().from(lessons).orderBy(lessons.createdAt),
    );
    return reply.send(rows.map(toLessonDto));
  });

  app.get('/api/v1/lessons/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = LessonParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '教案 ID 格式錯誤', request.id));
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => tx.select().from(lessons).where(eq(lessons.id, params.data.id)),
    );
    const row = rows[0];
    if (!row) return reply.status(404).send(createApiError('NOT_FOUND', '找不到教案', request.id));
    return reply.send(toLessonDto(row));
  });

  app.patch(
    '/api/v1/lessons/:id',
    { schema: { body: UpdateLessonSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = LessonParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '教案 ID 格式錯誤', request.id));
      }
      const body = request.body as UpdateLessonInput;
      const rows = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .update(lessons)
            .set({
              ...(body.title === undefined ? {} : { title: body.title }),
              ...(body.subject === undefined ? {} : { subject: body.subject }),
              ...(body.gradeBand === undefined ? {} : { gradeBand: body.gradeBand }),
              ...(body.visibility === undefined ? {} : { visibility: body.visibility }),
              ...(body.contentLicense === undefined
                ? {}
                : { contentLicense: body.contentLicense }),
              ...(body.ast === undefined ? {} : { astJson: body.ast }),
              updatedAt: new Date(),
            })
            .where(and(eq(lessons.id, params.data.id), eq(lessons.authorId, auth.sub)))
            .returning(),
      );
      const row = rows[0];
      if (!row) return reply.status(404).send(createApiError('NOT_FOUND', '找不到教案', request.id));
      return reply.send(toLessonDto(row));
    },
  );

  app.post('/api/v1/lessons/:id/duplicate', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = LessonParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '教案 ID 格式錯誤', request.id));
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sourceRows = await tx
          .select()
          .from(lessons)
          .where(eq(lessons.id, params.data.id));
        const source = sourceRows[0];
        if (!source) return null;
        return tx
          .insert(lessons)
          .values({
            orgId: auth.orgId,
            authorId: auth.sub,
            title: `${source.title}（副本）`,
            subject: source.subject,
            gradeBand: source.gradeBand,
            astJson: structuredClone(source.astJson),
            visibility: 'private',
            contentLicense: source.contentLicense,
            forkedFromId: source.id,
          })
          .returning();
      },
    );
    const row = rows?.[0];
    if (!row) return reply.status(404).send(createApiError('NOT_FOUND', '找不到教案', request.id));
    return reply.status(201).send(toLessonDto(row));
  });

  app.delete('/api/v1/lessons/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = LessonParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '教案 ID 格式錯誤', request.id));
    }
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .delete(lessons)
          .where(and(eq(lessons.id, params.data.id), eq(lessons.authorId, auth.sub)))
          .returning({ id: lessons.id }),
    );
    if (rows.length === 0) {
      return reply.status(404).send(createApiError('NOT_FOUND', '找不到教案', request.id));
    }
    return reply.status(204).send();
  });
}
