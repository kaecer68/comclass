import { and, desc, eq, ilike, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { lessons, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  CreateLessonSchema,
  UpdateLessonSchema,
  ForkLessonSchema,
  PublicLessonSchema,
  LessonForkNodeSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateLessonInput,
  UpdateLessonInput,
  ForkLessonInput,
} from '@comclass/contracts';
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
    forkedFromId: row.forkedFromId,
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
      async (tx) =>
        tx
          .select()
          .from(lessons)
          .where(eq(lessons.orgId, auth.orgId))
          .orderBy(lessons.createdAt),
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
      async (tx) =>
        tx
          .select()
          .from(lessons)
          .where(and(eq(lessons.id, params.data.id), eq(lessons.orgId, auth.orgId))),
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
        async (tx) => {
          const currentRows = await tx
            .select()
            .from(lessons)
            .where(and(eq(lessons.id, params.data.id), eq(lessons.authorId, auth.sub)));
          const current = currentRows[0];
          if (!current) return [];
          // 衍生教案的授權條款不可放寬（與 /fork 同一授權鏈）
          if (body.contentLicense !== undefined && body.contentLicense !== current.contentLicense) {
            if (current.forkedFromId) {
              const parentRows = await tx
                .select({ contentLicense: lessons.contentLicense })
                .from(lessons)
                .where(eq(lessons.id, current.forkedFromId));
              const parent = parentRows[0];
              if (!parent) {
                throw new AppError('FORBIDDEN', '無法驗證衍生來源的授權，禁止變更授權條款', 403);
              }
              const requested = body.contentLicense;
              if (parent.contentLicense === 'cc_by_sa' && requested !== 'cc_by_sa') {
                throw new AppError('FORBIDDEN', '此衍生教案的授權不允許放寬', 403);
              }
              if (parent.contentLicense === 'cc_by_nc_sa' && requested !== 'cc_by_nc_sa') {
                throw new AppError('FORBIDDEN', '此衍生教案的授權不允許放寬', 403);
              }
              if (parent.contentLicense === 'cc_by' && requested === 'all_rights_reserved') {
                throw new AppError('FORBIDDEN', '此衍生教案的授權不允許轉為保留所有權利', 403);
              }
              if (parent.contentLicense === 'all_rights_reserved') {
                throw new AppError('FORBIDDEN', '此衍生教案的授權不允許變更', 403);
              }
            }
          }
          return tx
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
            .returning();
        },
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
          .where(and(eq(lessons.id, params.data.id), eq(lessons.orgId, auth.orgId)));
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

  // 公開教案庫（跨機構唯讀；RLS lessons_public_read 政策授權）
  app.get('/api/v1/lessons/public', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const query = request.query as { q?: string; limit?: string };
    const term = (query.q ?? '').trim();
    const limit = Math.min(Math.max(Number(query.limit ?? 20) || 20, 1), 50);
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const where = term
          ? and(
              eq(lessons.visibility, 'public'),
              or(ilike(lessons.title, `%${term}%`), ilike(lessons.subject, `%${term}%`)),
            )
          : eq(lessons.visibility, 'public');
        return tx
          .select({
            id: lessons.id,
            title: lessons.title,
            subject: lessons.subject,
            gradeBand: lessons.gradeBand,
            contentLicense: lessons.contentLicense,
            forkedFromId: lessons.forkedFromId,
            version: lessons.version,
            updatedAt: lessons.updatedAt,
          })
          .from(lessons)
          .where(where)
          .orderBy(desc(lessons.updatedAt))
          .limit(limit);
      },
    );
    return reply.send(
      PublicLessonSchema.array().parse(
        rows.map((row) => ({
          id: row.id,
          title: row.title,
          subject: row.subject,
          gradeBand: row.gradeBand,
          contentLicense: row.contentLicense,
          forkedFromId: row.forkedFromId,
          version: row.version,
          updatedAt: row.updatedAt.toISOString(),
        })),
      ),
    );
  });

  // Fork／Remix：跨機構僅限公開且非 all_rights_reserved；授權鏈強制相容
  app.post(
    '/api/v1/lessons/:id/fork',
    { schema: { body: ForkLessonSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = LessonParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '教案 ID 格式錯誤', request.id));
      }
      const body = request.body as ForkLessonInput;
      const rows = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sourceRows = await tx
            .select()
            .from(lessons)
            .where(eq(lessons.id, params.data.id));
          const source = sourceRows[0];
          if (!source) return { error: 'not_found' as const };
          const sameOrg = source.orgId === auth.orgId;
          if (!sameOrg) {
            if (source.visibility !== 'public') return { error: 'not_found' as const };
            if (source.contentLicense === 'all_rights_reserved') {
              return { error: 'license' as const };
            }
          }
          const requested = body.contentLicense ?? source.contentLicense;
          if (source.contentLicense === 'cc_by_sa' && requested !== 'cc_by_sa') {
            return { error: 'license' as const };
          }
          if (source.contentLicense === 'cc_by_nc_sa' && requested !== 'cc_by_nc_sa') {
            return { error: 'license' as const };
          }
          if (source.contentLicense === 'cc_by' && requested === 'all_rights_reserved') {
            return { error: 'license' as const };
          }
          const inserted = await tx
            .insert(lessons)
            .values({
              orgId: auth.orgId,
              authorId: auth.sub,
              title: body.title ?? `${source.title}（衍生）`,
              subject: source.subject,
              gradeBand: source.gradeBand,
              astJson: structuredClone(source.astJson),
              visibility: 'private',
              contentLicense: requested,
              forkedFromId: source.id,
            })
            .returning();
          return { row: inserted[0] };
        },
      );
      if ('error' in rows) {
        if (rows.error === 'license') {
          throw new AppError('FORBIDDEN', '此教案的授權不允許指定的衍生方式', 403);
        }
        return reply.status(404).send(createApiError('NOT_FOUND', '找不到教案', request.id));
      }
      const row = rows.row;
      if (!row) throw new AppError('INTERNAL_ERROR', '建立衍生教案失敗', 500);
      return reply.status(201).send(toLessonDto(row));
    },
  );

  // 溯源樹：直接子代（含跨機構公開衍生）
  app.get('/api/v1/lessons/:id/forks', async (request, reply) => {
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
          .select({
            id: lessons.id,
            title: lessons.title,
            contentLicense: lessons.contentLicense,
            forkedFromId: lessons.forkedFromId,
            updatedAt: lessons.updatedAt,
          })
          .from(lessons)
          .where(eq(lessons.forkedFromId, params.data.id))
          .orderBy(desc(lessons.updatedAt))
          .limit(50),
    );
    return reply.send(
      LessonForkNodeSchema.array().parse(
        rows.map((row) => ({
          id: row.id,
          title: row.title,
          contentLicense: row.contentLicense,
          forkedFromId: row.forkedFromId,
          updatedAt: row.updatedAt.toISOString(),
        })),
      ),
    );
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
