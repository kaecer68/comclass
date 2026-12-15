import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, ilike, inArray, lt, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  COMMUNITY_ATTACHMENT_LIMITS,
  COMMUNITY_WS_TOKEN_SCOPE,
  CommunityAttachmentDownloadResponseSchema,
  CommunityAttachmentMetadataResponseSchema,
  CommunityAttachmentUploadResponseSchema,
  CommunityContactsResponseSchema,
  CommunityFilesResponseSchema,
  CommunityGroupDetailSchema,
  CommunityGroupListResponseSchema,
  CommunityGroupPrefSchema,
  CommunityMessageSchema,
  CommunityMessagesResponseSchema,
  CommunityPinResponseSchema,
  CommunityPinSchema,
  CommunityStartClassResponseSchema,
  CommunityWsTokenResponseSchema,
  CreateCommunityAnnouncementSchema,
  CreateCommunityAttachmentSchema,
  CreateCommunityGroupSchema,
  CreateCommunityMessageSchema,
  CreateCommunityPinSchema,
  EditCommunityMessageSchema,
  UpdateCommunityGroupSchema,
  UpdateCommunityPrefsSchema,
  validateCommunityAttachmentInput,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateCommunityAnnouncementInput,
  CreateCommunityAttachmentInput,
  CreateCommunityGroupInput,
  CreateCommunityMessageInput,
  CreateCommunityPinInput,
  EditCommunityMessageInput,
  UpdateCommunityGroupInput,
  UpdateCommunityPrefsInput,
} from '@comclass/contracts';
import {
  communityAttachments,
  communityGroupMembers,
  communityGroupUserPrefs,
  communityGroups,
  communityMessages,
  communityPins,
  courseEnrollments,
  courses,
  ensureCommunityGroupForSession,
  ensureCourseCommunityGroupForUserEnrollments,
  insertCommunityMessage,
  lessons,
  sessionParticipants,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import { signToken } from '../auth/jwt.js';
import type { AuthClaims } from '../auth/jwt.js';
import { generateJoinCode, generatePairingCode } from '../sessions/codes.js';
import type { MediaService } from '../media/service.js';
import { readEffectiveModuleFlags } from '../m7-8/flags.js';
import type { CommunityRouteDeps } from './service.js';
import {
  assertCanPost,
  assertGroupWritable,
  buildAttachmentDto,
  buildGroupDetail,
  buildGroupDto,
  isCommunityOrgAdmin,
  loadMessageDto,
  loadMessageDtos,
  loadPins,
  loadUsersMap,
  publishCommunityEvent,
  resolveGroupAccess,
  writeCommunityAudit,
} from './service.js';

const PAIRING_TTL_MS = 10 * 60 * 1000;

const ParamsSchema = z.object({ id: z.string().uuid() });
const AttachmentParamsSchema = z.object({
  id: z.string().uuid(),
  attachmentId: z.string().uuid(),
});
const MessageParamsSchema = z.object({ id: z.string().uuid() });
const PinParamsSchema = z.object({
  id: z.string().uuid(),
  pinId: z.string().uuid(),
});
const PaginationQuerySchema = z.object({
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});
const ContactsQuerySchema = z.object({ q: z.string().trim().max(80).optional() });

function requireMedia(media: MediaService | undefined): MediaService {
  if (!media) throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
  return media;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

async function isSessionCourseTeacher(
  tx: Parameters<Parameters<typeof withTenantContext>[2]>[0],
  auth: AuthClaims,
  session: { leadTeacherId: string; courseId: string | null },
): Promise<boolean> {
  if (isCommunityOrgAdmin(auth) || session.leadTeacherId === auth.sub) return true;
  if (!session.courseId) return false;
  const courseRows = await tx
    .select({ createdBy: courses.createdBy })
    .from(courses)
    .where(eq(courses.id, session.courseId));
  if (courseRows[0]?.createdBy === auth.sub) return true;
  const enrollmentRows = await tx
    .select({ courseRole: courseEnrollments.courseRole })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, session.courseId),
        eq(courseEnrollments.userId, auth.sub),
      ),
    );
  return enrollmentRows[0]?.courseRole === 'teacher' || enrollmentRows[0]?.courseRole === 'co_teacher';
}

export function registerCommunityRoutes(app: FastifyInstance, deps: CommunityRouteDeps) {
  app.get('/api/v1/community/groups', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await ensureCourseCommunityGroupForUserEnrollments(tx, {
          orgId: auth.orgId,
          userId: auth.sub,
        });
        const orgFlags = await readEffectiveModuleFlags(tx, auth.orgId);
        const memberships = await tx
          .select()
          .from(communityGroupMembers)
          .where(eq(communityGroupMembers.userId, auth.sub));
        if (memberships.length === 0) {
          return { enabled: orgFlags.learning_community, groups: [] };
        }
        const groupRows = await tx
          .select()
          .from(communityGroups)
          .where(
            and(
              eq(communityGroups.orgId, auth.orgId),
              inArray(
                communityGroups.id,
                memberships.map((member) => member.groupId),
              ),
            ),
          );
        const groupMap = new Map(groupRows.map((row) => [row.id, row]));
        const prefRows = await tx
          .select()
          .from(communityGroupUserPrefs)
          .where(eq(communityGroupUserPrefs.userId, auth.sub));
        const prefMap = new Map(prefRows.map((row) => [row.groupId, row]));
        const groups = [];
        for (const member of memberships) {
          const group = groupMap.get(member.groupId);
          if (!group) continue;
          const flags = await readEffectiveModuleFlags(tx, auth.orgId, group.courseId);
          if (!flags.learning_community) continue;
          groups.push(
            await buildGroupDto(tx, auth, group, member, prefMap.get(group.id) ?? null),
          );
        }
        groups.sort(
          (left, right) =>
            left.prefs.sortOrder - right.prefs.sortOrder ||
            (right.lastMessage?.createdAt ?? '').localeCompare(
              left.lastMessage?.createdAt ?? '',
            ),
        );
        return {
          enabled: orgFlags.learning_community || groups.length > 0,
          groups,
        };
      },
    );
    return reply.send(CommunityGroupListResponseSchema.parse(result));
  });

  app.post(
    '/api/v1/community/groups',
    { schema: { body: CreateCommunityGroupSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const body = request.body as CreateCommunityGroupInput;
      const detail = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          if (body.sessionId) {
            requireTeacher(auth);
            const sessionRows = await tx
              .select()
              .from(sessions)
              .where(eq(sessions.id, body.sessionId));
            const session = sessionRows[0];
            if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
            if (!(await isSessionCourseTeacher(tx, auth, session))) {
              throw new AppError('FORBIDDEN', '僅授課教師可建立課堂交流群組', 403);
            }
            let group = await ensureCommunityGroupForSession(tx, {
              orgId: auth.orgId,
              sessionId: session.id,
              name: body.name,
              createdBy: auth.sub,
            });
            if (!group) throw new AppError('INTERNAL_ERROR', '建立群組失敗', 500);
            if (body.autoCloseAt !== undefined) {
              const updatedRows = await tx
                .update(communityGroups)
                .set({
                  autoCloseAt: body.autoCloseAt ? new Date(body.autoCloseAt) : null,
                  updatedAt: new Date(),
                })
                .where(eq(communityGroups.id, group.id))
                .returning();
              group = updatedRows[0] ?? group;
            }
            const member = await getMemberOrThrow(tx, group.id, auth.sub);
            await writeCommunityAudit(tx, auth, 'community.group.created', 'community_group', group.id, {
              source: 'session',
              sessionId: session.id,
            });
            return buildGroupDetail(tx, auth, group, member);
          }

          const requestedMemberIds = [
            ...new Set((body.memberIds ?? []).filter((id) => id !== auth.sub)),
          ];

          if (auth.role === 'student') {
            if (!body.courseId) {
              throw new AppError('VALIDATION_ERROR', '學生發起討論需指定班級', 400);
            }
            if (requestedMemberIds.length === 0) {
              throw new AppError('VALIDATION_ERROR', '請選擇同班同學', 400);
            }
            const courseRows = await tx
              .select()
              .from(courses)
              .where(eq(courses.id, body.courseId));
            const course = courseRows[0];
            if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
            const flags = await readEffectiveModuleFlags(tx, auth.orgId, course.id);
            if (!flags.student_group_start) {
              throw new AppError('FORBIDDEN', '學校尚未開放學生發起同學討論', 403);
            }
            const enrollmentRows = await tx
              .select()
              .from(courseEnrollments)
              .where(eq(courseEnrollments.courseId, course.id));
            const studentIds = new Set(
              enrollmentRows
                .filter((row) => row.courseRole === 'student')
                .map((row) => row.userId),
            );
            if (!studentIds.has(auth.sub)) {
              throw new AppError('FORBIDDEN', '您不是這個班級的學生', 403);
            }
            for (const memberId of requestedMemberIds) {
              if (!studentIds.has(memberId)) {
                throw new AppError('VALIDATION_ERROR', '僅可邀請同班同學', 400);
              }
            }
            const teacherIds = new Set<string>([course.createdBy]);
            for (const enrollment of enrollmentRows) {
              if (enrollment.courseRole !== 'student') teacherIds.add(enrollment.userId);
            }
            const inserted = await tx
              .insert(communityGroups)
              .values({
                orgId: auth.orgId,
                kind: 'class',
                name: body.name?.trim() || `${course.name} 討論群組`,
                autoCloseAt: body.autoCloseAt ? new Date(body.autoCloseAt) : null,
                createdBy: auth.sub,
              })
              .returning();
            const group = inserted[0]!;
            const memberRows = [
              { userId: auth.sub, memberRole: 'student' as const },
              ...requestedMemberIds.map((userId) => ({
                userId,
                memberRole: 'student' as const,
              })),
              ...[...teacherIds].map((userId) => ({
                userId,
                memberRole: 'teacher' as const,
              })),
            ];
            const deduped = new Map<string, 'teacher' | 'student'>();
            for (const row of memberRows) deduped.set(row.userId, row.memberRole);
            await tx
              .insert(communityGroupMembers)
              .values(
                [...deduped.entries()].map(([userId, memberRole]) => ({
                  orgId: auth.orgId,
                  groupId: group.id,
                  userId,
                  memberRole,
                })),
              )
              .onConflictDoNothing();
            await writeCommunityAudit(tx, auth, 'community.group.created', 'community_group', group.id, {
              source: 'student',
              courseId: course.id,
              memberCount: deduped.size,
            });
            const member = await getMemberOrThrow(tx, group.id, auth.sub);
            return buildGroupDetail(tx, auth, group, member);
          }

          requireTeacher(auth);
          if (requestedMemberIds.length === 0) {
            throw new AppError('VALIDATION_ERROR', '請選擇要加入群組的成員', 400);
          }
          const userRows = await tx
            .select()
            .from(users)
            .where(
              and(eq(users.orgId, auth.orgId), inArray(users.id, requestedMemberIds)),
            );
          if (userRows.length !== requestedMemberIds.length) {
            throw new AppError('VALIDATION_ERROR', '部分成員不存在', 400);
          }
          for (const user of userRows) {
            if (!['teacher', 'student', 'org_admin'].includes(user.role)) {
              throw new AppError('VALIDATION_ERROR', '僅可加入教師或學生', 400);
            }
          }
          const inserted = await tx
            .insert(communityGroups)
            .values({
              orgId: auth.orgId,
              kind: body.kind ?? 'custom',
              name: body.name?.trim() || '交流群組',
              autoCloseAt: body.autoCloseAt ? new Date(body.autoCloseAt) : null,
              createdBy: auth.sub,
            })
            .returning();
          const group = inserted[0]!;
          const memberRows = new Map<string, 'teacher' | 'student'>([[auth.sub, 'teacher']]);
          for (const user of userRows) {
            memberRows.set(user.id, user.role === 'student' ? 'student' : 'teacher');
          }
          await tx
            .insert(communityGroupMembers)
            .values(
              [...memberRows.entries()].map(([userId, memberRole]) => ({
                orgId: auth.orgId,
                groupId: group.id,
                userId,
                memberRole,
              })),
            )
            .onConflictDoNothing();
          await writeCommunityAudit(tx, auth, 'community.group.created', 'community_group', group.id, {
            source: 'contacts',
            memberCount: memberRows.size,
          });
          const member = await getMemberOrThrow(tx, group.id, auth.sub);
          return buildGroupDetail(tx, auth, group, member);
        },
      );
      return reply.status(201).send(CommunityGroupDetailSchema.parse(detail));
    },
  );

  app.get('/api/v1/community/groups/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
    }
    const detail = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const access = await resolveGroupAccess(tx, auth, params.data.id);
        const prefRows = await tx
          .select()
          .from(communityGroupUserPrefs)
          .where(
            and(
              eq(communityGroupUserPrefs.groupId, access.group.id),
              eq(communityGroupUserPrefs.userId, auth.sub),
            ),
          );
        return buildGroupDetail(
          tx,
          auth,
          access.group,
          access.member,
          prefRows[0] ?? null,
        );
      },
    );
    return reply.send(CommunityGroupDetailSchema.parse(detail));
  });

  app.patch(
    '/api/v1/community/groups/:id',
    { schema: { body: UpdateCommunityGroupSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
      }
      const body = request.body as UpdateCommunityGroupInput;
      const detail = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const access = await resolveGroupAccess(tx, auth, params.data.id);
          if (!access.isTeacher) {
            throw new AppError('FORBIDDEN', '僅教師可調整群組設定', 403);
          }
          const rows = await tx
            .update(communityGroups)
            .set({
              name: body.name ?? access.group.name,
              autoCloseAt:
                body.autoCloseAt === undefined
                  ? access.group.autoCloseAt
                  : body.autoCloseAt === null
                    ? null
                    : new Date(body.autoCloseAt),
              mode: body.mode ?? access.group.mode,
              updatedAt: new Date(),
            })
            .where(eq(communityGroups.id, access.group.id))
            .returning();
          const updated = rows[0]!;
          await writeCommunityAudit(tx, auth, 'community.group.updated', 'community_group', updated.id, {
            autoCloseAt: body.autoCloseAt ?? undefined,
            mode: body.mode ?? undefined,
          });
          const prefRows = await tx
            .select()
            .from(communityGroupUserPrefs)
            .where(
              and(
                eq(communityGroupUserPrefs.groupId, updated.id),
                eq(communityGroupUserPrefs.userId, auth.sub),
              ),
            );
          const groupDto = await buildGroupDto(tx, auth, updated, access.member, prefRows[0] ?? null);
          const detailDto = await buildGroupDetail(tx, auth, updated, access.member, prefRows[0] ?? null);
          return { detailDto, groupDto };
        },
      );
      publishCommunityEvent(deps, detail.groupDto.id, {
        type: 'community.group.updated',
        group: detail.groupDto,
      });
      return reply.send(CommunityGroupDetailSchema.parse(detail.detailDto));
    },
  );

  app.post('/api/v1/community/groups/:id/ws-token', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
    }
    const groupId = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const access = await resolveGroupAccess(tx, auth, params.data.id);
        return access.group.id;
      },
    );
    const wsToken = await signToken(
      {
        sub: auth.sub,
        orgId: auth.orgId,
        role: auth.role,
        scope: COMMUNITY_WS_TOKEN_SCOPE,
        groupId,
      },
      deps.jwtSecret,
      '10m',
    );
    return reply.send(
      CommunityWsTokenResponseSchema.parse({
        wsToken,
        expiresInSeconds: COMMUNITY_ATTACHMENT_LIMITS.wsTokenTtlSeconds,
      }),
    );
  });

  app.get('/api/v1/community/groups/:id/messages', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
    }
    const query = PaginationQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '訊息查詢參數錯誤', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await resolveGroupAccess(tx, auth, params.data.id);
        const conditions = [eq(communityMessages.groupId, params.data.id)];
        if (query.data.before) {
          conditions.push(lt(communityMessages.createdAt, new Date(query.data.before)));
        }
        const rows = await tx
          .select()
          .from(communityMessages)
          .where(and(...conditions))
          .orderBy(desc(communityMessages.createdAt))
          .limit(query.data.limit + 1);
        const hasMore = rows.length > query.data.limit;
        const page = rows.slice(0, query.data.limit).reverse();
        const messages = await loadMessageDtos(tx, params.data.id, page);
        return { messages, hasMore };
      },
    );
    return reply.send(CommunityMessagesResponseSchema.parse(result));
  });

  app.post(
    '/api/v1/community/groups/:id/messages',
    { schema: { body: CreateCommunityMessageSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
      }
      const body = request.body as CreateCommunityMessageInput;
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const access = await resolveGroupAccess(tx, auth, params.data.id);
          assertCanPost(access.group, access.isTeacher);
          const attachmentIds = [...new Set(body.attachmentIds ?? [])];
          let attachmentRows: Array<typeof communityAttachments.$inferSelect> = [];
          if (attachmentIds.length > 0) {
            attachmentRows = await tx
              .select()
              .from(communityAttachments)
              .where(
                and(
                  eq(communityAttachments.groupId, access.group.id),
                  inArray(communityAttachments.id, attachmentIds),
                ),
              );
            if (attachmentRows.length !== attachmentIds.length) {
              throw new AppError('VALIDATION_ERROR', '部分附件不存在', 400);
            }
            for (const attachment of attachmentRows) {
              if (attachment.uploaderUserId !== auth.sub) {
                throw new AppError('FORBIDDEN', '不可引用他人的附件', 403);
              }
              if (attachment.messageId !== null) {
                throw new AppError('CONFLICT', '附件已綁定其他訊息', 409);
              }
              if (attachment.status === 'failed') {
                throw new AppError('CONFLICT', '附件掃描失敗，不可發送', 409);
              }
              if (attachment.status === 'deleted' || attachment.status === 'quarantined') {
                throw new AppError('CONFLICT', '附件狀態不可使用', 409);
              }
            }
          }
          const content =
            body.content?.trim() || (attachmentIds.length > 0 ? '（附件）' : '');
          if (!content) {
            throw new AppError('VALIDATION_ERROR', '訊息需有文字內容或附件', 400);
          }
          const inserted = await insertCommunityMessage(tx, {
            orgId: auth.orgId,
            groupId: access.group.id,
            senderUserId: auth.sub,
            kind: 'message',
            content,
            clientMutationId: body.clientMutationId,
          });
          if (inserted.created) {
            if (attachmentIds.length > 0) {
              await tx
                .update(communityAttachments)
                .set({ messageId: inserted.message.id, updatedAt: new Date() })
                .where(
                  and(
                    eq(communityAttachments.groupId, access.group.id),
                    inArray(communityAttachments.id, attachmentIds),
                  ),
                );
            }
            await tx
              .update(communityGroups)
              .set({ updatedAt: new Date() })
              .where(eq(communityGroups.id, access.group.id));
          }
          const message = await loadMessageDto(tx, inserted.message);
          return { message, created: inserted.created };
        },
      );
      if (result.created) {
        publishCommunityEvent(deps, params.data.id, {
          type: 'community.message.created',
          message: result.message,
        });
      }
      return reply
        .status(result.created ? 201 : 200)
        .send(CommunityMessageSchema.parse(result.message));
    },
  );

  app.patch(
    '/api/v1/community/messages/:id',
    { schema: { body: EditCommunityMessageSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = MessageParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '訊息 ID 格式錯誤', request.id));
      }
      const body = request.body as EditCommunityMessageInput;
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const messageRows = await tx
            .select()
            .from(communityMessages)
            .where(eq(communityMessages.id, params.data.id));
          const existing = messageRows[0];
          if (!existing) throw new AppError('NOT_FOUND', '找不到訊息', 404);
          const access = await resolveGroupAccess(tx, auth, existing.groupId);
          assertGroupWritable(access.group);
          if (existing.senderUserId !== auth.sub) {
            throw new AppError('FORBIDDEN', '僅訊息作者可編輯', 403);
          }
          if (existing.deletedAt) {
            throw new AppError('CONFLICT', '已撤回的訊息不可編輯', 409);
          }
          const rows = await tx
            .update(communityMessages)
            .set({ content: body.content, editedAt: new Date() })
            .where(eq(communityMessages.id, existing.id))
            .returning();
          await writeCommunityAudit(tx, auth, 'community.message.edited', 'community_message', existing.id, {
            groupId: existing.groupId,
          });
          return loadMessageDto(tx, rows[0]!);
        },
      );
      publishCommunityEvent(deps, result.groupId, {
        type: 'community.message.updated',
        message: result,
      });
      return reply.send(CommunityMessageSchema.parse(result));
    },
  );

  app.delete('/api/v1/community/messages/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = MessageParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '訊息 ID 格式錯誤', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const messageRows = await tx
          .select()
          .from(communityMessages)
          .where(eq(communityMessages.id, params.data.id));
        const existing = messageRows[0];
        if (!existing) throw new AppError('NOT_FOUND', '找不到訊息', 404);
        const access = await resolveGroupAccess(tx, auth, existing.groupId);
        assertGroupWritable(access.group);
        const isOwn = existing.senderUserId === auth.sub;
        if (!isOwn && !access.isTeacher) {
          throw new AppError('FORBIDDEN', '無權刪除此訊息', 403);
        }
        if (existing.deletedAt) {
          return { id: existing.id, groupId: existing.groupId, deleted: true };
        }
        if (!access.isTeacher) {
          const age = Date.now() - existing.createdAt.getTime();
          if (age > COMMUNITY_ATTACHMENT_LIMITS.withdrawWindowMs) {
            throw new AppError('FORBIDDEN', '超過 5 分鐘的訊息不可撤回', 403);
          }
        }
        await tx
          .update(communityMessages)
          .set({ deletedAt: new Date(), deletedBy: auth.sub })
          .where(eq(communityMessages.id, existing.id));
        await writeCommunityAudit(tx, auth, 'community.message.deleted', 'community_message', existing.id, {
          groupId: existing.groupId,
          byRole: access.isTeacher ? 'teacher' : 'student',
          senderUserId: existing.senderUserId,
        });
        return { id: existing.id, groupId: existing.groupId, deleted: true };
      },
    );
    publishCommunityEvent(deps, result.groupId, {
      type: 'community.message.deleted',
      messageId: result.id,
      groupId: result.groupId,
    });
    return reply.send({ id: result.id, deleted: true });
  });

  app.post(
    '/api/v1/community/groups/:id/pins',
    { schema: { body: CreateCommunityPinSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
      }
      const body = request.body as CreateCommunityPinInput;
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const access = await resolveGroupAccess(tx, auth, params.data.id);
          assertGroupWritable(access.group);
          let targetMessageId: string | null = null;
          let targetAttachmentId: string | null = null;
          if (body.targetType === 'message') {
            const rows = await tx
              .select()
              .from(communityMessages)
              .where(
                and(
                  eq(communityMessages.id, body.targetId),
                  eq(communityMessages.groupId, access.group.id),
                ),
              );
            const message = rows[0];
            if (!message || message.deletedAt) {
              throw new AppError('NOT_FOUND', '找不到要置頂的訊息', 404);
            }
            if (!access.isTeacher) {
              if (message.senderUserId !== auth.sub || message.kind !== 'message') {
                throw new AppError('FORBIDDEN', '學生僅可置頂自己的留言', 403);
              }
            }
            targetMessageId = message.id;
          } else {
            if (!access.isTeacher) {
              throw new AppError('FORBIDDEN', '僅教師可置頂檔案', 403);
            }
            const rows = await tx
              .select()
              .from(communityAttachments)
              .where(
                and(
                  eq(communityAttachments.id, body.targetId),
                  eq(communityAttachments.groupId, access.group.id),
                ),
              );
            const attachment = rows[0];
            if (!attachment || attachment.status !== 'ready') {
              throw new AppError('NOT_FOUND', '找不到可置頂的檔案', 404);
            }
            targetAttachmentId = attachment.id;
          }
          const existingPinRows = await tx
            .select()
            .from(communityPins)
            .where(
              and(
                eq(communityPins.groupId, access.group.id),
                body.targetType === 'message'
                  ? eq(communityPins.targetMessageId, body.targetId)
                  : eq(communityPins.targetAttachmentId, body.targetId),
              ),
            );
          let pinRow = existingPinRows[0];
          if (!pinRow) {
            if (!access.isTeacher) {
              const countRows = await tx
                .select({ value: count() })
                .from(communityPins)
                .where(
                  and(
                    eq(communityPins.groupId, access.group.id),
                    eq(communityPins.pinnedByUserId, auth.sub),
                    eq(communityPins.pinnedByRole, 'student'),
                  ),
                );
              if (Number(countRows[0]?.value ?? 0) >= COMMUNITY_ATTACHMENT_LIMITS.maxPinsPerStudent) {
                throw new AppError('CONFLICT', '最多只能置頂 2 則自己的留言', 409);
              }
            }
            try {
              const inserted = await tx
                .insert(communityPins)
                .values({
                  orgId: auth.orgId,
                  groupId: access.group.id,
                  targetType: body.targetType,
                  targetMessageId,
                  targetAttachmentId,
                  pinnedByUserId: auth.sub,
                  pinnedByRole: access.isTeacher ? 'teacher' : 'student',
                })
                .returning();
              pinRow = inserted[0]!;
            } catch (error) {
              if (isUniqueViolation(error)) {
                const retry = await tx
                  .select()
                  .from(communityPins)
                  .where(
                    and(
                      eq(communityPins.groupId, access.group.id),
                      body.targetType === 'message'
                        ? eq(communityPins.targetMessageId, body.targetId)
                        : eq(communityPins.targetAttachmentId, body.targetId),
                    ),
                  );
                pinRow = retry[0];
              } else if (
                error instanceof Error &&
                error.message.includes('最多只能置頂 2 則')
              ) {
                throw new AppError('CONFLICT', '最多只能置頂 2 則自己的留言', 409);
              } else {
                throw error;
              }
            }
            if (!pinRow) throw new AppError('CONFLICT', '置頂狀態衝突，請重試', 409);
            await writeCommunityAudit(tx, auth, 'community.pin.created', 'community_pin', pinRow.id, {
              groupId: access.group.id,
              targetType: body.targetType,
              targetId: body.targetId,
            });
          }
          const userMap = await loadUsersMap(tx, [pinRow.pinnedByUserId]);
          const pin = CommunityPinSchema.parse({
            id: pinRow.id,
            groupId: pinRow.groupId,
            targetType: pinRow.targetType,
            targetMessageId: pinRow.targetMessageId,
            targetAttachmentId: pinRow.targetAttachmentId,
            pinnedByUserId: pinRow.pinnedByUserId,
            pinnedByDisplayName:
              userMap.get(pinRow.pinnedByUserId)?.displayName ?? '已移除成員',
            pinnedByRole: pinRow.pinnedByRole,
            createdAt: pinRow.createdAt.toISOString(),
          });
          return { pin, created: !existingPinRows[0] };
        },
      );
      if (result.created) {
        publishCommunityEvent(deps, params.data.id, {
          type: 'community.pin.created',
          pin: result.pin,
        });
      }
      return reply
        .status(result.created ? 201 : 200)
        .send(CommunityPinResponseSchema.parse({ pin: result.pin }));
    },
  );

  app.delete('/api/v1/community/groups/:id/pins/:pinId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = PinParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '置頂 ID 格式錯誤', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const access = await resolveGroupAccess(tx, auth, params.data.id);
        assertGroupWritable(access.group);
        const pinRows = await tx
          .select()
          .from(communityPins)
          .where(
            and(
              eq(communityPins.id, params.data.pinId),
              eq(communityPins.groupId, access.group.id),
            ),
          );
        const pin = pinRows[0];
        if (!pin) throw new AppError('NOT_FOUND', '找不到置頂', 404);
        if (!access.isTeacher && pin.pinnedByUserId !== auth.sub) {
          throw new AppError('FORBIDDEN', '僅教師可撤銷他人的置頂', 403);
        }
        await tx.delete(communityPins).where(eq(communityPins.id, pin.id));
        await writeCommunityAudit(tx, auth, 'community.pin.removed', 'community_pin', pin.id, {
          groupId: access.group.id,
          pinnedByRole: pin.pinnedByRole,
          pinnedByUserId: pin.pinnedByUserId,
        });
        let systemMessage = null;
        if (
          access.isTeacher &&
          pin.pinnedByRole === 'student' &&
          pin.pinnedByUserId !== auth.sub
        ) {
          const inserted = await insertCommunityMessage(tx, {
            orgId: auth.orgId,
            groupId: access.group.id,
            senderUserId: null,
            kind: 'system',
            content: '教師已撤銷一則學生置頂留言',
            metaJson: {
              event: 'student_pin_revoked',
              pinId: pin.id,
              targetUserId: pin.pinnedByUserId,
            },
          });
          systemMessage = await loadMessageDto(tx, inserted.message);
        }
        return { pinId: pin.id, groupId: access.group.id, systemMessage };
      },
    );
    publishCommunityEvent(deps, result.groupId, {
      type: 'community.pin.removed',
      pinId: result.pinId,
      groupId: result.groupId,
    });
    if (result.systemMessage) {
      publishCommunityEvent(deps, result.groupId, {
        type: 'community.message.created',
        message: result.systemMessage,
      });
      publishCommunityEvent(deps, result.groupId, {
        type: 'community.notification',
        groupId: result.groupId,
        kind: 'pin_revoked',
        text: '教師已撤銷一則學生置頂留言',
        createdAt: new Date().toISOString(),
      });
    }
    return reply.send({
      id: result.pinId,
      systemMessage: result.systemMessage,
    });
  });

  app.post(
    '/api/v1/community/groups/:id/attachments',
    { schema: { body: CreateCommunityAttachmentSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
      }
      const body = request.body as CreateCommunityAttachmentInput;
      const validation = validateCommunityAttachmentInput({
        mimeType: body.mimeType,
        sizeBytes: body.sizeBytes,
        kind: body.kind,
      });
      if (!validation.ok) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', validation.message, request.id));
      }
      const media = requireMedia(deps.media);
      if (!media.createCommunityUpload) {
        throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
      }
      const attachmentId = randomUUID();
      const access = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const resolved = await resolveGroupAccess(tx, auth, params.data.id);
          assertCanPost(resolved.group, resolved.isTeacher);
          return resolved;
        },
      );
      const ticket = await media.createCommunityUpload({
        orgId: auth.orgId,
        groupId: access.group.id,
        attachmentId,
        mimeType: validation.mimeType,
      });
      const attachment = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const inserted = await tx
            .insert(communityAttachments)
            .values({
              id: attachmentId,
              orgId: auth.orgId,
              groupId: access.group.id,
              uploaderUserId: auth.sub,
              kind: validation.kind,
              fileName: body.fileName,
              mimeType: validation.mimeType,
              sizeBytes: body.sizeBytes,
              durationMs: body.durationMs ?? null,
              originalKey: ticket.key,
              status: 'pending',
            })
            .returning();
          const row = inserted[0]!;
          const userMap = await loadUsersMap(tx, [auth.sub]);
          return buildAttachmentDto(
            row,
            userMap.get(auth.sub)?.displayName ?? '已移除成員',
            null,
          );
        },
      );
      return reply.status(201).send(
        CommunityAttachmentUploadResponseSchema.parse({
          attachment,
          uploadUrl: ticket.uploadUrl,
          expiresInSeconds: ticket.expiresInSeconds,
        }),
      );
    },
  );

  app.post(
    '/api/v1/community/groups/:id/attachments/:attachmentId/finalize',
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = AttachmentParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '附件 ID 格式錯誤', request.id));
      }
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const access = await resolveGroupAccess(tx, auth, params.data.id);
          assertCanPost(access.group, access.isTeacher);
          const rows = await tx
            .select()
            .from(communityAttachments)
            .where(
              and(
                eq(communityAttachments.id, params.data.attachmentId),
                eq(communityAttachments.groupId, access.group.id),
              ),
            );
          const attachment = rows[0];
          if (!attachment) throw new AppError('NOT_FOUND', '找不到附件', 404);
          if (attachment.uploaderUserId !== auth.sub && !access.isTeacher) {
            throw new AppError('FORBIDDEN', '無權處理此附件', 403);
          }
          if (attachment.status === 'pending') {
            await tx
              .update(communityAttachments)
              .set({ status: 'scanning', updatedAt: new Date() })
              .where(eq(communityAttachments.id, attachment.id));
            return { id: attachment.id, status: 'scanning' as const, enqueue: true };
          }
          if (attachment.status === 'scanning' || attachment.status === 'ready') {
            return { id: attachment.id, status: attachment.status, enqueue: false };
          }
          throw new AppError('CONFLICT', '附件狀態不可處理', 409);
        },
      );
      if (result.enqueue) {
        if (!deps.enqueueCommunityAttachment) {
          throw new AppError('INTERNAL_ERROR', '附件掃描服務未設定', 503);
        }
        await deps.enqueueCommunityAttachment({
          orgId: auth.orgId,
          attachmentId: result.id,
        });
      }
      return reply.status(202).send({ id: result.id, status: result.status });
    },
  );

  app.get('/api/v1/community/attachments/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = MessageParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '附件 ID 格式錯誤', request.id));
    }
    const loaded = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select()
          .from(communityAttachments)
          .where(eq(communityAttachments.id, params.data.id));
        const attachment = rows[0];
        if (!attachment) throw new AppError('NOT_FOUND', '找不到附件', 404);
        await resolveGroupAccess(tx, auth, attachment.groupId);
        const userMap = await loadUsersMap(tx, [attachment.uploaderUserId]);
        const pins = await loadPins(tx, attachment.groupId);
        const pin = pins.find((item) => item.targetAttachmentId === attachment.id);
        return {
          attachment,
          uploaderDisplayName: userMap.get(attachment.uploaderUserId)?.displayName ?? '已移除成員',
          pinId: pin?.id ?? null,
        };
      },
    );
    const url =
      loaded.attachment.status === 'ready' &&
      loaded.attachment.s3Key &&
      deps.media
        ? await deps.media.createDownload(loaded.attachment.s3Key)
        : null;
    return reply.send(
      CommunityAttachmentMetadataResponseSchema.parse({
        ...buildAttachmentDto(
          loaded.attachment,
          loaded.uploaderDisplayName,
          loaded.pinId,
        ),
        url,
      }),
    );
  });

  app.get('/api/v1/community/attachments/:id/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = MessageParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '附件 ID 格式錯誤', request.id));
    }
    const attachment = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const rows = await tx
          .select()
          .from(communityAttachments)
          .where(eq(communityAttachments.id, params.data.id));
        const row = rows[0];
        if (!row) throw new AppError('NOT_FOUND', '找不到附件', 404);
        await resolveGroupAccess(tx, auth, row.groupId);
        if (row.status !== 'ready' || !row.s3Key) {
          throw new AppError('NOT_FOUND', '找不到附件', 404);
        }
        return row;
      },
    );
    const media = requireMedia(deps.media);
    const url = await media.createDownload(attachment.s3Key!);
    return reply.send(
      CommunityAttachmentDownloadResponseSchema.parse({
        url,
        expiresInSeconds: 300,
      }),
    );
  });

  app.get('/api/v1/community/groups/:id/files', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
    }
    const query = PaginationQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '檔案查詢參數錯誤', request.id));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        await resolveGroupAccess(tx, auth, params.data.id);
        const conditions = [
          eq(communityAttachments.groupId, params.data.id),
          eq(communityAttachments.status, 'ready'),
        ];
        if (query.data.before) {
          conditions.push(lt(communityAttachments.createdAt, new Date(query.data.before)));
        }
        const rows = await tx
          .select()
          .from(communityAttachments)
          .where(and(...conditions))
          .orderBy(desc(communityAttachments.createdAt))
          .limit(query.data.limit + 1);
        const hasMore = rows.length > query.data.limit;
        const page = rows.slice(0, query.data.limit);
        const userMap = await loadUsersMap(
          tx,
          page.map((row) => row.uploaderUserId),
        );
        const pins = await loadPins(tx, params.data.id);
        const attachmentPins = new Map<string, string>();
        for (const pin of pins) {
          if (pin.targetAttachmentId) attachmentPins.set(pin.targetAttachmentId, pin.id);
        }
        const files = page.map((row) =>
          buildAttachmentDto(
            row,
            userMap.get(row.uploaderUserId)?.displayName ?? '已移除成員',
            attachmentPins.get(row.id) ?? null,
          ),
        );
        return { files, hasMore };
      },
    );
    return reply.send(CommunityFilesResponseSchema.parse(result));
  });

  app.patch(
    '/api/v1/community/groups/:id/prefs',
    { schema: { body: UpdateCommunityPrefsSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
      }
      const body = request.body as UpdateCommunityPrefsInput;
      const pref = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const access = await resolveGroupAccess(tx, auth, params.data.id);
          const existingRows = await tx
            .select()
            .from(communityGroupUserPrefs)
            .where(
              and(
                eq(communityGroupUserPrefs.groupId, access.group.id),
                eq(communityGroupUserPrefs.userId, auth.sub),
              ),
            );
          const existing = existingRows[0];
          let row;
          if (existing) {
            const updated = await tx
              .update(communityGroupUserPrefs)
              .set({
                sortOrder: body.sortOrder ?? existing.sortOrder,
                stickyNoteText:
                  body.stickyNoteText === undefined
                    ? existing.stickyNoteText
                    : body.stickyNoteText,
                stickyNoteColor:
                  body.stickyNoteColor === undefined
                    ? existing.stickyNoteColor
                    : body.stickyNoteColor,
                updatedAt: new Date(),
              })
              .where(eq(communityGroupUserPrefs.id, existing.id))
              .returning();
            row = updated[0]!;
          } else {
            const inserted = await tx
              .insert(communityGroupUserPrefs)
              .values({
                orgId: auth.orgId,
                groupId: access.group.id,
                userId: auth.sub,
                sortOrder: body.sortOrder ?? 0,
                stickyNoteText: body.stickyNoteText ?? null,
                stickyNoteColor: body.stickyNoteColor ?? null,
              })
              .returning();
            row = inserted[0]!;
          }
          return CommunityGroupPrefSchema.parse({
            groupId: row.groupId,
            sortOrder: row.sortOrder,
            stickyNoteText: row.stickyNoteText,
            stickyNoteColor: row.stickyNoteColor,
            updatedAt: row.updatedAt.toISOString(),
          });
        },
      );
      return reply.send(pref);
    },
  );

  app.post('/api/v1/community/groups/:id/read', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
    }
    await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const access = await resolveGroupAccess(tx, auth, params.data.id);
        await tx
          .update(communityGroupMembers)
          .set({ lastReadAt: new Date() })
          .where(eq(communityGroupMembers.id, access.member.id));
      },
    );
    return reply.send({ unreadCount: 0 });
  });

  app.get('/api/v1/community/classmates', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const parsed = z.object({ courseId: z.string().uuid() }).safeParse(request.query);
    if (!parsed.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '班級 ID 格式錯誤', request.id));
    }
    const classmates = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const courseRows = await tx
          .select()
          .from(courses)
          .where(eq(courses.id, parsed.data.courseId));
        const course = courseRows[0];
        if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
        const enrollmentRows = await tx
          .select()
          .from(courseEnrollments)
          .where(eq(courseEnrollments.courseId, course.id));
        const myEnrollment = enrollmentRows.find((row) => row.userId === auth.sub);
        const canView =
          isCommunityOrgAdmin(auth) ||
          course.createdBy === auth.sub ||
          (myEnrollment && myEnrollment.courseRole !== 'student');
        if (auth.role === 'student') {
          if (!myEnrollment || myEnrollment.courseRole !== 'student') {
            throw new AppError('FORBIDDEN', '您不是這個班級的學生', 403);
          }
          const flags = await readEffectiveModuleFlags(tx, auth.orgId, course.id);
          if (!flags.student_group_start) {
            throw new AppError('FORBIDDEN', '學校尚未開放學生發起同學討論', 403);
          }
        } else if (!canView) {
          throw new AppError('FORBIDDEN', '您不是這個班級的教師', 403);
        }
        const studentIds = enrollmentRows
          .filter((row) => row.courseRole === 'student' && row.userId !== auth.sub)
          .map((row) => row.userId);
        if (studentIds.length === 0) return [];
        const rows = await tx
          .select({ id: users.id, displayName: users.displayName })
          .from(users)
          .where(and(eq(users.orgId, auth.orgId), inArray(users.id, studentIds)))
          .orderBy(asc(users.displayName));
        return rows.map((row) => ({
          id: row.id,
          displayName: row.displayName,
          role: 'student' as const,
        }));
      },
    );
    return reply.send(CommunityContactsResponseSchema.parse({ contacts: classmates }));
  });

  app.get('/api/v1/community/contacts', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const query = ContactsQuerySchema.safeParse(request.query);
    if (!query.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '通訊錄查詢參數錯誤', request.id));
    }
    const contacts = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const term = query.data.q?.trim();
        const conditions = [
          eq(users.orgId, auth.orgId),
          inArray(users.role, ['teacher', 'student', 'org_admin']),
        ];
        if (term) conditions.push(ilike(users.displayName, `%${term}%`));
        const rows = await tx
          .select({ id: users.id, displayName: users.displayName, role: users.role })
          .from(users)
          .where(and(...conditions))
          .orderBy(asc(users.displayName))
          .limit(50);
        return rows.map((row) => ({
          id: row.id,
          displayName: row.displayName,
          role: row.role as 'teacher' | 'student' | 'org_admin',
        }));
      },
    );
    return reply.send(CommunityContactsResponseSchema.parse({ contacts }));
  });

  app.post(
    '/api/v1/community/groups/:id/announcements',
    { schema: { body: CreateCommunityAnnouncementSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      const params = ParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
      }
      const body = request.body as CreateCommunityAnnouncementInput;
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const access = await resolveGroupAccess(tx, auth, params.data.id);
          if (!access.isTeacher) {
            throw new AppError('FORBIDDEN', '僅教師可發布公告', 403);
          }
          assertGroupWritable(access.group);
          const inserted = await insertCommunityMessage(tx, {
            orgId: auth.orgId,
            groupId: access.group.id,
            senderUserId: auth.sub,
            kind: 'announcement',
            content: body.content,
            clientMutationId: body.clientMutationId,
          });
          let pin = null;
          if (inserted.created) {
            const pinRows = await tx
              .insert(communityPins)
              .values({
                orgId: auth.orgId,
                groupId: access.group.id,
                targetType: 'message',
                targetMessageId: inserted.message.id,
                pinnedByUserId: auth.sub,
                pinnedByRole: 'teacher',
              })
              .returning();
            const userMap = await loadUsersMap(tx, [auth.sub]);
            pin = CommunityPinSchema.parse({
              id: pinRows[0]!.id,
              groupId: access.group.id,
              targetType: 'message',
              targetMessageId: inserted.message.id,
              targetAttachmentId: null,
              pinnedByUserId: auth.sub,
              pinnedByDisplayName: userMap.get(auth.sub)?.displayName ?? '已移除成員',
              pinnedByRole: 'teacher',
              createdAt: pinRows[0]!.createdAt.toISOString(),
            });
            await tx
              .update(communityGroups)
              .set({ updatedAt: new Date() })
              .where(eq(communityGroups.id, access.group.id));
            await writeCommunityAudit(tx, auth, 'community.announcement.created', 'community_message', inserted.message.id, {
              groupId: access.group.id,
            });
          }
          const message = await loadMessageDto(tx, inserted.message);
          return { message, pin, created: inserted.created };
        },
      );
      if (result.created) {
        publishCommunityEvent(deps, params.data.id, {
          type: 'community.announcement.created',
          message: result.message,
        });
        if (result.pin) {
          publishCommunityEvent(deps, params.data.id, {
            type: 'community.pin.created',
            pin: result.pin,
          });
        }
      }
      return reply
        .status(result.created ? 201 : 200)
        .send(CommunityMessageSchema.parse(result.message));
    },
  );

  app.post('/api/v1/community/groups/:id/start-class', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = ParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(createApiError('VALIDATION_ERROR', '群組 ID 格式錯誤', request.id));
    }
    const created = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const access = await resolveGroupAccess(tx, auth, params.data.id);
        if (!access.isTeacher) {
          throw new AppError('FORBIDDEN', '僅教師可由群組開課', 403);
        }
        const course = access.group.courseId
          ? (
              await tx
                .select()
                .from(courses)
                .where(eq(courses.id, access.group.courseId))
            )[0] ?? null
          : null;
        const blockId = `quick-whiteboard-${randomUUID()}`;
        const ast = {
          schemaVersion: 1 as const,
          blocks: [
            {
              id: blockId,
              type: 'whiteboard' as const,
              phase: 'in_class' as const,
              order: 0,
              title: '共用白板',
              curriculumCodes: [] as string[],
              payload: { mode: 'class' as const },
            },
          ],
        };
        const lessonRows = await tx
          .insert(lessons)
          .values({
            orgId: auth.orgId,
            authorId: auth.sub,
            title: `交流群組即時課堂：${access.group.name}`,
            subject: course?.subject ?? '綜合',
            gradeBand: course?.gradeBand ?? '國中',
            astJson: ast,
            version: 1,
            visibility: 'private',
            contentLicense: 'all_rights_reserved',
          })
          .returning();
        const lesson = lessonRows[0]!;
        let joinCode = generateJoinCode();
        let pairingCode = generatePairingCode();
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const conflict = await tx
            .select({ id: sessions.id })
            .from(sessions)
            .where(or(eq(sessions.joinCode, joinCode), eq(sessions.pairingCode, pairingCode)))
            .limit(1);
          if (!conflict[0]) break;
          if (attempt === 19) {
            throw new AppError('INTERNAL_ERROR', '無法產生唯一課堂代碼', 500);
          }
          joinCode = generateJoinCode();
          pairingCode = generatePairingCode();
        }
        const userRows = await tx
          .select({ displayName: users.displayName })
          .from(users)
          .where(eq(users.id, auth.sub));
        const displayName = userRows[0]?.displayName ?? '授課教師';
        const sessionId = randomUUID();
        const participantId = randomUUID();
        await tx.insert(sessions).values({
          id: sessionId,
          orgId: auth.orgId,
          lessonId: lesson.id,
          courseId: access.group.courseId,
          lessonSnapshotJson: ast,
          leadTeacherId: auth.sub,
          status: 'live',
          joinCode,
          pairingCode,
          pairingExpiresAt: new Date(Date.now() + PAIRING_TTL_MS),
          activeBlockId: blockId,
          startedAt: new Date(),
          deliveryMode: 'online',
          auditPolicy: 'enrolled_only',
          auditCode: null,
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
        await writeCommunityAudit(tx, auth, 'community.class_started', 'community_group', access.group.id, {
          sessionId,
        });
        return {
          sessionId,
          participantId,
          joinCode,
          pairingCode,
          displayName,
          activeBlockId: blockId,
        };
      },
    );
    const wsToken = await signToken(
      {
        sub: auth.sub,
        orgId: auth.orgId,
        role: auth.role,
        sessionId: created.sessionId,
        participantId: created.participantId,
        nodeRole: 'lead',
        displayName: created.displayName,
        anonAlias: 'T-01',
        inPhysicalRoom: true,
      },
      deps.jwtSecret,
    );
    return reply.status(201).send(
      CommunityStartClassResponseSchema.parse({
        sessionId: created.sessionId,
        participantId: created.participantId,
        joinCode: created.joinCode,
        pairingCode: created.pairingCode,
        wsToken,
        status: 'live',
        activeBlockId: created.activeBlockId,
        deliveryMode: 'online',
        auditPolicy: 'enrolled_only',
        auditCode: null,
      }),
    );
  });
}

async function getMemberOrThrow(
  tx: Parameters<Parameters<typeof withTenantContext>[2]>[0],
  groupId: string,
  userId: string,
) {
  const rows = await tx
    .select()
    .from(communityGroupMembers)
    .where(
      and(
        eq(communityGroupMembers.groupId, groupId),
        eq(communityGroupMembers.userId, userId),
      ),
    );
  const member = rows[0];
  if (!member) throw new AppError('NOT_FOUND', '找不到交流群組', 404);
  return member;
}
