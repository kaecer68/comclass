import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AdminOrgListSchema,
  AdminOverviewSchema,
  CreateUserByAdminSchema,
  UpdateUserRoleSchema,
  createApiError,
} from '@comclass/contracts';
import type { CreateUserByAdminInput } from '@comclass/contracts';
import type { Database } from '@comclass/db';
import {
  auditLogs,
  lessons,
  organizations,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireOrgAdmin, requireSuperAdmin } from '../auth/guard.js';
import { hashPassword } from '../auth/password.js';

const UserParamsSchema = z.object({ id: z.string().uuid() });

export function registerAdminRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string },
) {
  app.get('/api/v1/admin/overview', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireOrgAdmin(auth);

    const overview = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const orgRows = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, auth.orgId));
        const org = orgRows[0];
        if (!org) throw new AppError('NOT_FOUND', '找不到機構', 404);
        const userRows = await tx
          .select({
            id: users.id,
            email: users.email,
            displayName: users.displayName,
            role: users.role,
            oidcProvider: users.oidcProvider,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(users.displayName);
        const lessonRows = await tx
          .select({ visibility: lessons.visibility })
          .from(lessons)
          .where(eq(lessons.orgId, auth.orgId));
        const lessonCounts = { private: 0, orgPlc: 0, public: 0 };
        for (const lesson of lessonRows) {
          if (lesson.visibility === 'org_plc') lessonCounts.orgPlc += 1;
          else lessonCounts[lesson.visibility] += 1;
        }
        const sessionRows = await tx
          .select({
            id: sessions.id,
            status: sessions.status,
            joinCode: sessions.joinCode,
            createdAt: sessions.createdAt,
            startedAt: sessions.startedAt,
            endedAt: sessions.endedAt,
          })
          .from(sessions)
          .orderBy(desc(sessions.createdAt))
          .limit(20);

        return {
          viewerId: auth.sub,
          viewerRole: auth.role,
          org: {
            id: org.id,
            slug: org.slug,
            name: org.name,
            plan: org.plan,
            createdAt: org.createdAt.toISOString(),
          },
          users: userRows.map((user) => ({
            ...user,
            createdAt: user.createdAt.toISOString(),
          })),
          lessonCounts,
          recentSessions: sessionRows.map((session) => ({
            ...session,
            createdAt: session.createdAt.toISOString(),
            startedAt: session.startedAt?.toISOString() ?? null,
            endedAt: session.endedAt?.toISOString() ?? null,
          })),
        };
      },
    );

    return reply.send(AdminOverviewSchema.parse(overview));
  });

  app.get('/api/v1/admin/orgs', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireSuperAdmin(auth);
    const orgRows = await deps.db
      .select()
      .from(organizations)
      .orderBy(organizations.name);
    const orgs = orgRows.map((org) => ({
      id: org.id,
      slug: org.slug,
      name: org.name,
      plan: org.plan,
      createdAt: org.createdAt.toISOString(),
    }));
    return reply.send(AdminOrgListSchema.parse({ orgs }));
  });

  app.post(
    '/api/v1/admin/users',
    { schema: { body: CreateUserByAdminSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireOrgAdmin(auth);
      const body = request.body as CreateUserByAdminInput;
      const created = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const duplicate = await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, body.email));
          if (duplicate[0]) {
            throw new AppError('CONFLICT', '此電子郵件已被使用', 409);
          }
          const userId = randomUUID();
          const passwordHash = await hashPassword(body.password);
          const inserted = await tx
            .insert(users)
            .values({
              id: userId,
              orgId: auth.orgId,
              email: body.email,
              passwordHash,
              displayName: body.displayName,
              role: body.role,
            })
            .returning({
              id: users.id,
              email: users.email,
              displayName: users.displayName,
              role: users.role,
            });
          await tx.insert(auditLogs).values({
            orgId: auth.orgId,
            actorUserId: auth.sub,
            action: 'user.created',
            targetType: 'user',
            targetId: userId,
            metaJson: { role: body.role },
          });
          return inserted[0]!;
        },
      );
      return reply.status(201).send(created);
    },
  );

  app.patch(
    '/api/v1/admin/users/:id/role',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { body: UpdateUserRoleSchema },
    },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireOrgAdmin(auth);
      const params = UserParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '使用者 ID 格式錯誤', request.id));
      }
      if (params.data.id === auth.sub) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '不可變更自己的角色', request.id));
      }
      const body = request.body as z.infer<typeof UpdateUserRoleSchema>;

      const updated = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const rows = await tx
            .update(users)
            .set({ role: body.role })
            .where(eq(users.id, params.data.id))
            .returning({
              id: users.id,
              email: users.email,
              displayName: users.displayName,
              role: users.role,
              oidcProvider: users.oidcProvider,
              createdAt: users.createdAt,
            });
          const user = rows[0];
          if (!user) return null;
          await tx.insert(auditLogs).values({
            orgId: auth.orgId,
            actorUserId: auth.sub,
            action: 'user.role_changed',
            targetType: 'user',
            targetId: user.id,
            metaJson: { role: body.role },
          });
          return { ...user, createdAt: user.createdAt.toISOString() };
        },
      );
      if (!updated) {
        return reply
          .status(404)
          .send(createApiError('NOT_FOUND', '找不到使用者', request.id));
      }
      return reply.send(updated);
    },
  );
}
