import { and, asc, count, desc, eq, gt, inArray, isNull, ne, or } from 'drizzle-orm';
import {
  auditLogs,
  communityAttachments,
  communityGroupMembers,
  communityGroupUserPrefs,
  communityGroups,
  communityMessages,
  communityPins,
  courseEnrollments,
  courses,
  users,
  type TenantTransaction,
} from '@comclass/db';
import { isCommunityGroupClosed } from '@comclass/db';
import {
  CommunityAttachmentSchema,
  CommunityGroupDetailSchema,
  CommunityGroupMemberSchema,
  CommunityGroupPrefSchema,
  CommunityGroupSchema,
  CommunityMessageSchema,
  CommunityPinSchema,
  type CommunityAttachment,
  type CommunityGroup,
  type CommunityGroupDetail,
  type CommunityGroupMember,
  type CommunityMessage,
  type CommunityPin,
  type CommunityServerMessage,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import type { AuthClaims } from '../auth/jwt.js';
import { readEffectiveModuleFlags } from '../m7-8/flags.js';

export interface CommunityRouteDeps {
  db: import('@comclass/db').Database;
  jwtSecret: string;
  media?: import('../media/service.js').MediaService;
  enqueueCommunityAttachment?: (input: { orgId: string; attachmentId: string }) => Promise<void>;
  publishCommunityEvent?: (groupId: string, event: CommunityServerMessage) => Promise<void>;
}

export type GroupRow = typeof communityGroups.$inferSelect;
export type MemberRow = typeof communityGroupMembers.$inferSelect;
export type MessageRow = typeof communityMessages.$inferSelect;
export type AttachmentRow = typeof communityAttachments.$inferSelect;
export type PinRow = typeof communityPins.$inferSelect;
export type PrefRow = typeof communityGroupUserPrefs.$inferSelect;

export function isCommunityOrgAdmin(auth: AuthClaims): boolean {
  return auth.role === 'org_admin' || auth.role === 'super_admin';
}

export async function requireCommunityEnabled(
  tx: TenantTransaction,
  orgId: string,
  courseId?: string | null,
): Promise<void> {
  const flags = await readEffectiveModuleFlags(tx, orgId, courseId);
  if (!flags.learning_community) {
    throw new AppError('NOT_FOUND', '學習交流社群功能未開啟', 404);
  }
}

export async function getGroupOrThrow(
  tx: TenantTransaction,
  orgId: string,
  groupId: string,
): Promise<GroupRow> {
  const rows = await tx
    .select()
    .from(communityGroups)
    .where(and(eq(communityGroups.orgId, orgId), eq(communityGroups.id, groupId)));
  const group = rows[0];
  if (!group) throw new AppError('NOT_FOUND', '找不到交流群組', 404);
  return group;
}

export async function getMembership(
  tx: TenantTransaction,
  groupId: string,
  userId: string,
): Promise<MemberRow> {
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

async function isCourseTeacher(
  tx: TenantTransaction,
  auth: AuthClaims,
  courseId: string,
): Promise<boolean> {
  const courseRows = await tx
    .select({ createdBy: courses.createdBy })
    .from(courses)
    .where(eq(courses.id, courseId));
  const course = courseRows[0];
  if (!course) return false;
  if (course.createdBy === auth.sub) return true;
  const enrollmentRows = await tx
    .select({ courseRole: courseEnrollments.courseRole })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courseEnrollments.userId, auth.sub),
      ),
    );
  const role = enrollmentRows[0]?.courseRole;
  return role === 'teacher' || role === 'co_teacher';
}

export async function resolveGroupAccess(
  tx: TenantTransaction,
  auth: AuthClaims,
  groupId: string,
): Promise<{ group: GroupRow; member: MemberRow; isTeacher: boolean }> {
  const group = await getGroupOrThrow(tx, auth.orgId, groupId);
  const member = await getMembership(tx, group.id, auth.sub);
  await requireCommunityEnabled(tx, auth.orgId, group.courseId);
  const isTeacher =
    member.memberRole === 'teacher' ||
    isCommunityOrgAdmin(auth) ||
    (group.courseId ? await isCourseTeacher(tx, auth, group.courseId) : false);
  return { group, member, isTeacher };
}

export function isGroupClosed(group: Pick<GroupRow, 'autoCloseAt'>, now = new Date()): boolean {
  return isCommunityGroupClosed(group, now);
}

export function assertGroupWritable(group: Pick<GroupRow, 'autoCloseAt'>): void {
  if (isGroupClosed(group)) {
    throw new AppError('CONFLICT', '群組已到期關閉，僅可檢視', 409);
  }
}

export function assertCanPost(
  group: Pick<GroupRow, 'autoCloseAt' | 'mode'>,
  isTeacher: boolean,
): void {
  assertGroupWritable(group);
  if (group.mode === 'announcement' && !isTeacher) {
    throw new AppError('FORBIDDEN', '公告模式僅教師可發言', 403);
  }
}

export async function loadUsersMap(
  tx: TenantTransaction,
  userIds: string[],
): Promise<Map<string, { displayName: string; role: string }>> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: users.id, displayName: users.displayName, role: users.role })
    .from(users)
    .where(inArray(users.id, uniqueIds));
  return new Map(rows.map((row) => [row.id, { displayName: row.displayName, role: row.role }]));
}

export async function loadMemberRolesMap(
  tx: TenantTransaction,
  groupId: string,
): Promise<Map<string, 'teacher' | 'student'>> {
  const rows = await tx
    .select({ userId: communityGroupMembers.userId, memberRole: communityGroupMembers.memberRole })
    .from(communityGroupMembers)
    .where(eq(communityGroupMembers.groupId, groupId));
  return new Map(rows.map((row) => [row.userId, row.memberRole]));
}

export async function loadGroupMembers(
  tx: TenantTransaction,
  groupId: string,
): Promise<CommunityGroupMember[]> {
  const rows = await tx
    .select({
      userId: communityGroupMembers.userId,
      memberRole: communityGroupMembers.memberRole,
      displayName: users.displayName,
    })
    .from(communityGroupMembers)
    .leftJoin(users, eq(users.id, communityGroupMembers.userId))
    .where(eq(communityGroupMembers.groupId, groupId))
    .orderBy(asc(communityGroupMembers.joinedAt));
  return rows.map((row) =>
    CommunityGroupMemberSchema.parse({
      userId: row.userId,
      displayName: row.displayName ?? '已移除成員',
      memberRole: row.memberRole,
    }),
  );
}

export async function loadPins(
  tx: TenantTransaction,
  groupId: string,
  usersMap?: Map<string, { displayName: string; role: string }>,
): Promise<CommunityPin[]> {
  const rows = await tx
    .select()
    .from(communityPins)
    .where(eq(communityPins.groupId, groupId))
    .orderBy(desc(communityPins.createdAt));
  const map = usersMap ?? (await loadUsersMap(tx, rows.map((row) => row.pinnedByUserId)));
  return rows.map((row) =>
    CommunityPinSchema.parse({
      id: row.id,
      groupId: row.groupId,
      targetType: row.targetType,
      targetMessageId: row.targetMessageId,
      targetAttachmentId: row.targetAttachmentId,
      pinnedByUserId: row.pinnedByUserId,
      pinnedByDisplayName: map.get(row.pinnedByUserId)?.displayName ?? '已移除成員',
      pinnedByRole: row.pinnedByRole,
      createdAt: row.createdAt.toISOString(),
    }),
  );
}

export function buildAttachmentDto(
  row: AttachmentRow,
  uploaderDisplayName: string,
  pinId: string | null,
): CommunityAttachment {
  return CommunityAttachmentSchema.parse({
    id: row.id,
    groupId: row.groupId,
    messageId: row.messageId,
    uploaderUserId: row.uploaderUserId,
    uploaderDisplayName,
    kind: row.kind,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    durationMs: row.durationMs,
    status: row.status,
    exifStripped: row.exifStripped,
    pinId,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
  });
}

export function buildMessageDto(
  row: MessageRow,
  input: {
    attachments: AttachmentRow[];
    usersMap: Map<string, { displayName: string; role: string }>;
    memberRoles: Map<string, 'teacher' | 'student'>;
    messagePins: Map<string, string>;
    attachmentPins: Map<string, string>;
  },
): CommunityMessage {
  const deleted = row.deletedAt !== null;
  const isSystem = row.kind === 'system';
  const senderDisplayName = isSystem
    ? '系統'
    : row.senderUserId
      ? input.usersMap.get(row.senderUserId)?.displayName ?? '已移除成員'
      : '系統';
  const senderRole = isSystem
    ? 'system'
    : row.senderUserId
      ? input.memberRoles.get(row.senderUserId) ??
        (input.usersMap.get(row.senderUserId)?.role === 'teacher' ||
        input.usersMap.get(row.senderUserId)?.role === 'org_admin'
          ? 'teacher'
          : 'student')
      : 'system';
  const attachments = deleted
    ? []
    : input.attachments.map((attachment) =>
        buildAttachmentDto(
          attachment,
          input.usersMap.get(attachment.uploaderUserId)?.displayName ?? '已移除成員',
          input.attachmentPins.get(attachment.id) ?? null,
        ),
      );
  return CommunityMessageSchema.parse({
    id: row.id,
    groupId: row.groupId,
    senderUserId: row.senderUserId,
    senderDisplayName,
    senderRole,
    kind: row.kind,
    content: deleted ? '' : row.content,
    attachments,
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    pinId: deleted ? null : input.messagePins.get(row.id) ?? null,
  });
}

export async function loadMessageDto(
  tx: TenantTransaction,
  row: MessageRow,
  context?: {
    usersMap?: Map<string, { displayName: string; role: string }>;
    memberRoles?: Map<string, 'teacher' | 'student'>;
    pins?: CommunityPin[];
  },
): Promise<CommunityMessage> {
  const attachments = await tx
    .select()
    .from(communityAttachments)
    .where(eq(communityAttachments.messageId, row.id));
  const pins = context?.pins ?? (await loadPins(tx, row.groupId));
  const userIds = [
    ...(row.senderUserId ? [row.senderUserId] : []),
    ...attachments.map((item) => item.uploaderUserId),
    ...pins.map((pin) => pin.pinnedByUserId),
  ];
  const usersMap = context?.usersMap ?? (await loadUsersMap(tx, userIds));
  const memberRoles = context?.memberRoles ?? (await loadMemberRolesMap(tx, row.groupId));
  const messagePins = new Map<string, string>();
  const attachmentPins = new Map<string, string>();
  for (const pin of pins) {
    if (pin.targetMessageId) messagePins.set(pin.targetMessageId, pin.id);
    if (pin.targetAttachmentId) attachmentPins.set(pin.targetAttachmentId, pin.id);
  }
  return buildMessageDto(row, {
    attachments,
    usersMap,
    memberRoles,
    messagePins,
    attachmentPins,
  });
}

export async function loadMessageDtos(
  tx: TenantTransaction,
  groupId: string,
  rows: MessageRow[],
): Promise<CommunityMessage[]> {
  if (rows.length === 0) return [];
  const messageIds = rows.map((row) => row.id);
  const attachments = await tx
    .select()
    .from(communityAttachments)
    .where(
      and(
        eq(communityAttachments.groupId, groupId),
        inArray(communityAttachments.messageId, messageIds),
      ),
    );
  const attachmentsByMessage = new Map<string, AttachmentRow[]>();
  for (const attachment of attachments) {
    if (!attachment.messageId) continue;
    const list = attachmentsByMessage.get(attachment.messageId) ?? [];
    list.push(attachment);
    attachmentsByMessage.set(attachment.messageId, list);
  }
  const pins = await loadPins(tx, groupId);
  const userIds = [
    ...rows.map((row) => row.senderUserId).filter((id): id is string => Boolean(id)),
    ...attachments.map((item) => item.uploaderUserId),
    ...pins.map((pin) => pin.pinnedByUserId),
  ];
  const usersMap = await loadUsersMap(tx, userIds);
  const memberRoles = await loadMemberRolesMap(tx, groupId);
  const messagePins = new Map<string, string>();
  const attachmentPins = new Map<string, string>();
  for (const pin of pins) {
    if (pin.targetMessageId) messagePins.set(pin.targetMessageId, pin.id);
    if (pin.targetAttachmentId) attachmentPins.set(pin.targetAttachmentId, pin.id);
  }
  return rows.map((row) =>
    buildMessageDto(row, {
      attachments: attachmentsByMessage.get(row.id) ?? [],
      usersMap,
      memberRoles,
      messagePins,
      attachmentPins,
    }),
  );
}

export async function buildGroupDto(
  tx: TenantTransaction,
  auth: AuthClaims,
  group: GroupRow,
  member: MemberRow,
  prefRow?: PrefRow | null,
): Promise<CommunityGroup> {
  const [memberCountRow] = await tx
    .select({ value: count() })
    .from(communityGroupMembers)
    .where(eq(communityGroupMembers.groupId, group.id));
  const [unreadRow] = await tx
    .select({ value: count() })
    .from(communityMessages)
    .where(
      and(
        eq(communityMessages.groupId, group.id),
        gt(communityMessages.createdAt, member.lastReadAt),
        isNull(communityMessages.deletedAt),
        or(
          isNull(communityMessages.senderUserId),
          ne(communityMessages.senderUserId, auth.sub),
        ),
      ),
    );
  const lastMessageRows = await tx
    .select()
    .from(communityMessages)
    .where(and(eq(communityMessages.groupId, group.id), isNull(communityMessages.deletedAt)))
    .orderBy(desc(communityMessages.createdAt))
    .limit(1);
  const lastMessageRow = lastMessageRows[0];
  let lastMessage: CommunityGroup['lastMessage'] = null;
  if (lastMessageRow) {
    const senderMap = await loadUsersMap(
      tx,
      lastMessageRow.senderUserId ? [lastMessageRow.senderUserId] : [],
    );
    lastMessage = {
      id: lastMessageRow.id,
      content: lastMessageRow.kind === 'system' ? lastMessageRow.content : lastMessageRow.content,
      senderDisplayName:
        lastMessageRow.kind === 'system'
          ? '系統'
          : lastMessageRow.senderUserId
            ? senderMap.get(lastMessageRow.senderUserId)?.displayName ?? '已移除成員'
            : '系統',
      createdAt: lastMessageRow.createdAt.toISOString(),
    };
  }
  const announcementRows = await tx
    .select({
      id: communityMessages.id,
      content: communityMessages.content,
      createdAt: communityMessages.createdAt,
      senderUserId: communityMessages.senderUserId,
    })
    .from(communityPins)
    .innerJoin(
      communityMessages,
      eq(communityMessages.id, communityPins.targetMessageId),
    )
    .where(
      and(
        eq(communityPins.groupId, group.id),
        eq(communityPins.targetType, 'message'),
        eq(communityMessages.kind, 'announcement'),
        isNull(communityMessages.deletedAt),
      ),
    )
    .orderBy(desc(communityPins.createdAt))
    .limit(1);
  const announcementRow = announcementRows[0];
  let pinnedAnnouncement: CommunityGroup['pinnedAnnouncement'] = null;
  if (announcementRow) {
    const senderMap = await loadUsersMap(
      tx,
      announcementRow.senderUserId ? [announcementRow.senderUserId] : [],
    );
    pinnedAnnouncement = {
      id: announcementRow.id,
      content: announcementRow.content,
      senderDisplayName: announcementRow.senderUserId
        ? senderMap.get(announcementRow.senderUserId)?.displayName ?? '已移除成員'
        : '系統',
      createdAt: announcementRow.createdAt.toISOString(),
    };
  }
  const prefs = CommunityGroupPrefSchema.parse({
    groupId: group.id,
    sortOrder: prefRow?.sortOrder ?? 0,
    stickyNoteText: prefRow?.stickyNoteText ?? null,
    stickyNoteColor: prefRow?.stickyNoteColor ?? null,
    updatedAt: (prefRow?.updatedAt ?? group.updatedAt).toISOString(),
  });
  return CommunityGroupSchema.parse({
    id: group.id,
    name: group.name,
    kind: group.kind,
    courseId: group.courseId,
    sessionId: group.sessionId,
    mode: group.mode,
    autoCloseAt: group.autoCloseAt?.toISOString() ?? null,
    isClosed: isGroupClosed(group),
    memberCount: Number(memberCountRow?.value ?? 0),
    myRole: member.memberRole,
    unreadCount: Number(unreadRow?.value ?? 0),
    lastMessage,
    pinnedAnnouncement,
    prefs,
  });
}

export async function buildGroupDetail(
  tx: TenantTransaction,
  auth: AuthClaims,
  group: GroupRow,
  member: MemberRow,
  prefRow?: PrefRow | null,
): Promise<CommunityGroupDetail> {
  const base = await buildGroupDto(tx, auth, group, member, prefRow);
  const pins = await loadPins(tx, group.id);
  const members = await loadGroupMembers(tx, group.id);
  return CommunityGroupDetailSchema.parse({ ...base, pins, members });
}

export async function writeCommunityAudit(
  tx: TenantTransaction,
  auth: AuthClaims,
  action: string,
  targetType: string,
  targetId: string,
  meta: Record<string, unknown> = {},
): Promise<void> {
  await tx.insert(auditLogs).values({
    orgId: auth.orgId,
    actorUserId: auth.sub,
    action,
    targetType,
    targetId,
    metaJson: meta,
  });
}

export function publishCommunityEvent(
  deps: Pick<CommunityRouteDeps, 'publishCommunityEvent'>,
  groupId: string,
  event: CommunityServerMessage,
): void {
  if (!deps.publishCommunityEvent) return;
  void deps.publishCommunityEvent(groupId, event).catch((error) => {
    console.error('community event publish failed', error);
  });
}
