import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  courseEnrollments,
  courses,
  isUniqueViolation,
  organizations,
  sessionBridgeInvites,
  sessionClassGroups,
  sessionParticipants,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  BridgeInviteSchema,
  BridgeStateResponseSchema,
  CreateBridgeInviteResponseSchema,
  CreateBridgeInviteSchema,
  JoinBridgeResponseSchema,
  JoinBridgeSchema,
  LeaveBridgeResponseSchema,
  type BridgeClassGroup,
  type BridgeInvite,
  type CreateBridgeInviteInput,
  type JoinBridgeInput,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import { requireAuth, requireSessionAuth, requireTeacher } from '../auth/guard.js';
import { signToken } from '../auth/jwt.js';
import type { ExternalSignalPublisher } from './external-signal.js';
import type { BridgePlatformClient } from '../field/bridge-platform-client.js';
import {
  BRIDGE_ERROR_DUPLICATE_CLASS,
  BRIDGE_ERROR_LICENSE_REQUIRED,
  BRIDGE_ERROR_MAX_CLASSES,
  BRIDGE_ERROR_NOT_FOUND,
  BRIDGE_ERROR_SCOPE_NOT_ALLOWED,
} from '@comclass/contracts';

const SessionParamsSchema = z.object({ id: z.string().uuid() });
const InviteParamsSchema = z.object({
  id: z.string().uuid(),
  inviteId: z.string().uuid(),
});
const LeaveBodySchema = z.object({ classGroupId: z.string().uuid().optional() }).optional();

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(length = 8): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let index = 0; index < length; index += 1) {
    code += INVITE_ALPHABET[bytes[index]! % INVITE_ALPHABET.length];
  }
  return code;
}

function toInvite(row: typeof sessionBridgeInvites.$inferSelect): BridgeInvite {
  return BridgeInviteSchema.parse({
    inviteId: row.id,
    inviteCode: row.inviteCode,
    allowedScope: row.allowedScope,
    maxClasses: row.maxClasses,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  });
}

function toClassGroup(row: typeof sessionClassGroups.$inferSelect): BridgeClassGroup {
  return {
    classGroupId: row.id,
    memberOrgId: row.memberOrgId,
    classLabel: row.classLabel,
    scope: row.scope,
    isCurrentLead: row.isCurrentLead,
    isOriginHost: row.roleInBridge === 'origin_host',
    micActive: false,
    speakRequested: false,
    localPracticePaused: row.localPracticePaused,
    studentsLocked: row.studentsLocked,
    connectedCount: 0,
  };
}

export function registerBridgeRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    publishExternalSignal?: ExternalSignalPublisher['publish'];
    /** ADR-026 P3 S3：platform 模式（已設 BRIDGE_PLATFORM_URL）時為決策權威；null＝完全現行本地路徑。 */
    bridgePlatform?: BridgePlatformClient | null;
  },
) {
  // platform 模式控制面不可達＝fail-closed 503（安全決策不可假放行）。
  const bridgeUnavailable = () =>
    new AppError('SERVICE_UNAVAILABLE', '聯網控制面服務暫時不可用，請稍後再試', 503);
  app.post(
    '/api/v1/sessions/:id/bridge/invites',
    { schema: { body: CreateBridgeInviteSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
      const body = request.body as CreateBridgeInviteInput;

      const checked = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          if (session.status === 'ended') throw new AppError('CONFLICT', '課堂已結束，無法建立聯網邀請', 409);
          if (
            session.leadTeacherId !== auth.sub &&
            auth.role !== 'org_admin' &&
            auth.role !== 'super_admin'
          ) {
            throw new AppError('FORBIDDEN', '僅主講教師可建立聯網邀請', 403);
          }
          return { session, expiresAt: body.expiresAt ? new Date(body.expiresAt) : null };
        },
      );
      const expiresAt = checked.expiresAt ?? new Date(Date.now() + body.expiresInMinutes * 60 * 1000);
      if (expiresAt.getTime() <= Date.now()) {
        throw new AppError('VALIDATION_ERROR', '邀請碼到期時間必須在未來', 400);
      }
      const session = checked.session;

      // ADR-026 P3 S3 platform 模式：授權（主講／課堂狀態）留在 CE，邀請生命週期由平台裁決。
      if (deps.bridgePlatform) {
        // 契約以整數分鐘為單位：ceil 換算並 clamp 至 1..1440（誤差至多 1 分鐘內）；
        // wire 未採秒級 expiresAt（與計畫草稿一致，語義以此為準）。
        const expiresInMinutes = Math.max(
          1,
          Math.min(1440, Math.ceil((expiresAt.getTime() - Date.now()) / 60_000)),
        );
        const result = await deps.bridgePlatform.createClassInvite({
          orgId: session.orgId,
          sessionId: session.id,
          actorUserId: auth.sub,
          allowedScope: body.allowedScope,
          maxClasses: body.maxClasses,
          expiresInMinutes,
        });
        if (!result.ok) throw bridgeUnavailable();
        const permit = result.data;
        let inserted: typeof sessionBridgeInvites.$inferSelect;
        try {
          inserted = await withTenantContext(
            deps.db,
            { orgId: auth.orgId, userId: auth.sub },
            async (tx) => {
              const rows = await tx
                .insert(sessionBridgeInvites)
                .values({
                  id: permit.inviteId,
                  orgId: auth.orgId,
                  sessionId: session.id,
                  inviteCode: permit.inviteCode,
                  allowedScope: body.allowedScope,
                  maxClasses: body.maxClasses,
                  createdBy: auth.sub,
                  expiresAt: new Date(permit.expiresAt),
                })
                .returning();
              return rows[0]!;
            },
          );
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new AppError('INTERNAL_ERROR', '無法產生唯一邀請碼', 500);
          }
          throw error;
        }
        return reply.status(201).send(
          CreateBridgeInviteResponseSchema.parse({
            invite: toInvite(inserted),
            sessionId: session.id,
          }),
        );
      }

      const invite = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          for (let attempt = 0; attempt < 8; attempt += 1) {
            try {
              const inserted = await tx
                .insert(sessionBridgeInvites)
                .values({
                  id: randomUUID(),
                  orgId: auth.orgId,
                  sessionId: session.id,
                  inviteCode: generateInviteCode(),
                  allowedScope: body.allowedScope,
                  maxClasses: body.maxClasses,
                  createdBy: auth.sub,
                  expiresAt,
                })
                .returning();
              return inserted[0]!;
            } catch (error) {
              if (isUniqueViolation(error) && attempt < 7) continue;
              throw error;
            }
          }
          throw new AppError('INTERNAL_ERROR', '無法產生唯一邀請碼', 500);
        },
      );

      return reply.status(201).send(
        CreateBridgeInviteResponseSchema.parse({
          invite: toInvite(invite),
          sessionId: params.data.id,
        }),
      );
    },
  );

  app.get('/api/v1/sessions/:id/bridge', async (request, reply) => {
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
    });
    requireTeacher(auth);
    const isSessionScoped = Boolean(auth.nodeRole);
    const isLeadToken = auth.nodeRole === 'lead';
    const isCoTeacherToken = auth.nodeRole === 'co_teacher';
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) {
          if (!isSessionScoped) {
            throw new AppError('FORBIDDEN', '您無權查看此聯網狀態', 403);
          }
          throw new AppError('NOT_FOUND', '找不到課堂', 404);
        }
        const isOrgAdmin = auth.role === 'org_admin' || auth.role === 'super_admin';
        const canManageHost = isOrgAdmin || session.leadTeacherId === auth.sub;
        if (!isSessionScoped && !canManageHost) {
          throw new AppError('FORBIDDEN', '僅本場主講教師或校管理員可查看聯網狀態', 403);
        }
        if (isCoTeacherToken && !auth.classGroupId) {
          throw new AppError('FORBIDDEN', '聯網憑證缺少班級資訊', 403);
        }
        const groupRows = await tx
          .select()
          .from(sessionClassGroups)
          .where(
            and(
              eq(sessionClassGroups.sessionId, params.data.id),
              isNull(sessionClassGroups.leftAt),
            ),
          );
        if (isCoTeacherToken) {
          const ownGroup = groupRows.find((row) => row.id === auth.classGroupId);
          if (!ownGroup) {
            throw new AppError('FORBIDDEN', '您不屬於此聯網班級', 403);
          }
        }
        const inviteRows = await tx
          .select()
          .from(sessionBridgeInvites)
          .where(
            and(
              eq(sessionBridgeInvites.sessionId, params.data.id),
              isNull(sessionBridgeInvites.revokedAt),
            ),
          );
        const canSeeInvites = isLeadToken || (!isCoTeacherToken && canManageHost);
        const now = Date.now();
        return {
          sessionId: params.data.id,
          bridgeActive: groupRows.length > 1,
          leadClassGroupId:
            groupRows.find((row) => row.isCurrentLead)?.id ??
            groupRows.find((row) => row.roleInBridge === 'origin_host')?.id ??
            null,
          activeSpeakerClassGroupId: null as string | null,
          classGroups: groupRows.map(toClassGroup),
          invites: canSeeInvites
            ? inviteRows
                .filter((row) => row.expiresAt.getTime() > now)
                .map(toInvite)
            : [],
        };
      },
    );
    return reply.send(BridgeStateResponseSchema.parse(result));
  });

  app.post('/api/v1/sessions/bridge/join', { schema: { body: JoinBridgeSchema } }, async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const body = request.body as JoinBridgeInput;

    // ADR-026 P3 S3 platform 模式：邀請查驗／scope／N≤6／重複班級由平台裁決；
    // classLabel 不送出（個資最小化），以 sha256 memberClassKey 判等。
    if (deps.bridgePlatform) {
      const memberInfo = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const userRows = await tx
            .select({ displayName: users.displayName })
            .from(users)
            .where(eq(users.id, auth.sub));
          const orgRows = await tx
            .select({ name: organizations.name })
            .from(organizations)
            .where(eq(organizations.id, auth.orgId));
          return {
            displayName: userRows[0]?.displayName ?? '協同教師',
            orgName: orgRows[0]?.name ?? '協同學校',
          };
        },
      );
      const classLabel = body.classLabel ?? `${memberInfo.orgName} 協同班級`;
      let resolvedCourseId: string | null = null;
      if (body.courseId) {
        const requestedCourseId = body.courseId;
        const courseAllowed = await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) => {
            const courseRows = await tx.select().from(courses).where(eq(courses.id, requestedCourseId));
            const course = courseRows[0];
            if (!course || course.orgId !== auth.orgId) return false;
            if (
              auth.role === 'org_admin' ||
              auth.role === 'super_admin' ||
              course.createdBy === auth.sub
            ) {
              return true;
            }
            const enrollmentRows = await tx
              .select({ courseRole: courseEnrollments.courseRole })
              .from(courseEnrollments)
              .where(
                and(
                  eq(courseEnrollments.courseId, requestedCourseId),
                  eq(courseEnrollments.userId, auth.sub),
                ),
              );
            const courseRole = enrollmentRows[0]?.courseRole;
            return courseRole === 'teacher' || courseRole === 'co_teacher';
          },
        );
        if (!courseAllowed) {
          throw new AppError('FORBIDDEN', '課程不屬於您或您無權使用', 403);
        }
        resolvedCourseId = requestedCourseId;
      }
      // 先驗本地可判定的條件：以 SECURITY DEFINER lookup（繞過 RLS，跨 org 可見）取 host org，
      // 再以 host org 上下文查 session 存在／未下課；已下課直接 409 且不消耗平台 admission。
      // lookup 查無（無效碼／模式切換前舊碼）→ 仍交平台裁決統一 404。
      const lookup = await deps.db.execute<{
        invite_id: string;
        org_id: string;
        session_id: string;
      }>(sql`SELECT invite_id, org_id, session_id FROM session_bridge_invite_lookup(${body.inviteCode})`);
      const mirrorInvite = lookup.rows[0];
      if (mirrorInvite) {
        const hostSessions = await withTenantContext(
          deps.db,
          { orgId: mirrorInvite.org_id, userId: null },
          async (tx) =>
            tx.select().from(sessions).where(eq(sessions.id, mirrorInvite.session_id)),
        );
        const hostSession = hostSessions[0];
        if (!hostSession) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        if (hostSession.status === 'ended') {
          throw new AppError('CONFLICT', '課堂已結束，無法加入聯網', 409);
        }
      }
      const admitted = await deps.bridgePlatform.admitClass({
        memberOrgId: auth.orgId,
        actorUserId: auth.sub,
        inviteCode: body.inviteCode,
        classLabel,
      });
      if (!admitted.ok) {
        const code = admitted.error.code;
        if (code === BRIDGE_ERROR_NOT_FOUND) {
          throw new AppError('NOT_FOUND', '聯網邀請碼無效', 404);
        }
        if (code === BRIDGE_ERROR_LICENSE_REQUIRED || code === BRIDGE_ERROR_SCOPE_NOT_ALLOWED) {
          throw new AppError('FORBIDDEN', admitted.error.message, 403);
        }
        if (code === BRIDGE_ERROR_MAX_CLASSES || code === BRIDGE_ERROR_DUPLICATE_CLASS) {
          throw new AppError('CONFLICT', admitted.error.message, 409);
        }
        if (admitted.error.status === 429) {
          throw new AppError('RATE_LIMITED', '嘗試次數過多，請稍後再試', 429);
        }
        throw bridgeUnavailable();
      }
      const permit = admitted.data;
      const joined = await withTenantContext(
        deps.db,
        { orgId: permit.hostOrgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, permit.sessionId));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          if (session.status === 'ended') {
            throw new AppError('CONFLICT', '課堂已結束，無法加入聯網', 409);
          }
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${permit.sessionId}, 0))`,
          );
          const activeGroups = await tx
            .select()
            .from(sessionClassGroups)
            .where(
              and(
                eq(sessionClassGroups.sessionId, permit.sessionId),
                isNull(sessionClassGroups.leftAt),
              ),
            );
          const participantId = randomUUID();
          const anonAlias = `T-${String(activeGroups.length + 1).padStart(2, '0')}`;
          await tx.insert(sessionClassGroups).values({
            id: permit.classGroupId,
            orgId: permit.hostOrgId,
            sessionId: permit.sessionId,
            memberOrgId: auth.orgId,
            courseId: resolvedCourseId,
            classLabel,
            scope: permit.scope,
            roleInBridge: permit.roleInBridge,
            isCurrentLead: false,
          });
          await tx.insert(sessionParticipants).values({
            id: participantId,
            sessionId: permit.sessionId,
            orgId: permit.hostOrgId,
            userId: auth.sub,
            displayName: memberInfo.displayName,
            anonAlias,
            nodeRole: 'co_teacher',
            classGroupId: permit.classGroupId,
            memberOrgId: auth.orgId,
            inPhysicalRoom: true,
            isGuest: false,
          });
          return { participantId, anonAlias };
        },
      );
      const wsToken = await signToken(
        {
          sub: auth.sub,
          orgId: permit.hostOrgId,
          role: auth.role,
          sessionId: permit.sessionId,
          participantId: joined.participantId,
          nodeRole: 'co_teacher',
          displayName: memberInfo.displayName,
          anonAlias: joined.anonAlias,
          inPhysicalRoom: true,
          classGroupId: permit.classGroupId,
          memberOrgId: auth.orgId,
        },
        deps.jwtSecret,
      );
      void deps.publishExternalSignal?.({
        sessionId: permit.sessionId,
        bridgeSync: true,
      }).catch(() => undefined);
      return reply.status(201).send(
        JoinBridgeResponseSchema.parse({
          sessionId: permit.sessionId,
          classGroupId: permit.classGroupId,
          participantId: joined.participantId,
          nodeRole: 'co_teacher',
          memberOrgId: auth.orgId,
          classLabel,
          scope: permit.scope,
          wsToken,
        }),
      );
    }

    const lookup = await deps.db.execute<{
      invite_id: string;
      org_id: string;
      session_id: string;
      allowed_scope: 'same_school' | 'cross_school' | 'both';
      max_classes: number;
      expires_at: string | Date;
      revoked_at: string | Date | null;
    }>(sql`SELECT * FROM session_bridge_invite_lookup(${body.inviteCode})`);
    const invite = lookup.rows[0];
    if (!invite) throw new AppError('NOT_FOUND', '聯網邀請碼無效', 404);
    if (invite.revoked_at) throw new AppError('CONFLICT', '聯網邀請碼已撤銷', 409);
    const expiresAtMs = new Date(invite.expires_at).getTime();
    if (expiresAtMs <= Date.now()) throw new AppError('CONFLICT', '聯網邀請碼已過期', 409);
    const scope = invite.org_id === auth.orgId ? 'same_school' : 'cross_school';
    if (invite.allowed_scope === 'same_school' && scope === 'cross_school') {
      throw new AppError('FORBIDDEN', '此邀請碼僅限同校班級加入', 403);
    }
    if (invite.allowed_scope === 'cross_school' && scope === 'same_school') {
      throw new AppError('FORBIDDEN', '此邀請碼僅限跨校班級加入', 403);
    }

    const memberInfo = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const userRows = await tx
          .select({ displayName: users.displayName })
          .from(users)
          .where(eq(users.id, auth.sub));
        const orgRows = await tx
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, auth.orgId));
        return {
          displayName: userRows[0]?.displayName ?? '協同教師',
          orgName: orgRows[0]?.name ?? '協同學校',
        };
      },
    );
    const classLabel = body.classLabel ?? `${memberInfo.orgName} 協同班級`;

    let resolvedCourseId: string | null = null;
    if (body.courseId) {
      const requestedCourseId = body.courseId;
      const courseAllowed = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const courseRows = await tx.select().from(courses).where(eq(courses.id, requestedCourseId));
          const course = courseRows[0];
          if (!course || course.orgId !== auth.orgId) return false;
          if (
            auth.role === 'org_admin' ||
            auth.role === 'super_admin' ||
            course.createdBy === auth.sub
          ) {
            return true;
          }
          const enrollmentRows = await tx
            .select({ courseRole: courseEnrollments.courseRole })
            .from(courseEnrollments)
            .where(
              and(
                eq(courseEnrollments.courseId, requestedCourseId),
                eq(courseEnrollments.userId, auth.sub),
              ),
            );
          const courseRole = enrollmentRows[0]?.courseRole;
          return courseRole === 'teacher' || courseRole === 'co_teacher';
        },
      );
      if (!courseAllowed) {
        throw new AppError('FORBIDDEN', '課程不屬於您或您無權使用', 403);
      }
      resolvedCourseId = requestedCourseId;
    }

    const joined = await withTenantContext(
      deps.db,
      { orgId: invite.org_id, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, invite.session_id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        if (session.status === 'ended') throw new AppError('CONFLICT', '課堂已結束，無法加入聯網', 409);
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${invite.session_id}, 0))`,
        );
        const activeGroups = await tx
          .select()
          .from(sessionClassGroups)
          .where(
            and(
              eq(sessionClassGroups.sessionId, invite.session_id),
              isNull(sessionClassGroups.leftAt),
            ),
          );
        const maxClasses = Math.min(invite.max_classes ?? 6, 6);
        if (activeGroups.length >= maxClasses) {
          throw new AppError('CONFLICT', '聯網班級已達上限', 409);
        }
        const duplicate = activeGroups.find(
          (group) => group.memberOrgId === auth.orgId && group.classLabel === classLabel,
        );
        if (duplicate) throw new AppError('CONFLICT', '此班級已加入聯網', 409);

        const classGroupId = randomUUID();
        const participantId = randomUUID();
        const anonAlias = `T-${String(activeGroups.length + 1).padStart(2, '0')}`;
        await tx.insert(sessionClassGroups).values({
          id: classGroupId,
          orgId: invite.org_id,
          sessionId: invite.session_id,
          memberOrgId: auth.orgId,
          courseId: resolvedCourseId,
          classLabel,
          scope,
          roleInBridge: 'co_class',
          isCurrentLead: false,
        });
        await tx.insert(sessionParticipants).values({
          id: participantId,
          sessionId: invite.session_id,
          orgId: invite.org_id,
          userId: auth.sub,
          displayName: memberInfo.displayName,
          anonAlias,
          nodeRole: 'co_teacher',
          classGroupId,
          memberOrgId: auth.orgId,
          inPhysicalRoom: true,
          isGuest: false,
        });
        return { classGroupId, participantId, anonAlias };
      },
    );

    const wsToken = await signToken(
      {
        sub: auth.sub,
        orgId: invite.org_id,
        role: auth.role,
        sessionId: invite.session_id,
        participantId: joined.participantId,
        nodeRole: 'co_teacher',
        displayName: memberInfo.displayName,
        anonAlias: joined.anonAlias,
        inPhysicalRoom: true,
        classGroupId: joined.classGroupId,
        memberOrgId: auth.orgId,
      },
      deps.jwtSecret,
    );
    void deps.publishExternalSignal?.({
      sessionId: invite.session_id,
      bridgeSync: true,
    }).catch(() => undefined);
    return reply.status(201).send(
      JoinBridgeResponseSchema.parse({
        sessionId: invite.session_id,
        classGroupId: joined.classGroupId,
        participantId: joined.participantId,
        nodeRole: 'co_teacher',
        memberOrgId: auth.orgId,
        classLabel,
        scope,
        wsToken,
      }),
    );
  });

  app.post('/api/v1/sessions/:id/bridge/leave', async (request, reply) => {
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '課堂 ID 格式錯誤', 400);
    const body = LeaveBodySchema.safeParse(request.body ?? {});
    if (!body.success) throw new AppError('VALIDATION_ERROR', '離開聯網參數錯誤', 400);
    const auth = await requireSessionAuth(request, deps.jwtSecret, params.data.id, {
      allowUserToken: true,
    });
    requireTeacher(auth);
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${params.data.id}, 0))`,
        );
        const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) {
          if (!auth.nodeRole) {
            throw new AppError('FORBIDDEN', '您無權操作此聯網', 403);
          }
          throw new AppError('NOT_FOUND', '找不到課堂', 404);
        }
        const activeGroups = await tx
          .select()
          .from(sessionClassGroups)
          .where(
            and(
              eq(sessionClassGroups.sessionId, params.data.id),
              isNull(sessionClassGroups.leftAt),
            ),
          );
        if (activeGroups.length === 0) throw new AppError('NOT_FOUND', '此課堂尚未聯網', 404);
        const requestedId = auth.classGroupId ?? body.data?.classGroupId;
        let target = requestedId
          ? activeGroups.find((group) => group.id === requestedId)
          : undefined;
        if (!target && auth.nodeRole === 'co_teacher' && auth.memberOrgId) {
          target = activeGroups.find((group) => group.memberOrgId === auth.memberOrgId);
        }
        if (!target && auth.nodeRole === 'lead') {
          target = activeGroups.find((group) => group.roleInBridge === 'origin_host');
        }
        if (!target) {
          target = activeGroups.find((group) => group.memberOrgId === auth.orgId);
        }
        if (!target) throw new AppError('FORBIDDEN', '找不到可退出的班級群組', 403);
        if (
          auth.nodeRole === 'co_teacher' &&
          auth.classGroupId &&
          target.id !== auth.classGroupId
        ) {
          throw new AppError('FORBIDDEN', '僅能退出自己所屬班級', 403);
        }
        if (!auth.nodeRole) {
          const isOrgAdmin = auth.role === 'org_admin' || auth.role === 'super_admin';
          const isHostLead = session.leadTeacherId === auth.sub;
          if (target.roleInBridge === 'origin_host') {
            if (!isOrgAdmin && !isHostLead) {
              throw new AppError('FORBIDDEN', '僅本場主講教師或校管理員可解散聯網', 403);
            }
          } else if (!isOrgAdmin && !isHostLead) {
            const membership = await tx
              .select({ id: sessionParticipants.id })
              .from(sessionParticipants)
              .where(
                and(
                  eq(sessionParticipants.sessionId, session.id),
                  eq(sessionParticipants.userId, auth.sub),
                  eq(sessionParticipants.classGroupId, target.id),
                  eq(sessionParticipants.nodeRole, 'co_teacher'),
                ),
              );
            if (!membership[0]) {
              throw new AppError('FORBIDDEN', '僅本場主講教師或該班協同教師可退出聯網', 403);
            }
          }
        }
        const leftAt = new Date();
        if (target.roleInBridge === 'origin_host') {
          // 先清掉其他班級的主講旗標，再設 origin_host 為 true，避免撞 uq_bridge_single_lead。
          for (const group of activeGroups) {
            if (group.id === target.id) continue;
            await tx
              .update(sessionClassGroups)
              .set({
                isCurrentLead: false,
                ...(group.roleInBridge === 'co_class' ? { leftAt } : {}),
              })
              .where(eq(sessionClassGroups.id, group.id));
          }
          await tx
            .update(sessionClassGroups)
            .set({ isCurrentLead: true })
            .where(eq(sessionClassGroups.id, target.id));
        } else {
          await tx
            .update(sessionClassGroups)
            .set({ leftAt, isCurrentLead: false })
            .where(eq(sessionClassGroups.id, target.id));
          const remaining = activeGroups.filter((group) => group.id !== target.id);
          const origin = remaining.find((group) => group.roleInBridge === 'origin_host');
          if (target.isCurrentLead && origin) {
            await tx
              .update(sessionClassGroups)
              .set({ isCurrentLead: true })
              .where(eq(sessionClassGroups.id, origin.id));
          }
        }
        const remainingRows = await tx
          .select()
          .from(sessionClassGroups)
          .where(
            and(
              eq(sessionClassGroups.sessionId, params.data.id),
              isNull(sessionClassGroups.leftAt),
            ),
          );
        return {
          classGroupId: target.id,
          leftAt: leftAt.toISOString(),
          bridgeActive: remainingRows.length > 1,
        };
      },
    );
    void deps.publishExternalSignal?.({
      sessionId: params.data.id,
      bridgeSync: true,
    }).catch(() => undefined);
    return reply.send(
      LeaveBridgeResponseSchema.parse({
        sessionId: params.data.id,
        ...result,
      }),
    );
  });

  app.delete('/api/v1/sessions/:id/bridge/invites/:inviteId', async (request, reply) => {
    const params = InviteParamsSchema.safeParse(request.params);
    if (!params.success) throw new AppError('VALIDATION_ERROR', '邀請碼參數錯誤', 400);
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const existing = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        if (
          session.leadTeacherId !== auth.sub &&
          auth.role !== 'org_admin' &&
          auth.role !== 'super_admin'
        ) {
          throw new AppError('FORBIDDEN', '僅主講教師可撤銷聯網邀請', 403);
        }
        const rows = await tx
          .select()
          .from(sessionBridgeInvites)
          .where(
            and(
              eq(sessionBridgeInvites.id, params.data.inviteId),
              eq(sessionBridgeInvites.sessionId, params.data.id),
            ),
          );
        const invite = rows[0];
        if (!invite) throw new AppError('NOT_FOUND', '找不到聯網邀請碼', 404);
        return invite;
      },
    );
    // ADR-026 P3 S3 platform 模式：撤銷由平台裁決；平台「找不到」＝切換前本地舊邀請 → 冪等同步 mirror。
    if (deps.bridgePlatform) {
      // 已撤銷：直接回既有值，不覆寫 revokedAt（與平台冪等語義一致）。
      if (existing.revokedAt) return reply.send(toInvite(existing));
      const result = await deps.bridgePlatform.revokeClassInvite({
        inviteId: existing.id,
        sessionId: existing.sessionId,
        actorUserId: auth.sub,
      });
      if (!result.ok && result.error.code !== BRIDGE_ERROR_NOT_FOUND) throw bridgeUnavailable();
      const revokedAt = result.ok ? new Date(result.data.revokedAt) : new Date();
      const rows = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) =>
          tx
            .update(sessionBridgeInvites)
            .set({ revokedAt })
            .where(eq(sessionBridgeInvites.id, existing.id))
            .returning(),
      );
      return reply.send(toInvite(rows[0] ?? { ...existing, revokedAt }));
    }
    const revoked = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        if (
          session.leadTeacherId !== auth.sub &&
          auth.role !== 'org_admin' &&
          auth.role !== 'super_admin'
        ) {
          throw new AppError('FORBIDDEN', '僅主講教師可撤銷聯網邀請', 403);
        }
        const rows = await tx
          .update(sessionBridgeInvites)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sessionBridgeInvites.id, params.data.inviteId),
              eq(sessionBridgeInvites.sessionId, params.data.id),
            ),
          )
          .returning();
        if (!rows[0]) throw new AppError('NOT_FOUND', '找不到聯網邀請碼', 404);
        return rows[0];
      },
    );
    return reply.send(toInvite(revoked));
  });
}
