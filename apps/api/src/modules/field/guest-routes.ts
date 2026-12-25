import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull, lte, ne, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateFieldGuestInviteResponseSchema,
  CreateFieldGuestInviteSchema,
  FieldGuestJoinResponseSchema,
  FieldGuestJoinSchema,
  FieldGuestStateResponseSchema,
  FieldGuestStreamItemSchema,
  createApiError,
} from '@comclass/contracts';
import type {
  CreateFieldGuestInviteInput,
  FieldGuestJoinInput,
  FieldGuestStreamItem,
} from '@comclass/contracts';
import {
  fieldGuestInvites,
  fieldGuestStreams,
  isUniqueViolation,
  sessionParticipants,
  sessions,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import { signToken } from '../auth/jwt.js';
import {
  FIELD_GUEST_MAX_TTL_SECONDS,
  createLiveKitToken,
  updateLiveKitParticipantPublish,
  type LiveKitTokenConfig,
} from '../video/livekit.js';
import type { ExternalSignalPublisher } from '../sessions/external-signal.js';
import type { BridgePlatformClient } from './bridge-platform-client.js';
import { BRIDGE_ERROR_NOT_FOUND } from '@comclass/contracts';

const SessionParamsSchema = z.object({ id: z.string().uuid() });
const GuestParamsSchema = z.object({
  id: z.string().uuid(),
  guestId: z.string().uuid(),
});
const InviteParamsSchema = z.object({
  id: z.string().uuid(),
  inviteId: z.string().uuid(),
});

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function invalidInviteError(): AppError {
  // 統一訊息：不洩漏特定課堂是否存在、是否已下課或邀請碼是否曾存在。
  return new AppError('NOT_FOUND', '邀請碼無效或已失效', 404);
}

function assertLead(auth: AuthClaims, session: { leadTeacherId: string }): void {
  if (
    session.leadTeacherId !== auth.sub &&
    auth.role !== 'org_admin' &&
    auth.role !== 'super_admin'
  ) {
    throw new AppError('FORBIDDEN', '僅主講教師可操作外景直播', 403);
  }
}

function streamDto(row: typeof fieldGuestStreams.$inferSelect): FieldGuestStreamItem {
  return {
    guestId: row.id,
    guestLabel: row.guestLabel,
    status: row.status,
    livekitIdentity: row.livekitIdentity,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    disconnectedAt: row.disconnectedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function inviteDto(row: typeof fieldGuestInvites.$inferSelect) {
  return {
    id: row.id,
    code: row.code,
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function liveKitUrl(config: LiveKitTokenConfig): string {
  return config.url.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
}

export function registerFieldGuestRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    livekit?: LiveKitTokenConfig | null;
    publishExternalSignal?: ExternalSignalPublisher['publish'];
    /** ADR-026 P3 S2：platform 模式（已設 BRIDGE_PLATFORM_URL）時為決策權威；null＝完全現行本地路徑。 */
    bridgePlatform?: BridgePlatformClient | null;
  },
) {
  // platform 模式控制面不可達＝fail-closed 503（安全決策不可假放行）；課中既有連線不受影響。
  const bridgeUnavailable = () =>
    new AppError('SERVICE_UNAVAILABLE', '外景控制面服務暫時不可用，請稍後再試', 503);
  // 公開入房端點強制限流：單 IP 每分鐘最多 15 次（避免暴力猜測 6 碼邀請碼）。
  const JOIN_WINDOW_MS = 60_000;
  const JOIN_MAX_PER_WINDOW = 15;
  const joinBuckets = new Map<string, { count: number; resetAt: number }>();
  function takeJoinSlot(ip: string): boolean {
    const now = Date.now();
    if (joinBuckets.size > 2000) {
      for (const [key, bucket] of joinBuckets) {
        if (bucket.resetAt <= now) joinBuckets.delete(key);
      }
    }
    const bucket = joinBuckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      joinBuckets.set(ip, { count: 1, resetAt: now + JOIN_WINDOW_MS });
      return true;
    }
    if (bucket.count >= JOIN_MAX_PER_WINDOW) return false;
    bucket.count += 1;
    return true;
  }

  // ---- 主講教師管理端點（需校內教師登入） ----

  app.post(
    '/api/v1/sessions/:id/field-guest/invites',
    { schema: { body: CreateFieldGuestInviteSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = SessionParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
      }
      const body = (request.body ?? {}) as CreateFieldGuestInviteInput;
      const ttlMinutes = Math.min(30, Math.max(1, body.ttlMinutes ?? 30));
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

      // ADR-026 P3 S2 platform 模式：授權（主講／課堂狀態）留在 CE，邀請生命週期由平台裁決。
      if (deps.bridgePlatform) {
        const session = await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) => {
            const sessionRows = await tx
              .select()
              .from(sessions)
              .where(eq(sessions.id, params.data.id));
            const found = sessionRows[0];
            if (!found) throw new AppError('NOT_FOUND', '找不到課堂', 404);
            assertLead(auth, found);
            if (found.status === 'ended') {
              throw new AppError('CONFLICT', '課堂已結束，不可再建立外景邀請', 409);
            }
            return found;
          },
        );
        const result = await deps.bridgePlatform.createInvite({
          orgId: session.orgId,
          sessionId: session.id,
          actorUserId: auth.sub,
          ttlMinutes,
        });
        if (!result.ok) throw bridgeUnavailable();
        const permit = result.data;
        try {
          await withTenantContext(
            deps.db,
            { orgId: session.orgId, userId: auth.sub },
            async (tx) => {
              // 平台已原子撤銷同 session 舊有效邀請；mirror 同步標記（GET 面板讀本機）。
              await tx
                .update(fieldGuestInvites)
                .set({ revokedAt: new Date() })
                .where(
                  and(
                    eq(fieldGuestInvites.sessionId, session.id),
                    isNull(fieldGuestInvites.revokedAt),
                  ),
                );
              await tx.insert(fieldGuestInvites).values({
                id: permit.inviteId,
                orgId: session.orgId,
                sessionId: session.id,
                code: permit.code,
                tokenHash: permit.tokenHash,
                createdBy: auth.sub,
                expiresAt: new Date(permit.expiresAt),
              });
            },
          );
        } catch (error) {
          // code 與他校本地邀請碼碰撞的極端情況：平台 permit 已建立，直接回 500（不重試，避免重複撤銷）。
          if (isUniqueViolation(error)) {
            throw new AppError('INTERNAL_ERROR', '無法產生唯一外景邀請碼', 500);
          }
          throw error;
        }
        return reply.status(201).send(
          CreateFieldGuestInviteResponseSchema.parse({
            id: permit.inviteId,
            code: permit.code,
            expiresAt: permit.expiresAt,
            revokedAt: null,
            createdAt: new Date().toISOString(),
            token: permit.token,
            invitePath: `/field-guest?token=${encodeURIComponent(permit.token)}`,
          }),
        );
      }

      for (let attempt = 0; attempt < 8; attempt += 1) {
        const code = randomInt(100000, 1000000).toString();
        const token = randomBytes(24).toString('base64url');
        const tokenHash = hashToken(token);
        try {
          const created = await withTenantContext(
            deps.db,
            { orgId: auth.orgId, userId: auth.sub },
            async (tx) => {
              const sessionRows = await tx
                .select()
                .from(sessions)
                .where(eq(sessions.id, params.data.id));
              const session = sessionRows[0];
              if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
              assertLead(auth, session);
              if (session.status === 'ended') {
                throw new AppError('CONFLICT', '課堂已結束，不可再建立外景邀請', 409);
              }
              // 重產新邀請時，先撤銷舊的有效邀請，確保同一課堂同一時間只有一組有效代碼。
              await tx
                .update(fieldGuestInvites)
                .set({ revokedAt: new Date() })
                .where(
                  and(
                    eq(fieldGuestInvites.sessionId, session.id),
                    isNull(fieldGuestInvites.revokedAt),
                  ),
                );
              const inserted = await tx
                .insert(fieldGuestInvites)
                .values({
                  orgId: session.orgId,
                  sessionId: session.id,
                  code,
                  tokenHash,
                  createdBy: auth.sub,
                  expiresAt,
                })
                .returning();
              return inserted[0]!;
            },
          );
          return reply.status(201).send(
            CreateFieldGuestInviteResponseSchema.parse({
              ...inviteDto(created),
              token,
              invitePath: `/field-guest?token=${encodeURIComponent(token)}`,
            }),
          );
        } catch (error) {
          if (isUniqueViolation(error) && attempt < 7) continue;
          throw error;
        }
      }
      throw new AppError('INTERNAL_ERROR', '無法產生唯一外景邀請碼', 500);
    },
  );

  app.get('/api/v1/sessions/:id/field-guest', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = SessionParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課堂 ID 格式錯誤', request.id));
    }
    const now = new Date();
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        assertLead(auth, session);
        // 逾時自動視為中斷
        await tx
          .update(fieldGuestStreams)
          .set({ status: 'disconnected', disconnectedAt: now })
          .where(
            and(
              eq(fieldGuestStreams.sessionId, session.id),
              ne(fieldGuestStreams.status, 'disconnected'),
              lte(fieldGuestStreams.expiresAt, now),
            ),
          );
        const inviteRows = await tx
          .select()
          .from(fieldGuestInvites)
          .where(
            and(
              eq(fieldGuestInvites.sessionId, session.id),
              isNull(fieldGuestInvites.revokedAt),
            ),
          )
          .orderBy(desc(fieldGuestInvites.createdAt));
        const guestRows = await tx
          .select()
          .from(fieldGuestStreams)
          .where(
            and(
              eq(fieldGuestStreams.sessionId, session.id),
              ne(fieldGuestStreams.status, 'disconnected'),
            ),
          )
          .orderBy(asc(fieldGuestStreams.createdAt));
        return {
          invites: inviteRows
            .filter((row) => row.expiresAt.getTime() > now.getTime())
            .map(inviteDto),
          guests: guestRows.map(streamDto),
        };
      },
    );
    return reply.send(FieldGuestStateResponseSchema.parse(result));
  });

  app.delete('/api/v1/sessions/:id/field-guest/invites/:inviteId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = InviteParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '邀請 ID 格式錯誤', request.id));
    }
    // 授權（主講）與邀請存在性為 CE 本機關切；撤銷連動中斷為平台決策。
    const invite = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        assertLead(auth, session);
        const inviteRows = await tx
          .select()
          .from(fieldGuestInvites)
          .where(
            and(
              eq(fieldGuestInvites.id, params.data.inviteId),
              eq(fieldGuestInvites.sessionId, session.id),
            ),
          );
        const found = inviteRows[0];
        if (!found) throw new AppError('NOT_FOUND', '找不到外景邀請', 404);
        return found;
      },
    );
    // ADR-026 P3 S2 platform 模式：撤銷與連動中斷由平台裁決，CE 只落地 mirror 與 LiveKit unpublish。
    if (deps.bridgePlatform) {
      if (invite.revokedAt) return reply.send(inviteDto(invite));
      const result = await deps.bridgePlatform.revokeInvite({
        inviteId: invite.id,
        sessionId: invite.sessionId,
        actorUserId: auth.sub,
      });
      if (!result.ok && result.error.code !== BRIDGE_ERROR_NOT_FOUND) throw bridgeUnavailable();
      // MINOR-7：平台回「找不到外景邀請」＝平台無此列（多為 ce→platform 模式切換前的本地舊邀請）：
      // 視為已撤銷，同步 mirror 後回成功，避免既有邀請卡在無法撤銷的 503；
      // 其他 404（路徑錯誤／代理 404）仍 fail-closed 503。
      const now = new Date();
      const disconnected = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          await tx
            .update(fieldGuestInvites)
            .set({ revokedAt: now })
            .where(eq(fieldGuestInvites.id, invite.id));
          const active = await tx
            .select()
            .from(fieldGuestStreams)
            .where(
              and(
                eq(fieldGuestStreams.inviteId, invite.id),
                ne(fieldGuestStreams.status, 'disconnected'),
              ),
            );
          if (active.length > 0) {
            await tx
              .update(fieldGuestStreams)
              .set({ status: 'disconnected', disconnectedAt: now })
              .where(
                and(
                  eq(fieldGuestStreams.inviteId, invite.id),
                  ne(fieldGuestStreams.status, 'disconnected'),
                ),
              );
          }
          return active.map((row) => row.livekitIdentity);
        },
      );
      for (const identity of disconnected) {
        if (deps.livekit) {
          void updateLiveKitParticipantPublish(
            deps.livekit,
            `comclass-${params.data.id}`,
            identity,
            false,
          ).catch((error) => console.error('livekit field guest unpublish failed', error));
        }
      }
      return reply.send(inviteDto({ ...invite, revokedAt: now }));
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const sessionRows = await tx
          .select()
          .from(sessions)
          .where(eq(sessions.id, params.data.id));
        const session = sessionRows[0];
        if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
        assertLead(auth, session);
        const inviteRows = await tx
          .select()
          .from(fieldGuestInvites)
          .where(
            and(
              eq(fieldGuestInvites.id, params.data.inviteId),
              eq(fieldGuestInvites.sessionId, session.id),
            ),
          );
        const inviteRow = inviteRows[0];
        if (!inviteRow) throw new AppError('NOT_FOUND', '找不到外景邀請', 404);
        const now = new Date();
        if (inviteRow.revokedAt) return { invite: inviteRow, disconnected: [] as string[] };
        const updated = await tx
          .update(fieldGuestInvites)
          .set({ revokedAt: now })
          .where(eq(fieldGuestInvites.id, inviteRow.id))
          .returning();
        const active = await tx
          .select()
          .from(fieldGuestStreams)
          .where(
            and(
              eq(fieldGuestStreams.inviteId, inviteRow.id),
              ne(fieldGuestStreams.status, 'disconnected'),
            ),
          );
        if (active.length > 0) {
          await tx
            .update(fieldGuestStreams)
            .set({ status: 'disconnected', disconnectedAt: now })
            .where(
              and(
                eq(fieldGuestStreams.inviteId, inviteRow.id),
                ne(fieldGuestStreams.status, 'disconnected'),
              ),
            );
        }
        return {
          invite: updated[0] ?? inviteRow,
          disconnected: active.map((row) => row.livekitIdentity),
        };
      },
    );
    for (const identity of result.disconnected) {
      if (deps.livekit) {
        void updateLiveKitParticipantPublish(
          deps.livekit,
          `comclass-${params.data.id}`,
          identity,
          false,
        ).catch((error) => console.error('livekit field guest unpublish failed', error));
      }
    }
    return reply.send(inviteDto(result.invite));
  });

  app.post('/api/v1/sessions/:id/field-guest/:guestId/approve', async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = GuestParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '外景訪客 ID 格式錯誤', request.id));
      }
      const now = new Date();
      const stream = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          assertLead(auth, session);
          const streamRows = await tx
            .select()
            .from(fieldGuestStreams)
            .where(
              and(
                eq(fieldGuestStreams.id, params.data.guestId),
                eq(fieldGuestStreams.sessionId, session.id),
              ),
            );
          const found = streamRows[0];
          if (!found) throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
          return found;
        },
      );
      // ADR-026 P3 S2 platform 模式：候診核准與單一 on-stage 排他由平台裁決（DB 唯一約束）。
      if (deps.bridgePlatform) {
        const result = await deps.bridgePlatform.decide({
          sessionId: params.data.id,
          guestId: params.data.guestId,
          action: 'approve',
          actorUserId: auth.sub,
        });
        if (!result.ok) {
          if (result.error.code === 'ON_STAGE_OCCUPIED') {
            throw new AppError('CONFLICT', '目前已有其他外景正在大屏直播，請先切斷後再核准', 409);
          }
          if (result.error.code === 'GUEST_NOT_ACTIVE') {
            throw new AppError('CONFLICT', '外景訪客連線已失效', 409);
          }
          if (result.error.status === 404) {
            throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
          }
          throw bridgeUnavailable();
        }
        const decidedAt = new Date(result.data.decidedAt);
        const updated = await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) => {
            const rows = await tx
              .update(fieldGuestStreams)
              .set({ status: 'approved_on_stage', approvedBy: auth.sub, approvedAt: decidedAt })
              .where(eq(fieldGuestStreams.id, stream.id))
              .returning();
            return rows[0] ?? null;
          },
        );
        if (!updated) throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
        if (deps.publishExternalSignal) {
          await deps
            .publishExternalSignal({
              sessionId: params.data.id,
              fieldGuest: {
                guestId: updated.id,
                guestLabel: updated.guestLabel,
                livekitIdentity: updated.livekitIdentity,
                status: 'approved_on_stage',
                expiresAtMs: updated.expiresAt.getTime(),
              },
            })
            .catch(() => undefined);
        }
        return reply.send(FieldGuestStreamItemSchema.parse(streamDto(updated)));
      }
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          assertLead(auth, session);
          const streamRows = await tx
            .select()
            .from(fieldGuestStreams)
            .where(
              and(
                eq(fieldGuestStreams.id, params.data.guestId),
                eq(fieldGuestStreams.sessionId, session.id),
              ),
            );
          const streamRow = streamRows[0];
          if (!streamRow) throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
          if (streamRow.status === 'disconnected' || streamRow.expiresAt.getTime() <= now.getTime()) {
            throw new AppError('CONFLICT', '外景訪客連線已失效', 409);
          }
          const approvedRows = await tx
            .select()
            .from(fieldGuestStreams)
            .where(
              and(
                eq(fieldGuestStreams.sessionId, session.id),
                eq(fieldGuestStreams.status, 'approved_on_stage'),
                ne(fieldGuestStreams.id, streamRow.id),
              ),
            );
          if (approvedRows.length > 0) {
            throw new AppError(
              'CONFLICT',
              '目前已有其他外景正在大屏直播，請先切斷後再核准',
              409,
            );
          }
          const updated = await tx
            .update(fieldGuestStreams)
            .set({ status: 'approved_on_stage', approvedBy: auth.sub, approvedAt: now })
            .where(eq(fieldGuestStreams.id, streamRow.id))
            .returning();
          return updated[0]!;
        },
      );
      if (deps.publishExternalSignal) {
        await deps
          .publishExternalSignal({
            sessionId: params.data.id,
            fieldGuest: {
              guestId: result.id,
              guestLabel: result.guestLabel,
              livekitIdentity: result.livekitIdentity,
              status: 'approved_on_stage',
              expiresAtMs: result.expiresAt.getTime(),
            },
          })
          .catch(() => undefined);
      }
      return reply.send(FieldGuestStreamItemSchema.parse(streamDto(result)));
    });

  app.post('/api/v1/sessions/:id/field-guest/:guestId/disconnect', async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const params = GuestParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply
          .status(400)
          .send(createApiError('VALIDATION_ERROR', '外景訪客 ID 格式錯誤', request.id));
      }
      const now = new Date();
      const target = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          assertLead(auth, session);
          const targetRows = await tx
            .select()
            .from(fieldGuestStreams)
            .where(
              and(
                eq(fieldGuestStreams.id, params.data.guestId),
                eq(fieldGuestStreams.sessionId, session.id),
              ),
            );
          const found = targetRows[0];
          if (!found) throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
          return found;
        },
      );
      // ADR-026 P3 S2 platform 模式：僅移除單一連線由平台裁決，CE 落地 mirror＋LiveKit unpublish＋Redis signal。
      if (deps.bridgePlatform) {
        const result = await deps.bridgePlatform.decide({
          sessionId: params.data.id,
          guestId: params.data.guestId,
          action: 'disconnect',
          actorUserId: auth.sub,
        });
        if (!result.ok) {
          if (result.error.code === 'GUEST_NOT_ACTIVE') {
            throw new AppError('CONFLICT', '外景訪客連線已失效', 409);
          }
          if (result.error.status === 404) {
            throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
          }
          throw bridgeUnavailable();
        }
        const disconnectedAt = new Date(result.data.decidedAt);
        const wasActive = target.status !== 'disconnected';
        const updated = await withTenantContext(
          deps.db,
          { orgId: auth.orgId, userId: auth.sub },
          async (tx) => {
            const rows = await tx
              .update(fieldGuestStreams)
              .set({ status: 'disconnected', disconnectedAt })
              .where(eq(fieldGuestStreams.id, target.id))
              .returning();
            return rows[0] ?? target;
          },
        );
        if (wasActive) {
          if (deps.livekit) {
            void updateLiveKitParticipantPublish(
              deps.livekit,
              `comclass-${params.data.id}`,
              updated.livekitIdentity,
              false,
            ).catch((error) => console.error('livekit field guest unpublish failed', error));
          }
          if (deps.publishExternalSignal) {
            await deps
              .publishExternalSignal({
                sessionId: params.data.id,
                fieldGuest: {
                  guestId: updated.id,
                  guestLabel: updated.guestLabel,
                  livekitIdentity: updated.livekitIdentity,
                  status: 'disconnected',
                  expiresAtMs: updated.expiresAt.getTime(),
                },
              })
              .catch(() => undefined);
          }
        }
        return reply.send(FieldGuestStreamItemSchema.parse(streamDto(updated)));
      }
      const result = await withTenantContext(
        deps.db,
        { orgId: auth.orgId, userId: auth.sub },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, params.data.id));
          const session = sessionRows[0];
          if (!session) throw new AppError('NOT_FOUND', '找不到課堂', 404);
          assertLead(auth, session);
          const targetRows = await tx
            .select()
            .from(fieldGuestStreams)
            .where(
              and(
                eq(fieldGuestStreams.id, params.data.guestId),
                eq(fieldGuestStreams.sessionId, session.id),
              ),
            );
          const targetRow = targetRows[0];
          if (!targetRow) throw new AppError('NOT_FOUND', '找不到外景訪客', 404);
          if (targetRow.status === 'disconnected') {
            return { target: targetRow, wasActive: false };
          }
          // 僅移除指定的單一外景連線：不影響同堂其他訪客，也不撤銷邀請碼。
          const updated = await tx
            .update(fieldGuestStreams)
            .set({ status: 'disconnected', disconnectedAt: now })
            .where(eq(fieldGuestStreams.id, targetRow.id))
            .returning();
          return { target: updated[0] ?? targetRow, wasActive: true };
        },
      );
      if (result.wasActive) {
        if (deps.livekit) {
          void updateLiveKitParticipantPublish(
            deps.livekit,
            `comclass-${params.data.id}`,
            result.target.livekitIdentity,
            false,
          ).catch((error) => console.error('livekit field guest unpublish failed', error));
        }
        if (deps.publishExternalSignal) {
          await deps
            .publishExternalSignal({
              sessionId: params.data.id,
              fieldGuest: {
                guestId: result.target.id,
                guestLabel: result.target.guestLabel,
                livekitIdentity: result.target.livekitIdentity,
                status: 'disconnected',
                expiresAtMs: result.target.expiresAt.getTime(),
              },
            })
            .catch(() => undefined);
        }
      }
      return reply.send(FieldGuestStreamItemSchema.parse(streamDto(result.target)));
    });

  // ---- 公開入房端點（免校內帳號，強制速率限制） ----

  app.post(
    '/api/v1/public/field-guest/join',
    {
      preValidation: async (request, reply) => {
        if (!takeJoinSlot(request.ip)) {
          return reply
            .status(429)
            .send(createApiError('RATE_LIMITED', '嘗試次數過多，請稍後再試', request.id));
        }
      },
      schema: { body: FieldGuestJoinSchema },
    },
    async (request, reply) => {
      const body = request.body as FieldGuestJoinInput;
      const code = body.code?.trim() || null;
      const rawToken = body.token?.trim() || null;
      if (code && !/^[0-9]{6}$/.test(code)) throw invalidInviteError();
      const tokenHash = rawToken ? hashToken(rawToken) : null;

      // ADR-026 P3 S2 platform 模式：CE IP 限流（上方 takeJoinSlot）仍為第一道；
      // 邀請查驗與准入由平台裁決（fail-closed：平台不可達＝503，不洩漏課堂存在性）。
      if (deps.bridgePlatform) {
        const admitted = await deps.bridgePlatform.admit({
          code: code ?? undefined,
          tokenHash: tokenHash ?? undefined,
          ip: request.ip,
        });
        if (!admitted.ok) {
          if (admitted.error.status === 404) throw invalidInviteError();
          if (admitted.error.status === 429) {
            throw new AppError('RATE_LIMITED', '嘗試次數過多，請稍後再試', 429);
          }
          throw bridgeUnavailable();
        }
        const permit = admitted.data;
        const guestId = permit.guestId;
        const guestLabel = body.guestLabel.trim();
        const livekitIdentity = `field-guest-${guestId}`;
        const streamExpiresAt = new Date(permit.expiresAtMs);
        const ttlSeconds = permit.mediaPolicy.ttlSeconds;
        const joined = await withTenantContext(
          deps.db,
          { orgId: permit.orgId, userId: null },
          async (tx) => {
            const sessionRows = await tx
              .select()
              .from(sessions)
              .where(eq(sessions.id, permit.sessionId));
            const session = sessionRows[0];
            if (!session || session.status !== 'live') throw invalidInviteError();
            await tx.execute(
              sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.id}, 0))`,
            );
            const fieldRows = await tx
              .select({ id: sessionParticipants.id })
              .from(sessionParticipants)
              .where(
                and(
                  eq(sessionParticipants.sessionId, session.id),
                  eq(sessionParticipants.nodeRole, 'field'),
                ),
              );
            const anonAlias = `F-${String(fieldRows.length + 1).padStart(2, '0')}`;
            // 平台核發 guestId 的冪等落地：重送同 guestId 不重複插列。
            await tx
              .insert(sessionParticipants)
              .values({
                id: guestId,
                sessionId: session.id,
                orgId: session.orgId,
                displayName: guestLabel,
                anonAlias,
                nodeRole: 'field',
                inPhysicalRoom: false,
                isGuest: true,
                expiresAt: streamExpiresAt,
              })
              .onConflictDoNothing({ target: sessionParticipants.id });
            await tx.insert(fieldGuestStreams).values({
              id: guestId,
              orgId: session.orgId,
              sessionId: session.id,
              inviteId: permit.inviteId,
              guestLabel,
              livekitIdentity,
              status: 'waiting_preview',
              expiresAt: streamExpiresAt,
            }).onConflictDoNothing();
            return { sessionId: session.id, orgId: session.orgId, anonAlias };
          },
        );

        const wsToken = await signToken(
          {
            sub: `field-guest-${guestId}`,
            orgId: joined.orgId,
            role: 'student',
            sessionId: joined.sessionId,
            participantId: guestId,
            nodeRole: 'field',
            displayName: guestLabel,
            anonAlias: joined.anonAlias,
            inPhysicalRoom: false,
          },
          deps.jwtSecret,
          `${ttlSeconds}s`,
        );

        let livekit: {
          url: string;
          token: string;
          roomName: string;
          expiresAt: string;
          canPublish: boolean;
          turnTlsEnabled: boolean;
        } | null = null;
        if (deps.livekit) {
          const roomName = `comclass-${joined.sessionId}`;
          const issued = await createLiveKitToken(deps.livekit, {
            roomName,
            identity: livekitIdentity,
            name: guestLabel,
            role: 'field',
            canPublish: permit.mediaPolicy.canPublish,
            ttlSeconds,
          });
          livekit = {
            url: liveKitUrl(deps.livekit),
            token: issued.token,
            roomName,
            expiresAt: issued.expiresAt,
            canPublish: permit.mediaPolicy.canPublish,
            turnTlsEnabled: Boolean(deps.livekit.turnTlsEnabled),
          };
        }

        if (deps.publishExternalSignal) {
          await deps
            .publishExternalSignal({
              sessionId: joined.sessionId,
              fieldGuest: {
                guestId,
                guestLabel,
                livekitIdentity,
                status: 'waiting_preview',
                expiresAtMs: streamExpiresAt.getTime(),
              },
            })
            .catch(() => undefined);
        }

        return reply.send(
          FieldGuestJoinResponseSchema.parse({
            guestId,
            sessionId: joined.sessionId,
            guestLabel,
            anonAlias: joined.anonAlias,
            status: 'waiting_preview',
            wsToken,
            expiresAt: streamExpiresAt.toISOString(),
            livekit,
          }),
        );
      }

      const lookup = await deps.db.execute<{
        invite_id: string;
        org_id: string;
        session_id: string;
        code: string;
        expires_at: string | Date;
        revoked_at: string | Date | null;
      }>(sql`
        SELECT invite_id, org_id, session_id, code, expires_at, revoked_at
        FROM lookup_field_guest_invite(${code}::text, ${tokenHash}::text)
      `);
      const invite = lookup.rows[0];
      if (!invite) throw invalidInviteError();
      if (invite.revoked_at) throw invalidInviteError();
      const inviteExpiresMs = new Date(invite.expires_at).getTime();
      const nowMs = Date.now();
      if (!Number.isFinite(inviteExpiresMs) || inviteExpiresMs <= nowMs) {
        throw invalidInviteError();
      }

      const guestId = randomUUID();
      const guestLabel = body.guestLabel.trim();
      const livekitIdentity = `field-guest-${guestId}`;
      const streamExpiresAt = new Date(
        Math.min(inviteExpiresMs, nowMs + FIELD_GUEST_MAX_TTL_SECONDS * 1000),
      );
      const ttlSeconds = Math.max(
        1,
        Math.min(
          FIELD_GUEST_MAX_TTL_SECONDS,
          Math.floor((streamExpiresAt.getTime() - nowMs) / 1000),
        ),
      );

      const joined = await withTenantContext(
        deps.db,
        { orgId: invite.org_id, userId: null },
        async (tx) => {
          const sessionRows = await tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, invite.session_id));
          const session = sessionRows[0];
          if (!session || session.status !== 'live') throw invalidInviteError();
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${session.id}, 0))`,
          );
          const fieldRows = await tx
            .select({ id: sessionParticipants.id })
            .from(sessionParticipants)
            .where(
              and(
                eq(sessionParticipants.sessionId, session.id),
                eq(sessionParticipants.nodeRole, 'field'),
              ),
            );
          const anonAlias = `F-${String(fieldRows.length + 1).padStart(2, '0')}`;
          await tx
            .insert(sessionParticipants)
            .values({
              id: guestId,
              sessionId: session.id,
              orgId: session.orgId,
              displayName: guestLabel,
              anonAlias,
              nodeRole: 'field',
              inPhysicalRoom: false,
              isGuest: true,
              expiresAt: streamExpiresAt,
            })
            .onConflictDoNothing({ target: sessionParticipants.id });
          await tx.insert(fieldGuestStreams).values({
            id: guestId,
            orgId: session.orgId,
            sessionId: session.id,
            inviteId: invite.invite_id,
            guestLabel,
            livekitIdentity,
            status: 'waiting_preview',
            expiresAt: streamExpiresAt,
          });
          return { sessionId: session.id, orgId: session.orgId, anonAlias };
        },
      );

      const wsToken = await signToken(
        {
          sub: `field-guest-${guestId}`,
          orgId: joined.orgId,
          role: 'student',
          sessionId: joined.sessionId,
          participantId: guestId,
          nodeRole: 'field',
          displayName: guestLabel,
          anonAlias: joined.anonAlias,
          inPhysicalRoom: false,
        },
        deps.jwtSecret,
        `${ttlSeconds}s`,
      );

      let livekit: {
        url: string;
        token: string;
        roomName: string;
        expiresAt: string;
        canPublish: boolean;
        turnTlsEnabled: boolean;
      } | null = null;
      if (deps.livekit) {
        const roomName = `comclass-${joined.sessionId}`;
        const issued = await createLiveKitToken(deps.livekit, {
          roomName,
          identity: livekitIdentity,
          name: guestLabel,
          role: 'field',
          canPublish: true,
          ttlSeconds,
        });
        livekit = {
          url: liveKitUrl(deps.livekit),
          token: issued.token,
          roomName,
          expiresAt: issued.expiresAt,
          canPublish: true,
          turnTlsEnabled: Boolean(deps.livekit.turnTlsEnabled),
        };
      }

      if (deps.publishExternalSignal) {
        await deps
          .publishExternalSignal({
            sessionId: joined.sessionId,
            fieldGuest: {
              guestId,
              guestLabel,
              livekitIdentity,
              status: 'waiting_preview',
              expiresAtMs: streamExpiresAt.getTime(),
            },
          })
          .catch(() => undefined);
      }

      return reply.send(
        FieldGuestJoinResponseSchema.parse({
          guestId,
          sessionId: joined.sessionId,
          guestLabel,
          anonAlias: joined.anonAlias,
          status: 'waiting_preview',
          wsToken,
          expiresAt: streamExpiresAt.toISOString(),
          livekit,
        }),
      );
    },
  );
}
