import { and, eq, inArray } from 'drizzle-orm';
import {
  communityAttachments,
  communityGroupMembers,
  communityGroups,
  communityMessages,
  communityPins,
  insertCommunityMessage,
  moduleFlags,
  users,
  withTenantContext,
} from '@comclass/db';
import type { Database } from '@comclass/db';
import {
  CommunityAttachmentSchema,
  CommunityMessageSchema,
  DEFAULT_MODULE_FLAGS,
  ModuleFlagsPatchSchema,
  ModuleFlagsSchema,
} from '@comclass/contracts';
import type { CommunityMessage } from '@comclass/contracts';

export type CommunityAuthorizeInput = {
  sub: string;
  orgId: string;
  role: string;
  groupId: string;
};

export type CommunityAuthorizeResult =
  | {
      allowed: true;
      orgId: string;
      groupId: string;
      userId: string;
      memberRole: 'teacher' | 'student';
      displayName: string;
      mode: 'discussion' | 'announcement';
      isClosed: boolean;
    }
  | { allowed: false; reason: 'NOT_FOUND' | 'FORBIDDEN' };

export type CommunityPersistInput = {
  orgId: string;
  groupId: string;
  senderUserId: string;
  senderDisplayName: string;
  senderRole: 'teacher' | 'student';
  clientMutationId: string;
  content?: string;
  attachmentIds?: string[];
};

export type CommunityPersistResult =
  | { ok: true; message: CommunityMessage; created: boolean }
  | { ok: false; code: string; message: string };

async function readEffectiveFlags(
  tx: Parameters<Parameters<typeof withTenantContext>[2]>[0],
  orgId: string,
  courseId: string | null,
) {
  const orgRows = await tx
    .select({ flags: moduleFlags.flags })
    .from(moduleFlags)
    .where(and(eq(moduleFlags.orgId, orgId), eq(moduleFlags.scope, 'org')));
  const orgPatch = ModuleFlagsPatchSchema.parse(orgRows[0]?.flags ?? {});
  const orgFlags = ModuleFlagsSchema.parse({ ...DEFAULT_MODULE_FLAGS, ...orgPatch });
  if (!courseId) return orgFlags;
  const courseRows = await tx
    .select({ flags: moduleFlags.flags })
    .from(moduleFlags)
    .where(
      and(
        eq(moduleFlags.orgId, orgId),
        eq(moduleFlags.scope, 'course'),
        eq(moduleFlags.courseId, courseId),
      ),
    );
  const coursePatch = ModuleFlagsPatchSchema.parse(courseRows[0]?.flags ?? {});
  return ModuleFlagsSchema.parse({ ...orgFlags, ...coursePatch });
}

export function createCommunityAuthorizer(db: Database) {
  return async (input: CommunityAuthorizeInput): Promise<CommunityAuthorizeResult> =>
    withTenantContext(db, { orgId: input.orgId, userId: input.sub }, async (tx) => {
      const groupRows = await tx
        .select()
        .from(communityGroups)
        .where(
          and(
            eq(communityGroups.orgId, input.orgId),
            eq(communityGroups.id, input.groupId),
          ),
        );
      const group = groupRows[0];
      if (!group) return { allowed: false, reason: 'NOT_FOUND' as const };
      const memberRows = await tx
        .select()
        .from(communityGroupMembers)
        .where(
          and(
            eq(communityGroupMembers.groupId, group.id),
            eq(communityGroupMembers.userId, input.sub),
          ),
        );
      const member = memberRows[0];
      if (!member) return { allowed: false, reason: 'NOT_FOUND' as const };
      const flags = await readEffectiveFlags(tx, input.orgId, group.courseId);
      if (!flags.learning_community) {
        return { allowed: false, reason: 'NOT_FOUND' as const };
      }
      const userRows = await tx
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, input.sub));
      return {
        allowed: true as const,
        orgId: input.orgId,
        groupId: group.id,
        userId: input.sub,
        memberRole: member.memberRole,
        displayName: userRows[0]?.displayName ?? '成員',
        mode: group.mode,
        isClosed: group.autoCloseAt !== null && group.autoCloseAt.getTime() <= Date.now(),
      };
    });
}

async function buildMessageDto(
  tx: Parameters<Parameters<typeof withTenantContext>[2]>[0],
  row: typeof communityMessages.$inferSelect,
): Promise<CommunityMessage> {
  const attachments = await tx
    .select()
    .from(communityAttachments)
    .where(eq(communityAttachments.messageId, row.id));
  const pins = await tx
    .select()
    .from(communityPins)
    .where(eq(communityPins.groupId, row.groupId));
  const userIds = [
    ...(row.senderUserId ? [row.senderUserId] : []),
    ...attachments.map((item) => item.uploaderUserId),
    ...pins.map((pin) => pin.pinnedByUserId),
  ];
  const uniqueIds = [...new Set(userIds)];
  const userRows = uniqueIds.length
    ? await tx
        .select({ id: users.id, displayName: users.displayName, role: users.role })
        .from(users)
        .where(inArray(users.id, uniqueIds))
    : [];
  const userMap = new Map(
    userRows.map((user) => [user.id, { displayName: user.displayName, role: user.role }]),
  );
  const memberRows = await tx
    .select({ userId: communityGroupMembers.userId, memberRole: communityGroupMembers.memberRole })
    .from(communityGroupMembers)
    .where(eq(communityGroupMembers.groupId, row.groupId));
  const memberRoles = new Map(memberRows.map((m) => [m.userId, m.memberRole]));
  const messagePin = pins.find((pin) => pin.targetMessageId === row.id);
  const attachmentPins = new Map<string, string>();
  for (const pin of pins) {
    if (pin.targetAttachmentId) attachmentPins.set(pin.targetAttachmentId, pin.id);
  }
  const deleted = row.deletedAt !== null;
  const isSystem = row.kind === 'system';
  const senderDisplayName = isSystem
    ? '系統'
    : row.senderUserId
      ? userMap.get(row.senderUserId)?.displayName ?? '已移除成員'
      : '系統';
  const senderRole = isSystem
    ? 'system'
    : row.senderUserId
      ? memberRoles.get(row.senderUserId) ?? 'student'
      : 'system';
  return CommunityMessageSchema.parse({
    id: row.id,
    groupId: row.groupId,
    senderUserId: row.senderUserId,
    senderDisplayName,
    senderRole,
    kind: row.kind,
    content: deleted ? '' : row.content,
    attachments: deleted
      ? []
      : attachments.map((attachment) =>
          CommunityAttachmentSchema.parse({
            id: attachment.id,
            groupId: attachment.groupId,
            messageId: attachment.messageId,
            uploaderUserId: attachment.uploaderUserId,
            uploaderDisplayName:
              userMap.get(attachment.uploaderUserId)?.displayName ?? '已移除成員',
            kind: attachment.kind,
            fileName: attachment.fileName,
            mimeType: attachment.mimeType,
            sizeBytes: attachment.sizeBytes,
            durationMs: attachment.durationMs,
            status: attachment.status,
            exifStripped: attachment.exifStripped,
            pinId: attachmentPins.get(attachment.id) ?? null,
            createdAt: attachment.createdAt.toISOString(),
            expiresAt: attachment.expiresAt?.toISOString() ?? null,
          }),
        ),
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    pinId: deleted ? null : messagePin?.id ?? null,
  });
}

export function createCommunityMessagePersister(db: Database) {
  return async (input: CommunityPersistInput): Promise<CommunityPersistResult> =>
    withTenantContext(db, { orgId: input.orgId, userId: input.senderUserId }, async (tx) => {
      const attachmentIds = [...new Set(input.attachmentIds ?? [])];
      let attachments: Array<typeof communityAttachments.$inferSelect> = [];
      if (attachmentIds.length > 0) {
        attachments = await tx
          .select()
          .from(communityAttachments)
          .where(
            and(
              eq(communityAttachments.groupId, input.groupId),
              inArray(communityAttachments.id, attachmentIds),
            ),
          );
        if (attachments.length !== attachmentIds.length) {
          return { ok: false as const, code: 'VALIDATION_ERROR', message: '部分附件不存在' };
        }
        for (const attachment of attachments) {
          if (attachment.uploaderUserId !== input.senderUserId) {
            return { ok: false as const, code: 'FORBIDDEN', message: '不可引用他人的附件' };
          }
          if (attachment.messageId !== null) {
            return { ok: false as const, code: 'CONFLICT', message: '附件已綁定其他訊息' };
          }
          if (attachment.status === 'failed') {
            return { ok: false as const, code: 'CONFLICT', message: '附件掃描失敗，不可發送' };
          }
          if (attachment.status === 'deleted' || attachment.status === 'quarantined') {
            return { ok: false as const, code: 'CONFLICT', message: '附件狀態不可使用' };
          }
        }
      }
      const content = input.content?.trim() || (attachmentIds.length > 0 ? '（附件）' : '');
      if (!content) {
        return { ok: false as const, code: 'VALIDATION_ERROR', message: '訊息需有文字內容或附件' };
      }
      const inserted = await insertCommunityMessage(tx, {
        orgId: input.orgId,
        groupId: input.groupId,
        senderUserId: input.senderUserId,
        kind: 'message',
        content,
        clientMutationId: input.clientMutationId,
      });
      if (inserted.created) {
        if (attachmentIds.length > 0) {
          await tx
            .update(communityAttachments)
            .set({ messageId: inserted.message.id, updatedAt: new Date() })
            .where(
              and(
                eq(communityAttachments.groupId, input.groupId),
                inArray(communityAttachments.id, attachmentIds),
              ),
            );
        }
        await tx
          .update(communityGroups)
          .set({ updatedAt: new Date() })
          .where(eq(communityGroups.id, input.groupId));
      }
      const message = await buildMessageDto(tx, inserted.message);
      return { ok: true as const, message, created: inserted.created };
    });
}

