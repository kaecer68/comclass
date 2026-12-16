import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  aiAuditEvents,
  aiArtifacts,
  assignmentDistributions,
  assignmentGroupMembers,
  assignmentGroups,
  assignments,
  auditLogs,
  courseEnrollments,
  courses,
  gradeEntries,
  parentStudentLinks,
  peerReviewAssignments,
  peerReviews,
  sessions,
  submissions,
  submissionVersions,
  users,
  withTenantContext,
  type Database,
  type TenantTransaction,
} from '@comclass/db';
import {
  AiDraftAssignmentOutputSchema,
  AiPregradeDraftSchema,
  AnnotationPinSchema,
  AssignmentAttachmentSchema,
  AssignmentDistributionSchema,
  AssignmentSchema,
  buildDefaultRubricSnapshot,
  RubricSelectionMapSchema,
  RubricSnapshotSchema,
  SubmissionVersionSchema,
  type AiPregradeDraft,
  type AnnotationPin,
  type Assignment,
  type AssignmentAttachment,
  type AssignmentDistribution,
  type RubricSelectionMap,
  type RubricSnapshot,
  type SubmissionVersion,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import type { AuthClaims } from '../auth/jwt.js';
import { readEffectiveModuleFlags } from '../m7-8/flags.js';
import type { MediaService } from '../media/service.js';
import type { LlmClient } from '../ai/llm.js';

export interface AssignmentRouteDeps {
  db: Database;
  jwtSecret: string;
  media?: MediaService;
  llm?: LlmClient | null;
  enqueueSubmissionScan?: (input: { orgId: string; versionId: string }) => Promise<void>;
  enqueueAssignmentAttachmentScan?: (input: { orgId: string; assignmentId: string; attachmentId: string }) => Promise<void>;
}

export type AssignmentRow = typeof assignments.$inferSelect;
export type DistributionRow = typeof assignmentDistributions.$inferSelect;
export type SubmissionRow = typeof submissions.$inferSelect;
export type VersionRow = typeof submissionVersions.$inferSelect;
export type GradeEntryRow = typeof gradeEntries.$inferSelect;
export type AssignmentGroupRow = typeof assignmentGroups.$inferSelect;
export type PeerReviewAssignmentRow = typeof peerReviewAssignments.$inferSelect;
export type PeerReviewRow = typeof peerReviews.$inferSelect;

export function isOrgAdmin(auth: AuthClaims): boolean {
  return auth.role === 'org_admin' || auth.role === 'super_admin';
}

export async function requireCourseTeacher(
  tx: TenantTransaction,
  auth: AuthClaims,
  courseId: string,
): Promise<typeof courses.$inferSelect> {
  const rows = await tx.select().from(courses).where(eq(courses.id, courseId));
  const course = rows[0];
  if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
  if (isOrgAdmin(auth) || course.createdBy === auth.sub) return course;
  const enrollments = await tx
    .select({ courseRole: courseEnrollments.courseRole })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courseEnrollments.userId, auth.sub),
      ),
    );
  if (enrollments[0]?.courseRole === 'teacher' || enrollments[0]?.courseRole === 'co_teacher') {
    return course;
  }
  throw new AppError('FORBIDDEN', '僅授課教師可存取此班級作業', 403);
}

export async function requireStudentEnrolled(
  tx: TenantTransaction,
  auth: AuthClaims,
  courseId: string,
): Promise<void> {
  if (auth.role !== 'student') {
    throw new AppError('FORBIDDEN', '僅學生可執行此操作', 403);
  }
  const rows = await tx
    .select({ id: courseEnrollments.id })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courseEnrollments.userId, auth.sub),
        eq(courseEnrollments.courseRole, 'student'),
      ),
    );
  if (!rows[0]) throw new AppError('NOT_FOUND', '找不到班級', 404);
}

export async function getEnrolledStudents(
  tx: TenantTransaction,
  courseId: string,
): Promise<Array<{ studentId: string; displayName: string }>> {
  const rows = await tx
    .select({ studentId: users.id, displayName: users.displayName })
    .from(courseEnrollments)
    .innerJoin(users, eq(users.id, courseEnrollments.userId))
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        eq(courseEnrollments.courseRole, 'student'),
      ),
    )
    .orderBy(asc(users.displayName), asc(users.id));
  return rows;
}

export async function loadUsersMap(
  tx: TenantTransaction,
  userIds: string[],
): Promise<Map<string, { displayName: string; email: string }>> {
  if (userIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: users.id, displayName: users.displayName, email: users.email })
    .from(users)
    .where(inArray(users.id, userIds));
  return new Map(rows.map((row) => [row.id, { displayName: row.displayName, email: row.email }]));
}

export async function readFlags(tx: TenantTransaction, orgId: string, courseId?: string | null) {
  return readEffectiveModuleFlags(tx, orgId, courseId ?? undefined);
}

export function assertFlagEnabled(
  flags: Record<string, boolean>,
  key: 'ai_tutor' | 'peer_review' | 'portfolio_draft' | 'parent_digest',
  message: string,
): void {
  if (!flags[key]) throw new AppError('NOT_FOUND', message, 404);
}

export function parseRubricSnapshot(value: unknown): RubricSnapshot | null {
  if (!value) return null;
  const parsed = RubricSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseAttachments(value: unknown): AssignmentAttachment[] {
  if (!Array.isArray(value)) return [];
  const items: AssignmentAttachment[] = [];
  for (const item of value) {
    const parsed = AssignmentAttachmentSchema.safeParse(item);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

export function toDistributionDto(
  row: DistributionRow,
  courseName?: string | null,
): AssignmentDistribution {
  return AssignmentDistributionSchema.parse({
    id: row.id,
    assignmentId: row.assignmentId,
    courseId: row.courseId,
    courseName: courseName ?? null,
    dueAt: row.dueAt.toISOString(),
    allowLate: row.allowLate,
    gradesPublishedAt: row.gradesPublishedAt?.toISOString() ?? null,
    peerReviewDueAt: row.peerReviewDueAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

export function toAssignmentDto(
  row: AssignmentRow,
  distributions: AssignmentDistribution[],
): Assignment {
  return AssignmentSchema.parse({
    id: row.id,
    orgId: row.orgId,
    teacherId: row.teacherId,
    lessonId: row.lessonId,
    title: row.title,
    unitName: row.unitName,
    description: row.description,
    attachments: parseAttachments(row.attachments),
    competencyTags: Array.isArray(row.competencyTags) ? row.competencyTags : [],
    submissionMode: row.submissionMode,
    gradingMode: row.gradingMode,
    maxScore: Number(row.maxScore),
    rubricSnapshot: parseRubricSnapshot(row.rubricSnapshot),
    showRubricToStudents: row.showRubricToStudents,
    peerReviewEnabled: row.peerReviewEnabled,
    peerReviewCount: row.peerReviewCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    distributions,
  });
}

export function toVersionDto(row: VersionRow): SubmissionVersion {
  const annotationParsed = AnnotationPinSchema.array().safeParse(row.annotations ?? []);
  const annotations: AnnotationPin[] = annotationParsed.success ? annotationParsed.data : [];
  const rotation = row.rotationDeg === 90 || row.rotationDeg === 180 || row.rotationDeg === 270
    ? row.rotationDeg
    : 0;
  return SubmissionVersionSchema.parse({
    id: row.id,
    submissionId: row.submissionId,
    versionNo: row.versionNo,
    uploadedBy: row.uploadedBy,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSizeBytes: Number(row.fileSizeBytes),
    contentSha256: row.contentSha256,
    scanStatus: row.scanStatus,
    scannedAt: row.scannedAt?.toISOString() ?? null,
    previewText: row.previewText,
    studentNote: row.studentNote,
    rotationDeg: rotation,
    annotations,
    exifStripped: row.exifStripped,
    createdAt: row.createdAt.toISOString(),
  });
}

export function parseRubricSelections(value: unknown): RubricSelectionMap {
  const parsed = RubricSelectionMapSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : {};
}

export function parseAiPregrade(value: unknown): AiPregradeDraft | null {
  if (!value) return null;
  const parsed = AiPregradeDraftSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeBaseScore(input: {
  gradingMode: 'none' | 'points' | 'four_level';
  maxScore: number;
  rubricSnapshot: RubricSnapshot | null;
  rubricSelections: RubricSelectionMap;
  explicitBaseScore?: number | null;
}): number | null {
  if (input.gradingMode === 'none') return null;
  if (input.explicitBaseScore !== undefined && input.explicitBaseScore !== null) {
    return round2(input.explicitBaseScore);
  }
  if (input.gradingMode === 'points') return null;
  const snapshot = input.rubricSnapshot;
  if (!snapshot || snapshot.criteria.length === 0) return null;
  const selectedValues = Object.values(input.rubricSelections);
  if (selectedValues.length === 0) return null;
  let maxLevelScore = 0;
  for (const criterion of snapshot.criteria) {
    for (const level of criterion.levels) {
      if (level.score > maxLevelScore) maxLevelScore = level.score;
    }
  }
  if (maxLevelScore <= 0) return null;
  const total = selectedValues.reduce((sum, item) => sum + item.score, 0);
  const maxTotal = snapshot.criteria.length * maxLevelScore;
  return round2((total / maxTotal) * input.maxScore);
}

export async function writeAudit(
  tx: TenantTransaction,
  auth: AuthClaims,
  action: string,
  targetType: string,
  targetId: string,
  meta: Record<string, unknown>,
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

export async function writeAiAudit(
  db: Database,
  input: {
    orgId: string;
    userId: string;
    eventType: string;
    taskKey: string;
    model: string | null;
    decision: string;
    reason: string;
    inputText: string;
    outputText: string;
  },
): Promise<void> {
  const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
  await withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    await tx.insert(aiAuditEvents).values({
      orgId: input.orgId,
      userId: input.userId,
      eventType: input.eventType,
      taskKey: input.taskKey,
      model: input.model,
      decision: input.decision,
      reason: input.reason,
      inputHash: hash(input.inputText),
      outputHash: hash(input.outputText),
    });
  });
}

export async function isApprovedParent(
  tx: TenantTransaction,
  orgId: string,
  parentUserId: string,
  studentUserId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: parentStudentLinks.id })
    .from(parentStudentLinks)
    .where(
      and(
        eq(parentStudentLinks.orgId, orgId),
        eq(parentStudentLinks.parentUserId, parentUserId),
        eq(parentStudentLinks.studentUserId, studentUserId),
        eq(parentStudentLinks.status, 'approved'),
      ),
    );
  return Boolean(rows[0]);
}

export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function buildFallbackAiDraft(input: {
  unitName: string;
  subject?: string;
  gradeBand?: string;
  notes?: string;
}) {
  const subject = input.subject?.trim() || '本單元';
  return AiDraftAssignmentOutputSchema.parse({
    suggestedTitle: `${input.unitName}學習任務`,
    suggestedDescription: `請完成「${input.unitName}」探究任務，並依評分規準檢視自己的成果。${input.notes ? `\n補充說明：${input.notes}` : ''}`,
    competencyTags: ['自主行動', '溝通互動', '社會參與'],
    rubricSnapshot: buildDefaultRubricSnapshot(subject),
  });
}

export async function getLatestVersion(
  tx: TenantTransaction,
  submissionId: string,
): Promise<VersionRow | null> {
  const rows = await tx
    .select()
    .from(submissionVersions)
    .where(eq(submissionVersions.submissionId, submissionId))
    .orderBy(desc(submissionVersions.versionNo))
    .limit(1);
  return rows[0] ?? null;
}

export async function getVersionsForSubmission(
  tx: TenantTransaction,
  submissionId: string,
): Promise<VersionRow[]> {
  return tx
    .select()
    .from(submissionVersions)
    .where(eq(submissionVersions.submissionId, submissionId))
    .orderBy(desc(submissionVersions.versionNo));
}

export async function findGroupForStudent(
  tx: TenantTransaction,
  distributionId: string,
  studentId: string,
): Promise<{ groupId: string; groupName: string } | null> {
  const rows = await tx
    .select({ groupId: assignmentGroups.id, groupName: assignmentGroups.groupName })
    .from(assignmentGroupMembers)
    .innerJoin(assignmentGroups, eq(assignmentGroups.id, assignmentGroupMembers.groupId))
    .where(
      and(
        eq(assignmentGroups.distributionId, distributionId),
        eq(assignmentGroupMembers.studentId, studentId),
      ),
    );
  return rows[0] ?? null;
}

export async function findSubmissionForStudent(
  tx: TenantTransaction,
  input: {
    distributionId: string;
    studentId: string;
    submissionMode: 'individual' | 'group';
  },
): Promise<{ submission: SubmissionRow; groupId: string | null; groupName: string | null } | null> {
  if (input.submissionMode === 'individual') {
    const rows = await tx
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.distributionId, input.distributionId),
          eq(submissions.studentId, input.studentId),
        ),
      );
    return rows[0] ? { submission: rows[0], groupId: null, groupName: null } : null;
  }
  const group = await findGroupForStudent(tx, input.distributionId, input.studentId);
  if (!group) return null;
  const rows = await tx
    .select()
    .from(submissions)
    .where(
      and(
        eq(submissions.distributionId, input.distributionId),
        eq(submissions.groupId, group.groupId),
      ),
    );
  return rows[0]
    ? { submission: rows[0], groupId: group.groupId, groupName: group.groupName }
    : null;
}

export async function getGroupMembers(
  tx: TenantTransaction,
  groupId: string,
): Promise<Array<{ studentId: string; isRepresentative: boolean }>> {
  return tx
    .select({
      studentId: assignmentGroupMembers.studentId,
      isRepresentative: assignmentGroupMembers.isRepresentative,
    })
    .from(assignmentGroupMembers)
    .where(eq(assignmentGroupMembers.groupId, groupId));
}

export async function getGroupMemberIds(
  tx: TenantTransaction,
  groupId: string,
): Promise<string[]> {
  const members = await getGroupMembers(tx, groupId);
  return members.map((member) => member.studentId);
}

export function getLatestReadyVersion(versions: VersionRow[]): VersionRow | null {
  return versions.find((version) => version.scanStatus === 'ready') ?? null;
}

export function makeBlindLabel(index: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const prefix = letters[index % letters.length] ?? 'A';
  const suffix = Math.floor(index / letters.length) + 1;
  return `作品 #${prefix}${suffix}`;
}

export function anonymizeFileName(fileName: string, blindLabel: string): string {
  const extIndex = fileName.lastIndexOf('.');
  const ext = extIndex >= 0 ? fileName.slice(extIndex) : '';
  const safeLabel = blindLabel.replace(/[^\p{L}\p{N}#-]+/gu, '_');
  return `${safeLabel}${ext}`;
}

export async function ensureGradeEntriesForDistribution(
  tx: TenantTransaction,
  input: { orgId: string; distributionId: string; courseId: string },
): Promise<void> {
  const students = await getEnrolledStudents(tx, input.courseId);
  if (students.length === 0) return;
  await tx
    .insert(gradeEntries)
    .values(
      students.map((student) => ({
        orgId: input.orgId,
        distributionId: input.distributionId,
        studentId: student.studentId,
        gradingStatus: 'ungraded' as const,
      })),
    )
    .onConflictDoNothing();
}

export function computeFilterCounts(rows: Array<{
  submissionId: string | null;
  submissionStatus: 'submitted' | 'returned' | null;
  gradingStatus: 'ungraded' | 'draft' | 'published';
}>): { all: number; pending: number; graded: number; returned: number; missing: number } {
  let pending = 0;
  let graded = 0;
  let returned = 0;
  let missing = 0;
  for (const row of rows) {
    if (!row.submissionId) {
      missing += 1;
    } else if (row.submissionStatus === 'returned') {
      returned += 1;
    } else if (row.gradingStatus === 'ungraded') {
      pending += 1;
    } else {
      graded += 1;
    }
  }
  return { all: rows.length, pending, graded, returned, missing };
}

export async function findSessionForAssignment(
  tx: TenantTransaction,
  input: { orgId: string; courseId: string; lessonId: string | null },
): Promise<{ id: string } | null> {
  if (input.lessonId) {
    const byLesson = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.orgId, input.orgId), eq(sessions.lessonId, input.lessonId)))
      .orderBy(desc(sessions.createdAt))
      .limit(1);
    if (byLesson[0]) return byLesson[0];
  }
  const byCourse = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.orgId, input.orgId), eq(sessions.courseId, input.courseId)))
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  return byCourse[0] ?? null;
}

export async function upsertPortfolioDraftFromAssignment(
  tx: TenantTransaction,
  input: {
    orgId: string;
    sessionId: string;
    courseId: string;
    studentUserId: string;
    assignmentId: string;
    contentJson: Record<string, unknown>;
  },
): Promise<{ artifactId: string; mode: 'created' | 'updated' | 'existing' }> {
  const existing = await tx
    .select()
    .from(aiArtifacts)
    .where(
      and(
        eq(aiArtifacts.orgId, input.orgId),
        eq(aiArtifacts.sessionId, input.sessionId),
        eq(aiArtifacts.studentUserId, input.studentUserId),
        eq(aiArtifacts.artifactType, 'portfolio_draft'),
      ),
    );
  if (existing[0]) {
    if (existing[0].status === 'draft') {
      await tx
        .update(aiArtifacts)
        .set({ contentJson: input.contentJson, updatedAt: new Date() })
        .where(eq(aiArtifacts.id, existing[0].id));
      return { artifactId: existing[0].id, mode: 'updated' };
    }
    return { artifactId: existing[0].id, mode: 'existing' };
  }
  const inserted = await tx
    .insert(aiArtifacts)
    .values({
      orgId: input.orgId,
      sessionId: input.sessionId,
      courseId: input.courseId,
      studentUserId: input.studentUserId,
      artifactType: 'portfolio_draft',
      status: 'draft',
      contentJson: input.contentJson,
      generationMode: 'template_fallback',
    })
    .returning({ id: aiArtifacts.id });
  return { artifactId: inserted[0]!.id, mode: 'created' };
}

export async function requireDistributionContext(
  tx: TenantTransaction,
  distributionId: string,
): Promise<{ distribution: DistributionRow; assignment: AssignmentRow; course: typeof courses.$inferSelect }> {
  const distRows = await tx
    .select()
    .from(assignmentDistributions)
    .where(eq(assignmentDistributions.id, distributionId));
  const distribution = distRows[0];
  if (!distribution) throw new AppError('NOT_FOUND', '找不到作業派發', 404);
  const assignmentRows = await tx
    .select()
    .from(assignments)
    .where(eq(assignments.id, distribution.assignmentId));
  const assignment = assignmentRows[0];
  if (!assignment) throw new AppError('NOT_FOUND', '找不到作業', 404);
  const courseRows = await tx.select().from(courses).where(eq(courses.id, distribution.courseId));
  const course = courseRows[0];
  if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
  return { distribution, assignment, course };
}

export async function requireTeacherDistribution(
  tx: TenantTransaction,
  auth: AuthClaims,
  distributionId: string,
): Promise<{ distribution: DistributionRow; assignment: AssignmentRow; course: typeof courses.$inferSelect }> {
  const context = await requireDistributionContext(tx, distributionId);
  await requireCourseTeacher(tx, auth, context.distribution.courseId);
  return context;
}

export async function getValidSubmissionsWithReadyVersion(
  tx: TenantTransaction,
  distributionId: string,
): Promise<Array<{ submission: SubmissionRow; version: VersionRow }>> {
  const subRows = await tx
    .select()
    .from(submissions)
    .where(eq(submissions.distributionId, distributionId));
  const result: Array<{ submission: SubmissionRow; version: VersionRow }> = [];
  for (const submission of subRows) {
    if (submission.status !== 'submitted') continue;
    const versions = await getVersionsForSubmission(tx, submission.id);
    const latest = getLatestReadyVersion(versions);
    if (latest) result.push({ submission, version: latest });
  }
  return result;
}

export async function countValidSubmissions(
  tx: TenantTransaction,
  distributionId: string,
): Promise<number> {
  const valid = await getValidSubmissionsWithReadyVersion(tx, distributionId);
  return valid.length;
}

export async function getDistributionRowsWithSubmissions(
  tx: TenantTransaction,
  distributionId: string,
): Promise<{
  distribution: DistributionRow;
  assignment: AssignmentRow;
  course: typeof courses.$inferSelect;
  students: Array<{ studentId: string; displayName: string }>;
  gradeRows: GradeEntryRow[];
  submissionsByStudent: Map<string, SubmissionRow>;
  versionsBySubmission: Map<string, VersionRow[]>;
  groups: Array<{ group: AssignmentGroupRow; memberIds: string[] }>;
}> {
  const { distribution, assignment, course } = await requireDistributionContext(tx, distributionId);
  await ensureGradeEntriesForDistribution(tx, {
    orgId: distribution.orgId,
    distributionId,
    courseId: distribution.courseId,
  });
  const students = await getEnrolledStudents(tx, distribution.courseId);
  const gradeRows = await tx
    .select()
    .from(gradeEntries)
    .where(eq(gradeEntries.distributionId, distributionId));
  const subRows = await tx
    .select()
    .from(submissions)
    .where(eq(submissions.distributionId, distributionId));
  const groupRows = await tx
    .select()
    .from(assignmentGroups)
    .where(eq(assignmentGroups.distributionId, distributionId));
  const groupMemberRows = groupRows.length
    ? await tx
        .select()
        .from(assignmentGroupMembers)
        .where(inArray(assignmentGroupMembers.groupId, groupRows.map((group) => group.id)))
    : [];
  const groupByStudent = new Map<string, string>();
  const groups = groupRows.map((group) => {
    const memberIds = groupMemberRows
      .filter((member) => member.groupId === group.id)
      .map((member) => member.studentId);
    for (const studentId of memberIds) groupByStudent.set(studentId, group.id);
    return { group, memberIds };
  });
  const versionsBySubmission = new Map<string, VersionRow[]>();
  for (const sub of subRows) {
    versionsBySubmission.set(sub.id, await getVersionsForSubmission(tx, sub.id));
  }
  const submissionsByStudent = new Map<string, SubmissionRow>();
  for (const student of students) {
    const groupId = groupByStudent.get(student.studentId);
    const sub =
      subRows.find((item) => item.studentId === student.studentId) ??
      (groupId ? subRows.find((item) => item.groupId === groupId) : undefined);
    if (!sub) continue;
    const versions = versionsBySubmission.get(sub.id) ?? [];
    if (versions.some((version) => version.scanStatus === 'ready')) {
      submissionsByStudent.set(student.studentId, sub);
    }
  }
  return {
    distribution,
    assignment,
    course,
    students,
    gradeRows,
    submissionsByStudent,
    versionsBySubmission,
    groups,
  };
}
