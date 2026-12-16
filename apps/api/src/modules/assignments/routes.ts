import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AiDraftAssignmentInputSchema,
  AssignmentAttachmentDownloadResponseSchema,
  AssignmentAttachmentInitResponseSchema,
  AssignmentAttachmentInitSchema,
  AiDraftAssignmentOutputSchema,
  AiDraftAssignmentResponseSchema,
  AiPregradeRequestSchema,
  AiPregradeResponseSchema,
  ASSIGNMENT_LIMITS,
  AssignmentSchema,
  CourseGradebookResponseSchema,
  CreateAssignmentSchema,
  CreateRubricTemplateSchema,
  ExcludePeerReviewResponseSchema,
  ExcludePeerReviewSchema,
  ExportAssignmentPortfolioResponseSchema,
  FinalizeSubmissionVersionResponseSchema,
  FinalizeSubmissionVersionSchema,
  OverrideGradeResponseSchema,
  OverrideScoreWithAuditSchema,
  ParentAssignmentsResponseSchema,
  PeerReviewAllocateResponseSchema,
  PublishGradesResponseSchema,
  RemindMissingResponseSchema,
  RemindMissingSchema,
  ReturnSubmissionResponseSchema,
  ReturnSubmissionSchema,
  RubricTemplateSchema,
  RubricTemplatesResponseSchema,
  RubricSelectionMapSchema,
  SaveGradeDraftResponseSchema,
  SaveGradeDraftSchema,
  StudentAssignmentDetailSchema,
  StudentAssignmentListItemSchema,
  StudentAssignmentsResponseSchema,
  StudentPeerReviewsResponseSchema,
  SubmissionDownloadResponseSchema,
  SubmissionVersionInitResponseSchema,
  SubmissionVersionInitSchema,
  SubmitPeerReviewResponseSchema,
  SubmitPeerReviewSchema,
  TeacherAssignmentListItemSchema,
  TeacherAssignmentsResponseSchema,
  TeacherDistributionDetailSchema,
  TeacherGradeRowSchema,
  TeacherPeerReviewSummarySchema,
  UpdatePreviewMarkupSchema,
  UpdateRubricTemplateSchema,
  buildDefaultRubricSnapshot,
  validateAssignmentSubmissionInput,
  type AiPregradeDraft,
} from '@comclass/contracts';
import {
  assignmentDistributions,
  assignmentGroupMembers,
  assignmentGroups,
  assignmentReminders,
  assignments,
  auditLogs,
  courseEnrollments,
  courses,
  gradeAuditLogs,
  gradeEntries,
  lessons,
  peerReviewAssignments,
  peerReviews,
  rubricTemplates,
  submissions,
  submissionVersions,
  users,
  withTenantContext,
  type TenantTransaction,
} from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import {
  anonymizeFileName,
  assertFlagEnabled,
  buildFallbackAiDraft,
  computeBaseScore,
  computeFilterCounts,
  countValidSubmissions,
  ensureGradeEntriesForDistribution,
  extractJsonObject,
  findGroupForStudent,
  findSessionForAssignment,
  findSubmissionForStudent,
  getDistributionRowsWithSubmissions,
  getEnrolledStudents,
  getGroupMemberIds,
  getGroupMembers,
  getLatestReadyVersion,
  getVersionsForSubmission,
  getValidSubmissionsWithReadyVersion,
  isApprovedParent,
  isOrgAdmin,
  loadUsersMap,
  makeBlindLabel,
  parseAiPregrade,
  parseAttachments,
  parseRubricSelections,
  parseRubricSnapshot,
  readFlags,
  requireCourseTeacher,
  requireDistributionContext,
  requireStudentEnrolled,
  requireTeacherDistribution,
  round2,
  toAssignmentDto,
  toDistributionDto,
  toVersionDto,
  upsertPortfolioDraftFromAssignment,
  writeAiAudit,
  writeAudit,
  type AssignmentRouteDeps,
  type DistributionRow,
  type GradeEntryRow,
  type SubmissionRow,
  type VersionRow,
} from './service.js';

const IdParamsSchema = z.object({ id: z.string().uuid() });
const DistParamsSchema = z.object({ distId: z.string().uuid() });
const CourseParamsSchema = z.object({ courseId: z.string().uuid() });
const VersionParamsSchema = z.object({ versionId: z.string().uuid() });
const ReturnParamsSchema = z.object({
  distId: z.string().uuid(),
  submissionId: z.string().uuid(),
});
const PeerReviewParamsSchema = z.object({ assignId: z.string().uuid() });
const AllocatePeerReviewsSchema = z.object({ force: z.boolean().optional() });
const ParentParamsSchema = z.object({ studentId: z.string().uuid() });

function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', message, 400);
  return parsed.data;
}

function requireMedia(media: AssignmentRouteDeps['media']) {
  if (!media) throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
  return media;
}

function requireStudentRole(auth: AuthClaims): void {
  if (auth.role !== 'student') throw new AppError('FORBIDDEN', '僅學生可執行此操作', 403);
}

function requireParentRole(auth: AuthClaims): void {
  if (auth.role !== 'parent') throw new AppError('FORBIDDEN', '僅家長可查詢此資料', 403);
}

async function assertStudentCanAccessSubmission(
  tx: TenantTransaction,
  auth: AuthClaims,
  submission: SubmissionRow,
): Promise<void> {
  if (submission.studentId === auth.sub) return;
  if (submission.groupId) {
    const rows = await tx
      .select({ groupId: assignmentGroupMembers.groupId })
      .from(assignmentGroupMembers)
      .where(
        and(
          eq(assignmentGroupMembers.groupId, submission.groupId),
          eq(assignmentGroupMembers.studentId, auth.sub),
        ),
      );
    if (rows[0]) return;
  }
  throw new AppError('NOT_FOUND', '找不到繳交紀錄', 404);
}

function toRubricTemplateDto(row: typeof rubricTemplates.$inferSelect) {
  return RubricTemplateSchema.parse({
    id: row.id,
    orgId: row.orgId,
    ownerId: row.ownerId,
    title: row.title,
    visibility: row.visibility,
    criteria: row.criteria,
    usageCount: row.usageCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function buildAiDraftPrompt(input: {
  unitName: string;
  subject?: string;
  gradeBand?: string;
  notes?: string;
}) {
  return `請以 JSON 回傳一份台灣 K12 作業草稿，欄位固定為 suggestedTitle、suggestedDescription、competencyTags（字串陣列）、rubricSnapshot。rubricSnapshot 需含 showScoreToStudents（boolean）與 criteria（1–3 個向度，每個向度含 id、title、levels 固定 4 個等第，key 依序 excellent/proficient/basic/needs_improvement，label 為 優良/精熟/基礎/待加強，score 為 4/3/2/1，description 為 1–300 字）。單元名稱：${input.unitName}；科目：${input.subject ?? '未指定'}；年段：${input.gradeBand ?? '未指定'}；補充：${input.notes ?? '無'}。只輸出 JSON。`;
}

function buildPregradePrompt(input: {
  title: string;
  rubricSnapshot: unknown;
  versionText: string;
}) {
  return `請依評分規準為學生作品草擬初評，僅供教師參考。回傳 JSON：{"suggestedSelections": {criterionId: {"levelKey": "excellent|proficient|basic|needs_improvement", "score": number}}, "suggestedComment": string, "confidenceNote": string|null}。作業標題：${input.title}。評分規準：${JSON.stringify(input.rubricSnapshot)}。作品內容摘要：${input.versionText || '（無文字摘要，請依檔案型態給保守建議）'}。只輸出 JSON。`;
}

async function buildStudentAssignmentItem(
  tx: TenantTransaction,
  auth: AuthClaims,
  distribution: DistributionRow,
  assignment: typeof assignments.$inferSelect,
  course: typeof courses.$inferSelect,
) {
  const gradeRows = await tx
    .select()
    .from(gradeEntries)
    .where(
      and(
        eq(gradeEntries.distributionId, distribution.id),
        eq(gradeEntries.studentId, auth.sub),
      ),
    );
  const grade = gradeRows[0] ?? null;
  const subInfo = await findSubmissionForStudent(tx, {
    distributionId: distribution.id,
    studentId: auth.sub,
    submissionMode: assignment.submissionMode,
  });
  const versions = subInfo
    ? await getVersionsForSubmission(tx, subInfo.submission.id)
    : [];
  const latest = versions[0] ?? null;
  const published =
    distribution.gradesPublishedAt !== null && grade?.gradingStatus === 'published';
  const latestVersionDto = latest ? toVersionDto(latest) : null;
  if (latestVersionDto && !published) latestVersionDto.annotations = [];
  const finalScore =
    published && grade?.finalScore !== null && grade?.finalScore !== undefined
      ? Number(grade.finalScore)
      : null;
  const teacherComment = published ? (grade?.teacherComment ?? '') : null;
  const rubricSnapshot = assignment.showRubricToStudents
    ? parseRubricSnapshot(assignment.rubricSnapshot)
    : null;
  return StudentAssignmentListItemSchema.parse({
    distributionId: distribution.id,
    assignmentId: assignment.id,
    courseId: course.id,
    courseName: course.name,
    title: assignment.title,
    unitName: assignment.unitName,
    description: assignment.description,
    dueAt: distribution.dueAt.toISOString(),
    allowLate: distribution.allowLate,
    isLate: subInfo?.submission.isLate ?? false,
    maxScore: Number(assignment.maxScore),
    published,
    gradesPublishedAt: distribution.gradesPublishedAt?.toISOString() ?? null,
    submissionStatus: subInfo?.submission.status ?? null,
    isMissing: !subInfo,
    returnReason: subInfo?.submission.returnReason ?? null,
    showRubricToStudents: assignment.showRubricToStudents,
    rubricSnapshot,
    peerReviewEnabled: assignment.peerReviewEnabled,
    finalScore,
    teacherComment,
    latestVersion: latestVersionDto,
  });
}

async function buildGradebook(
  tx: TenantTransaction,
  auth: AuthClaims,
  courseId: string,
) {
  const course = await requireCourseTeacher(tx, auth, courseId);
  const distRows = await tx
    .select({
      distribution: assignmentDistributions,
      assignment: assignments,
    })
    .from(assignmentDistributions)
    .innerJoin(assignments, eq(assignments.id, assignmentDistributions.assignmentId))
    .where(eq(assignmentDistributions.courseId, courseId))
    .orderBy(asc(assignmentDistributions.dueAt), asc(assignmentDistributions.createdAt));
  const columns = distRows.map(({ distribution, assignment }) => ({
    distributionId: distribution.id,
    assignmentId: assignment.id,
    title: assignment.title,
    dueAt: distribution.dueAt.toISOString(),
    gradingMode: assignment.gradingMode,
    maxScore: Number(assignment.maxScore),
    gradesPublishedAt: distribution.gradesPublishedAt?.toISOString() ?? null,
  }));
  const students = await getEnrolledStudents(tx, courseId);
  const distData = new Map<
    string,
    {
      gradeByStudent: Map<string, GradeEntryRow>;
      submissionByStudent: Map<string, SubmissionRow>;
      groupByStudent: Map<string, { groupId: string; groupName: string }>;
    }
  >();
  for (const { distribution } of distRows) {
    await ensureGradeEntriesForDistribution(tx, {
      orgId: distribution.orgId,
      distributionId: distribution.id,
      courseId,
    });
    const data = await getDistributionRowsWithSubmissions(tx, distribution.id);
    const groupByStudent = new Map<string, { groupId: string; groupName: string }>();
    for (const group of data.groups) {
      for (const memberId of group.memberIds) {
        groupByStudent.set(memberId, {
          groupId: group.group.id,
          groupName: group.group.groupName,
        });
      }
    }
    distData.set(distribution.id, {
      gradeByStudent: new Map(data.gradeRows.map((row) => [row.studentId, row])),
      submissionByStudent: data.submissionsByStudent,
      groupByStudent,
    });
  }
  let totalCells = 0;
  let submittedCells = 0;
  let totalScores = 0;
  const studentRows = students.map((student) => {
    const cells = columns.map((column) => {
      const data = distData.get(column.distributionId)!;
      const grade = data.gradeByStudent.get(student.studentId) ?? null;
      const sub = data.submissionByStudent.get(student.studentId) ?? null;
      const group = data.groupByStudent.get(student.studentId) ?? null;
      const isMissing = !sub;
      let status: 'graded' | 'pending' | 'returned' | 'missing' | 'ungraded' = 'missing';
      if (isMissing) status = 'missing';
      else if (sub?.status === 'returned') status = 'returned';
      else if (grade?.gradingStatus === 'ungraded') status = 'pending';
      else status = 'graded';
      totalCells += 1;
      if (!isMissing) submittedCells += 1;
      const finalScore =
        grade?.finalScore !== null && grade?.finalScore !== undefined
          ? Number(grade.finalScore)
          : null;
      return {
        distributionId: column.distributionId,
        gradeEntryId: grade?.id ?? null,
        status,
        baseScore:
          grade?.baseScore !== null && grade?.baseScore !== undefined
            ? Number(grade.baseScore)
            : null,
        individualAdjustment:
          grade?.individualAdjustment !== null && grade?.individualAdjustment !== undefined
            ? Number(grade.individualAdjustment)
            : 0,
        finalScore,
        gradingStatus: grade?.gradingStatus ?? 'ungraded',
        isMissing,
        isLate: sub?.isLate ?? false,
        groupId: group?.groupId ?? null,
        groupName: group?.groupName ?? null,
      };
    });
    const totalScore = round2(
      cells.reduce((sum, cell) => sum + (cell.finalScore ?? 0), 0),
    );
    totalScores += totalScore;
    return {
      studentId: student.studentId,
      studentName: student.displayName,
      cells,
      totalScore,
      averageScore: columns.length > 0 ? round2(totalScore / columns.length) : null,
      submittedCount: cells.filter((cell) => !cell.isMissing).length,
      missingCount: cells.filter((cell) => cell.isMissing).length,
    };
  });
  const distIds = distRows.map(({ distribution }) => distribution.id);
  const auditRows = distIds.length
    ? await tx
        .select({
          id: gradeAuditLogs.id,
          gradeEntryId: gradeAuditLogs.gradeEntryId,
          beforeScore: gradeAuditLogs.beforeScore,
          afterScore: gradeAuditLogs.afterScore,
          reason: gradeAuditLogs.reason,
          createdAt: gradeAuditLogs.createdAt,
          studentId: gradeEntries.studentId,
          actorName: users.displayName,
        })
        .from(gradeAuditLogs)
        .innerJoin(gradeEntries, eq(gradeEntries.id, gradeAuditLogs.gradeEntryId))
        .innerJoin(users, eq(users.id, gradeAuditLogs.actorId))
        .where(
          and(
            eq(gradeAuditLogs.orgId, auth.orgId),
            inArray(gradeEntries.distributionId, distIds),
          ),
        )
        .orderBy(desc(gradeAuditLogs.createdAt))
        .limit(200)
    : [];
  const studentNameMap = new Map(students.map((student) => [student.studentId, student.displayName]));
  return CourseGradebookResponseSchema.parse({
    courseId: course.id,
    courseName: course.name,
    columns,
    students: studentRows,
    classAverage: studentRows.length > 0 ? round2(totalScores / studentRows.length) : null,
    submissionRate: totalCells > 0 ? submittedCells / totalCells : 0,
    auditLogs: auditRows.map((row) => ({
      id: row.id,
      gradeEntryId: row.gradeEntryId,
      studentId: row.studentId,
      studentName: studentNameMap.get(row.studentId) ?? '學生',
      beforeScore: row.beforeScore !== null ? Number(row.beforeScore) : null,
      afterScore: row.afterScore !== null ? Number(row.afterScore) : null,
      reason: row.reason,
      actorName: row.actorName,
      createdAt: row.createdAt.toISOString(),
    })),
  });
}

function csvEscape(value: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(neutralized)) return `"${neutralized.replaceAll('"', '""')}"`;
  return neutralized;
}

export function registerAssignmentRoutes(app: FastifyInstance, deps: AssignmentRouteDeps) {
  // ── 評分規準範本庫 ──
  app.get('/api/v1/rubric-templates', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(rubricTemplates)
        .where(
          isOrgAdmin(auth)
            ? eq(rubricTemplates.orgId, auth.orgId)
            : and(
                eq(rubricTemplates.orgId, auth.orgId),
                or(
                  eq(rubricTemplates.ownerId, auth.sub),
                  inArray(rubricTemplates.visibility, ['school', 'public']),
                ),
              ),
        )
        .orderBy(desc(rubricTemplates.updatedAt));
      return rows.map(toRubricTemplateDto);
    });
    return reply.send(RubricTemplatesResponseSchema.parse({ items }));
  });

  app.post('/api/v1/rubric-templates', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const body = parseOrThrow(CreateRubricTemplateSchema, request.body, '評分規準範本格式錯誤');
    const item = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const inserted = await tx
        .insert(rubricTemplates)
        .values({
          orgId: auth.orgId,
          ownerId: auth.sub,
          title: body.title,
          visibility: body.visibility,
          criteria: body.criteria,
        })
        .returning();
      return toRubricTemplateDto(inserted[0]!);
    });
    return reply.status(201).send(item);
  });

  app.patch('/api/v1/rubric-templates/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '範本 ID 格式錯誤');
    const body = parseOrThrow(UpdateRubricTemplateSchema, request.body, '評分規準範本格式錯誤');
    const item = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(rubricTemplates).where(eq(rubricTemplates.id, params.id));
      const existing = rows[0];
      if (!existing) throw new AppError('NOT_FOUND', '找不到評分規準範本', 404);
      if (existing.ownerId !== auth.sub && !isOrgAdmin(auth)) {
        throw new AppError('FORBIDDEN', '無權修改此範本', 403);
      }
      const updated = await tx
        .update(rubricTemplates)
        .set({
          title: body.title ?? existing.title,
          visibility: body.visibility ?? existing.visibility,
          criteria: body.criteria ?? existing.criteria,
          updatedAt: new Date(),
        })
        .where(eq(rubricTemplates.id, existing.id))
        .returning();
      return toRubricTemplateDto(updated[0]!);
    });
    return reply.send(item);
  });

  app.delete('/api/v1/rubric-templates/:id', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '範本 ID 格式錯誤');
    await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(rubricTemplates).where(eq(rubricTemplates.id, params.id));
      const existing = rows[0];
      if (!existing) throw new AppError('NOT_FOUND', '找不到評分規準範本', 404);
      if (existing.ownerId !== auth.sub && !isOrgAdmin(auth)) {
        throw new AppError('FORBIDDEN', '無權刪除此範本', 403);
      }
      await tx.delete(rubricTemplates).where(eq(rubricTemplates.id, existing.id));
    });
    return reply.send({ id: params.id });
  });

  // ── AI 課綱草擬 ──
  app.post('/api/v1/assignments/ai-draft', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const body = parseOrThrow(AiDraftAssignmentInputSchema, request.body, 'AI 草擬輸入格式錯誤');
    const allowed = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      if (body.courseId) {
        await requireCourseTeacher(tx, auth, body.courseId);
        const flags = await readFlags(tx, auth.orgId, body.courseId);
        return flags.ai_tutor;
      }
      const flags = await readFlags(tx, auth.orgId);
      return flags.ai_tutor;
    });
    if (!allowed) throw new AppError('NOT_FOUND', 'AI 功能未開啟', 404);
    let mode: 'ai' | 'fallback' = 'fallback';
    let message: string | null = '目前未啟用 AI 模型，請直接編輯下方標準模板';
    let draft = buildFallbackAiDraft(body);
    let model: string | null = null;
    let reason = 'fallback_no_model';
    const llm = deps.llm ?? null;
    if (llm) {
      model = llm.model;
      try {
        const content = await llm.chat(
          [
            { role: 'system', content: '你是台灣 K12 教師的課程設計助手，只回傳合法 JSON。' },
            { role: 'user', content: buildAiDraftPrompt(body) },
          ],
          { maxTokens: 3000, temperature: 0.4 },
        );
        const parsedJson = content ? extractJsonObject(content) : null;
        const parsed = parsedJson ? AiDraftAssignmentOutputSchema.safeParse(parsedJson) : null;
        if (parsed?.success) {
          draft = parsed.data;
          mode = 'ai';
          message = null;
          reason = 'ai_success';
        } else {
          reason = 'fallback_invalid_output';
        }
      } catch {
        reason = 'fallback_llm_error';
      }
    }
    await writeAiAudit(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      eventType: 'assignment_ai_draft',
      taskKey: 'assignment_rubric_draft',
      model,
      decision: mode,
      reason,
      inputText: JSON.stringify(body),
      outputText: JSON.stringify(draft),
    });
    return reply.send(AiDraftAssignmentResponseSchema.parse({ mode, message, draft }));
  });

  // ── 作業派發 ──
  app.post('/api/v1/assignments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const body = parseOrThrow(CreateAssignmentSchema, request.body, '作業派發格式錯誤');
    const pendingAttachmentJobs: Array<{ orgId: string; assignmentId: string; attachmentId: string }> = [];
    const assignment = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const uniqueCourseIds = [...new Set(body.courseIds)];
      const courseList: Array<typeof courses.$inferSelect> = [];
      for (const courseId of uniqueCourseIds) {
        courseList.push(await requireCourseTeacher(tx, auth, courseId));
      }
      if (body.lessonId) {
        const lessonRows = await tx.select().from(lessons).where(eq(lessons.id, body.lessonId));
        const lesson = lessonRows[0];
        if (!lesson || lesson.orgId !== auth.orgId) {
          throw new AppError('NOT_FOUND', '找不到教案', 404);
        }
      }
      const rubricSnapshot =
        body.rubricSnapshot ??
        (body.gradingMode === 'four_level' ? buildDefaultRubricSnapshot(body.unitName ?? undefined) : null);
      const sanitizedAttachments = body.attachments.map((attachment) => {
        const attachmentIdParsed = z.string().uuid().safeParse(attachment.attachmentId);
        if (!attachmentIdParsed.success) {
          throw new AppError('VALIDATION_ERROR', '附件 ID 格式錯誤', 400);
        }
        const expectedOriginalKey = `quarantine/assignments/attachments/${auth.orgId}/${attachmentIdParsed.data}`;
        if (attachment.originalKey !== expectedOriginalKey) {
          throw new AppError('VALIDATION_ERROR', '附件上傳金鑰不合法', 400);
        }
        return {
          ...attachment,
          attachmentId: attachmentIdParsed.data,
          originalKey: expectedOriginalKey,
          scanStatus: 'pending' as const,
          s3Key: null,
          contentSha256: null,
          scannedAt: null,
          scanResult: null,
          exifStripped: false,
        };
      });
      const inserted = await tx
        .insert(assignments)
        .values({
          orgId: auth.orgId,
          teacherId: auth.sub,
          lessonId: body.lessonId ?? null,
          title: body.title,
          unitName: body.unitName ?? null,
          description: body.description,
          attachments: sanitizedAttachments,
          competencyTags: body.competencyTags,
          submissionMode: body.submissionMode,
          gradingMode: body.gradingMode,
          maxScore: body.maxScore,
          rubricSnapshot,
          showRubricToStudents: body.showRubricToStudents,
          peerReviewEnabled: body.peerReviewEnabled,
          peerReviewCount: body.peerReviewCount,
        })
        .returning();
      const assignmentRow = inserted[0]!;
      for (const attachment of sanitizedAttachments) {
        if (attachment.originalKey) {
          pendingAttachmentJobs.push({
            orgId: auth.orgId,
            assignmentId: assignmentRow.id,
            attachmentId: attachment.attachmentId,
          });
        }
      }
      const distributions = [];
      for (const course of courseList) {
        const perCourse = body.perCourseDueAt?.[course.id];
        const dueAt = new Date(perCourse?.dueAt ?? body.dueAt);
        const allowLate = perCourse?.allowLate ?? body.allowLate;
        const distInsert = await tx
          .insert(assignmentDistributions)
          .values({
            orgId: auth.orgId,
            assignmentId: assignmentRow.id,
            courseId: course.id,
            dueAt,
            allowLate,
            peerReviewDueAt: body.peerReviewDueAt ? new Date(body.peerReviewDueAt) : null,
          })
          .returning();
        const distribution = distInsert[0]!;
        const students = await getEnrolledStudents(tx, course.id);
        if (students.length > 0) {
          await tx
            .insert(gradeEntries)
            .values(
              students.map((student) => ({
                orgId: auth.orgId,
                distributionId: distribution.id,
                studentId: student.studentId,
                gradingStatus: 'ungraded' as const,
              })),
            )
            .onConflictDoNothing();
        }
        if (body.submissionMode === 'group') {
          const provided = body.groupsByCourse?.[course.id];
          const groupsInput =
            provided && provided.length > 0
              ? provided
              : students.length > 0
                ? [
                    {
                      name: '第 1 組',
                      memberIds: students.map((student) => student.studentId),
                      representativeId: students[0]!.studentId,
                    },
                  ]
                : [];
          const enrolledSet = new Set(students.map((student) => student.studentId));
          for (const groupInput of groupsInput) {
            const memberIds = [...new Set(groupInput.memberIds)];
            if (memberIds.some((id) => !enrolledSet.has(id))) {
              throw new AppError('VALIDATION_ERROR', '分組成員必須是該班在籍學生', 400);
            }
            if (memberIds.length === 0) continue;
            const groupInsert = await tx
              .insert(assignmentGroups)
              .values({
                orgId: auth.orgId,
                distributionId: distribution.id,
                groupName: groupInput.name,
              })
              .returning();
            const groupRow = groupInsert[0]!;
            const representativeId =
              groupInput.representativeId && memberIds.includes(groupInput.representativeId)
                ? groupInput.representativeId
                : memberIds[0]!;
            await tx
              .insert(assignmentGroupMembers)
              .values(
                memberIds.map((studentId) => ({
                  orgId: auth.orgId,
                  groupId: groupRow.id,
                  studentId,
                  isRepresentative: studentId === representativeId,
                })),
              )
              .onConflictDoNothing();
          }
        }
        distributions.push(toDistributionDto(distribution, course.name));
      }
      return toAssignmentDto(assignmentRow, distributions);
    });
    if (deps.enqueueAssignmentAttachmentScan) {
      for (const job of pendingAttachmentJobs) {
        await deps.enqueueAssignmentAttachmentScan(job);
      }
    }
    return reply.status(201).send(AssignmentSchema.parse(assignment));
  });

  // ── 教師作業附件：預簽名上傳 ──
  app.post('/api/v1/teacher/assignment-attachments/init-upload', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const body = parseOrThrow(AssignmentAttachmentInitSchema, request.body, '附件上傳格式錯誤');
    const validation = validateAssignmentSubmissionInput({
      mimeType: body.mimeType,
      sizeBytes: body.fileSizeBytes,
    });
    if (!validation.ok) throw new AppError('VALIDATION_ERROR', validation.message, 400);
    const media = requireMedia(deps.media);
    const createUpload = media.createAssignmentAttachmentUpload;
    if (!createUpload) throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
    const attachmentId = randomUUID();
    const ticket = await createUpload({
      orgId: auth.orgId,
      attachmentId,
      mimeType: validation.mimeType,
    });
    return reply.status(201).send(
      AssignmentAttachmentInitResponseSchema.parse({
        attachmentId,
        originalKey: ticket.key,
        uploadUrl: ticket.uploadUrl,
        expiresInSeconds: ticket.expiresInSeconds,
      }),
    );
  });

  // ── 作業附件下載（非 ready 一律 404） ──
  app.get('/api/v1/assignment-attachments/:assignmentId/:attachmentId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = parseOrThrow(
      z.object({ assignmentId: z.string().uuid(), attachmentId: z.string().uuid() }),
      request.params,
      '附件 ID 格式錯誤',
    );
    const access = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(assignments).where(eq(assignments.id, params.assignmentId));
      const assignment = rows[0];
      if (!assignment) throw new AppError('NOT_FOUND', '找不到附件', 404);
      const attachments = parseAttachments(assignment.attachments);
      const attachment = attachments.find((item) => item.attachmentId === params.attachmentId);
      if (!attachment) throw new AppError('NOT_FOUND', '找不到附件', 404);
      const distRows = await tx
        .select()
        .from(assignmentDistributions)
        .where(eq(assignmentDistributions.assignmentId, assignment.id));
      let hasAccess = false;
      if (isOrgAdmin(auth) || assignment.teacherId === auth.sub) hasAccess = true;
      if (!hasAccess && auth.role === 'teacher') {
        for (const distribution of distRows) {
          try {
            await requireCourseTeacher(tx, auth, distribution.courseId);
            hasAccess = true;
            break;
          } catch {
            // continue
          }
        }
      }
      if (!hasAccess && auth.role === 'student') {
        for (const distribution of distRows) {
          try {
            await requireStudentEnrolled(tx, auth, distribution.courseId);
            hasAccess = true;
            break;
          } catch {
            // continue
          }
        }
      }
      if (!hasAccess) throw new AppError('NOT_FOUND', '找不到附件', 404);
      if (attachment.scanStatus !== 'ready' || !attachment.s3Key) {
        throw new AppError('NOT_FOUND', '找不到附件', 404);
      }
      return { s3Key: attachment.s3Key, fileName: attachment.name };
    });
    const media = requireMedia(deps.media);
    const url = await media.createDownload(access.s3Key);
    return reply.send(
      AssignmentAttachmentDownloadResponseSchema.parse({
        url,
        expiresInSeconds: 300,
        fileName: access.fileName,
      }),
    );
  });

  // ── 教師作業列表 ──
  app.get('/api/v1/teacher/assignments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const query = request.query as { courseId?: string };
    const courseId = query.courseId ? parseOrThrow(z.string().uuid(), query.courseId, '班級 ID 格式錯誤') : null;
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const assignmentRows = await tx
        .select()
        .from(assignments)
        .where(eq(assignments.orgId, auth.orgId))
        .orderBy(desc(assignments.createdAt));
      const courseRows = await tx.select().from(courses).where(eq(courses.orgId, auth.orgId));
      const courseNameMap = new Map(courseRows.map((course) => [course.id, course.name]));
      const taughtCourseIds = new Set<string>();
      if (!isOrgAdmin(auth)) {
        for (const course of courseRows) {
          if (course.createdBy === auth.sub) taughtCourseIds.add(course.id);
        }
        const teachingRows = await tx
          .select({ courseId: courseEnrollments.courseId })
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.userId, auth.sub),
              inArray(courseEnrollments.courseRole, ['teacher', 'co_teacher']),
            ),
          );
        for (const row of teachingRows) taughtCourseIds.add(row.courseId);
      }
      const result = [];
      for (const assignment of assignmentRows) {
        const distRows = await tx
          .select()
          .from(assignmentDistributions)
          .where(eq(assignmentDistributions.assignmentId, assignment.id))
          .orderBy(asc(assignmentDistributions.dueAt));
        const filtered = distRows.filter((distribution) => {
          if (courseId && distribution.courseId !== courseId) return false;
          if (isOrgAdmin(auth)) return true;
          if (assignment.teacherId === auth.sub) return true;
          return taughtCourseIds.has(distribution.courseId);
        });
        if (filtered.length === 0) continue;
        const distributionSummaries = [];
        for (const distribution of filtered) {
          const data = await getDistributionRowsWithSubmissions(tx, distribution.id);
          const counts = computeFilterCounts(
            data.students.map((student) => {
              const sub = data.submissionsByStudent.get(student.studentId) ?? null;
              const grade = data.gradeRows.find((row) => row.studentId === student.studentId);
              return {
                submissionId: sub?.id ?? null,
                submissionStatus: sub?.status ?? null,
                gradingStatus: grade?.gradingStatus ?? 'ungraded',
              };
            }),
          );
          distributionSummaries.push({
            distribution: toDistributionDto(distribution, courseNameMap.get(distribution.courseId) ?? null),
            filterCounts: counts,
          });
        }
        result.push(
          TeacherAssignmentListItemSchema.parse({
            id: assignment.id,
            title: assignment.title,
            unitName: assignment.unitName,
            description: assignment.description,
            submissionMode: assignment.submissionMode,
            gradingMode: assignment.gradingMode,
            maxScore: Number(assignment.maxScore),
            showRubricToStudents: assignment.showRubricToStudents,
            peerReviewEnabled: assignment.peerReviewEnabled,
            peerReviewCount: assignment.peerReviewCount,
            createdAt: assignment.createdAt.toISOString(),
            updatedAt: assignment.updatedAt.toISOString(),
            distributions: distributionSummaries,
          }),
        );
      }
      return result;
    });
    return reply.send(TeacherAssignmentsResponseSchema.parse({ items }));
  });

  // ── 教師批改工作台詳情 ──
  app.get('/api/v1/teacher/distributions/:distId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const detail = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      await requireTeacherDistribution(tx, auth, params.distId);
      const data = await getDistributionRowsWithSubmissions(tx, params.distId);
      const assignmentDto = toAssignmentDto(data.assignment, [
        toDistributionDto(data.distribution, data.course.name),
      ]);
      const rows = data.students.map((student) => {
        const grade = data.gradeRows.find((row) => row.studentId === student.studentId) ?? null;
        const sub = data.submissionsByStudent.get(student.studentId) ?? null;
        const versions = sub ? (data.versionsBySubmission.get(sub.id) ?? []) : [];
        const latest = versions[0] ?? null;
        const group = data.groups.find((item) => item.memberIds.includes(student.studentId)) ?? null;
        return TeacherGradeRowSchema.parse({
          gradeEntryId: grade?.id ?? randomUUID(),
          studentId: student.studentId,
          studentName: student.displayName,
          groupId: group?.group.id ?? null,
          groupName: group?.group.groupName ?? null,
          submissionId: sub?.id ?? null,
          submissionStatus: sub?.status ?? null,
          isLate: sub?.isLate ?? false,
          submittedAt: sub?.submittedAt.toISOString() ?? null,
          returnReason: sub?.returnReason ?? null,
          latestVersion: latest ? toVersionDto(latest) : null,
          versions: versions.map(toVersionDto),
          gradingStatus: grade?.gradingStatus ?? 'ungraded',
          rubricSelections: parseRubricSelections(grade?.rubricSelections),
          baseScore:
            grade?.baseScore !== null && grade?.baseScore !== undefined
              ? Number(grade.baseScore)
              : null,
          individualAdjustment:
            grade?.individualAdjustment !== null && grade?.individualAdjustment !== undefined
              ? Number(grade.individualAdjustment)
              : 0,
          finalScore:
            grade?.finalScore !== null && grade?.finalScore !== undefined
              ? Number(grade.finalScore)
              : null,
          teacherComment: grade?.teacherComment ?? '',
          aiPregradeDraft: parseAiPregrade(grade?.aiPregradeDraft),
          gradedAt: grade?.gradedAt?.toISOString() ?? null,
        });
      });
      const filterCounts = computeFilterCounts(
        rows.map((row) => ({
          submissionId: row.submissionId,
          submissionStatus: row.submissionStatus,
          gradingStatus: row.gradingStatus,
        })),
      );
      return TeacherDistributionDetailSchema.parse({
        distribution: toDistributionDto(data.distribution, data.course.name),
        assignment: assignmentDto,
        filterCounts,
        draftCount: rows.filter((row) => row.gradingStatus === 'draft').length,
        rows,
        groups: data.groups.map((item) => ({
          id: item.group.id,
          name: item.group.groupName,
          representativeId: null,
          memberIds: item.memberIds,
        })),
      });
    });
    return reply.send(detail);
  });

  // ── 學生繳交：初始化上傳 ──
  app.post('/api/v1/student/distributions/:distId/submissions/init-upload', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const body = parseOrThrow(SubmissionVersionInitSchema, request.body, '繳交上傳格式錯誤');
    const validation = validateAssignmentSubmissionInput({
      mimeType: body.mimeType,
      sizeBytes: body.fileSizeBytes,
    });
    if (!validation.ok) throw new AppError('VALIDATION_ERROR', validation.message, 400);
    const media = requireMedia(deps.media);
    const createAssignmentUpload = media.createAssignmentUpload;
    if (!createAssignmentUpload) {
      throw new AppError('INTERNAL_ERROR', '媒體服務未設定', 503);
    }
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment, course } = await requireDistributionContext(tx, params.distId);
      await requireStudentEnrolled(tx, auth, course.id);
      const now = new Date();
      const isLate = now.getTime() > distribution.dueAt.getTime();
      let studentId: string | null = null;
      let groupId: string | null = null;
      if (assignment.submissionMode === 'individual') {
        studentId = auth.sub;
      } else {
        const group = await findGroupForStudent(tx, distribution.id, auth.sub);
        if (!group) throw new AppError('FORBIDDEN', '您不在此作業分組中', 403);
        groupId = group.groupId;
      }
      const existingSubs = await tx
        .select()
        .from(submissions)
        .where(
          and(
            eq(submissions.distributionId, distribution.id),
            studentId
              ? eq(submissions.studentId, studentId)
              : eq(submissions.groupId, groupId!),
          ),
        );
      const returnedResubmission = existingSubs[0]?.status === 'returned';
      if (isLate && !distribution.allowLate && !returnedResubmission) {
        throw new AppError('FORBIDDEN', '已超過截止時間且不允許遲交', 403);
      }
      let submission = existingSubs[0] ?? null;
      let isNew = false;
      if (!submission) {
        const inserted = await tx
          .insert(submissions)
          .values({
            orgId: auth.orgId,
            distributionId: distribution.id,
            studentId,
            groupId,
            currentVersionNo: 1,
            status: 'submitted',
            isLate,
            submittedAt: now,
          })
          .returning();
        submission = inserted[0]!;
        isNew = true;
      }
      const latestVersionRows = await tx
        .select({ versionNo: submissionVersions.versionNo })
        .from(submissionVersions)
        .where(eq(submissionVersions.submissionId, submission.id))
        .orderBy(desc(submissionVersions.versionNo))
        .limit(1);
      const nextVersionNo = isNew ? 1 : (latestVersionRows[0]?.versionNo ?? 0) + 1;
      const versionId = randomUUID();
      const ticket = await createAssignmentUpload({
        orgId: auth.orgId,
        distributionId: distribution.id,
        versionId,
        mimeType: validation.mimeType,
      });
      const insertedVersion = await tx
        .insert(submissionVersions)
        .values({
          id: versionId,
          orgId: auth.orgId,
          submissionId: submission.id,
          versionNo: nextVersionNo,
          uploadedBy: auth.sub,
          fileName: body.fileName,
          mimeType: validation.mimeType,
          fileSizeBytes: body.fileSizeBytes,
          originalKey: ticket.key,
          scanStatus: 'pending',
          studentNote: body.studentNote ?? null,
        })
        .returning();
      const targetStudentIds = studentId ? [studentId] : await getGroupMemberIds(tx, groupId!);
      if (targetStudentIds.length > 0) {
        await tx
          .update(gradeEntries)
          .set({ submissionId: submission.id, updatedAt: now })
          .where(
            and(
              eq(gradeEntries.distributionId, distribution.id),
              inArray(gradeEntries.studentId, targetStudentIds),
            ),
          );
      }
      return {
        versionId,
        submissionId: submission.id,
        uploadUrl: ticket.uploadUrl,
        expiresInSeconds: ticket.expiresInSeconds,
        version: toVersionDto(insertedVersion[0]!),
      };
    });
    return reply.status(201).send(SubmissionVersionInitResponseSchema.parse(result));
  });

  // ── 學生繳交：完成上傳（送出掃描） ──
  app.post('/api/v1/student/submission-versions/:versionId/finalize', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(VersionParamsSchema, request.params, '版本 ID 格式錯誤');
    parseOrThrow(FinalizeSubmissionVersionSchema, request.body ?? {}, '繳交完成格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(submissionVersions)
        .where(eq(submissionVersions.id, params.versionId));
      const version = rows[0];
      if (!version) throw new AppError('NOT_FOUND', '找不到繳交版本', 404);
      const subRows = await tx.select().from(submissions).where(eq(submissions.id, version.submissionId));
      const submission = subRows[0];
      if (!submission) throw new AppError('NOT_FOUND', '找不到繳交紀錄', 404);
      await assertStudentCanAccessSubmission(tx, auth, submission);
      if (version.scanStatus === 'pending') {
        const updated = await tx
          .update(submissionVersions)
          .set({ scanStatus: 'scanning' })
          .where(eq(submissionVersions.id, version.id))
          .returning();
        return { version: updated[0]!, enqueue: true };
      }
      if (version.scanStatus === 'scanning' || version.scanStatus === 'ready') {
        return { version, enqueue: false };
      }
      throw new AppError('CONFLICT', '附件狀態不可處理', 409);
    });
    if (result.enqueue) {
      if (!deps.enqueueSubmissionScan) {
        throw new AppError('INTERNAL_ERROR', '附件掃描服務未設定', 503);
      }
      await deps.enqueueSubmissionScan({ orgId: auth.orgId, versionId: params.versionId });
    }
    return reply.send(
      FinalizeSubmissionVersionResponseSchema.parse({
        id: result.version.id,
        status: result.version.scanStatus,
        version: toVersionDto(result.version),
        enqueue: result.enqueue,
      }),
    );
  });

  // ── 繳交版本下載（非 ready 一律 404） ──
  app.get('/api/v1/submission-versions/:versionId/download', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    const params = parseOrThrow(VersionParamsSchema, request.params, '版本 ID 格式錯誤');
    const access = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(submissionVersions)
        .where(eq(submissionVersions.id, params.versionId));
      const version = rows[0];
      if (!version) throw new AppError('NOT_FOUND', '找不到附件', 404);
      const subRows = await tx.select().from(submissions).where(eq(submissions.id, version.submissionId));
      const submission = subRows[0];
      if (!submission) throw new AppError('NOT_FOUND', '找不到附件', 404);
      const distRows = await tx
        .select()
        .from(assignmentDistributions)
        .where(eq(assignmentDistributions.id, submission.distributionId));
      const distribution = distRows[0];
      if (!distribution) throw new AppError('NOT_FOUND', '找不到附件', 404);
      let isTeacher = false;
      try {
        await requireCourseTeacher(tx, auth, distribution.courseId);
        isTeacher = true;
      } catch {
        isTeacher = false;
      }
      let isOwner = false;
      if (auth.role === 'student') {
        try {
          await assertStudentCanAccessSubmission(tx, auth, submission);
          isOwner = true;
        } catch {
          isOwner = false;
        }
      }
      let peerAssignment: { blindLabel: string } | null = null;
      if (!isTeacher && !isOwner) {
        const peerRows = await tx
          .select({ blindLabel: peerReviewAssignments.blindLabel })
          .from(peerReviewAssignments)
          .where(
            and(
              eq(peerReviewAssignments.distributionId, distribution.id),
              eq(peerReviewAssignments.reviewerStudentId, auth.sub),
              eq(peerReviewAssignments.targetSubmissionId, submission.id),
            ),
          )
          .limit(1);
        peerAssignment = peerRows[0] ?? null;
      }
      if (!isTeacher && !isOwner && !peerAssignment) {
        throw new AppError('NOT_FOUND', '找不到附件', 404);
      }
      if (version.scanStatus !== 'ready' || !version.s3Key) {
        throw new AppError('NOT_FOUND', '找不到附件', 404);
      }
      return {
        s3Key: version.s3Key,
        fileName: peerAssignment
          ? anonymizeFileName(version.fileName, peerAssignment.blindLabel)
          : version.fileName,
        isPeer: Boolean(peerAssignment),
      };
    });
    const media = requireMedia(deps.media);
    const url = await media.createDownload(
      access.s3Key,
      access.isPeer ? access.fileName : undefined,
    );
    return reply.send(
      SubmissionDownloadResponseSchema.parse({
        url,
        expiresInSeconds: 300,
        fileName: access.fileName,
      }),
    );
  });

  // ── 教師手寫標記 ──
  app.patch('/api/v1/teacher/submission-versions/:versionId/markup', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(VersionParamsSchema, request.params, '版本 ID 格式錯誤');
    const body = parseOrThrow(UpdatePreviewMarkupSchema, request.body, '標記格式錯誤');
    if (body.versionId !== params.versionId) {
      throw new AppError('VALIDATION_ERROR', '版本 ID 不一致', 400);
    }
    const version = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(submissionVersions)
        .where(eq(submissionVersions.id, params.versionId));
      const existing = rows[0];
      if (!existing) throw new AppError('NOT_FOUND', '找不到繳交版本', 404);
      const subRows = await tx.select().from(submissions).where(eq(submissions.id, existing.submissionId));
      const submission = subRows[0];
      if (!submission) throw new AppError('NOT_FOUND', '找不到繳交紀錄', 404);
      await requireTeacherDistribution(tx, auth, submission.distributionId);
      const updated = await tx
        .update(submissionVersions)
        .set({ rotationDeg: body.rotationDeg, annotations: body.annotations })
        .where(eq(submissionVersions.id, existing.id))
        .returning();
      return toVersionDto(updated[0]!);
    });
    return reply.send(version);
  });

  // ── AI 初評草稿 ──
  app.post('/api/v1/teacher/distributions/:distId/ai-pregrade', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const body = parseOrThrow(AiPregradeRequestSchema, request.body, 'AI 初評輸入格式錯誤');
    const prep = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment } = await requireTeacherDistribution(tx, auth, params.distId);
      const flags = await readFlags(tx, auth.orgId, distribution.courseId);
      assertFlagEnabled(flags, 'ai_tutor', 'AI 功能未開啟');
      let studentIds: string[] = [];
      let submission: SubmissionRow | null = null;
      if (body.targetType === 'student') {
        studentIds = [body.targetId];
        const rows = await tx
          .select()
          .from(submissions)
          .where(
            and(
              eq(submissions.distributionId, distribution.id),
              eq(submissions.studentId, body.targetId),
            ),
          );
        submission = rows[0] ?? null;
      } else {
        const groupMembers = await getGroupMembers(tx, body.targetId);
        const groupRow = await tx
          .select()
          .from(assignmentGroups)
          .where(
            and(
              eq(assignmentGroups.id, body.targetId),
              eq(assignmentGroups.distributionId, distribution.id),
            ),
          );
        if (!groupRow[0]) throw new AppError('NOT_FOUND', '找不到分組', 404);
        studentIds = groupMembers.map((member) => member.studentId);
        const rows = await tx
          .select()
          .from(submissions)
          .where(
            and(
              eq(submissions.distributionId, distribution.id),
              eq(submissions.groupId, body.targetId),
            ),
          );
        submission = rows[0] ?? null;
      }
      if (studentIds.length === 0) throw new AppError('NOT_FOUND', '找不到批改對象', 404);
      if (!submission) throw new AppError('NOT_FOUND', '學生尚未繳交', 404);
      const versions = await getVersionsForSubmission(tx, submission.id);
      const latestReady = getLatestReadyVersion(versions);
      if (!latestReady) throw new AppError('NOT_FOUND', '繳交檔案尚未完成安全掃描', 404);
      return {
        distribution,
        assignment,
        studentIds,
        version: latestReady,
      };
    });
    let mode: 'ai' | 'fallback' = 'fallback';
    let message: string | null = '目前未啟用 AI 模型，請老師依評分規準批改';
    let draft: AiPregradeDraft = {
      suggestedSelections: {},
      suggestedComment: '目前未啟用 AI 模型，請老師依評分規準批改',
      confidenceNote: null,
      generatedAt: new Date().toISOString(),
    };
    let model: string | null = null;
    let reason = 'fallback_no_model';
    const llm = deps.llm ?? null;
    if (llm) {
      model = llm.model;
      try {
        const versionText = [prep.version.previewText, prep.version.studentNote]
          .filter(Boolean)
          .join('\n')
          .slice(0, 3000);
        const content = await llm.chat(
          [
            { role: 'system', content: '你是教師批改助手，只回傳合法 JSON，不要自動決定最終分數。' },
            {
              role: 'user',
              content: buildPregradePrompt({
                title: prep.assignment.title,
                rubricSnapshot: parseRubricSnapshot(prep.assignment.rubricSnapshot),
                versionText,
              }),
            },
          ],
          { maxTokens: 2000, temperature: 0.2 },
        );
        const parsedJson = content ? extractJsonObject(content) : null;
        const parsed = parsedJson
          ? z
              .object({
                suggestedSelections: RubricSelectionMapSchema,
                suggestedComment: z.string().trim().max(ASSIGNMENT_LIMITS.maxTeacherCommentLength),
                confidenceNote: z.string().trim().max(500).nullable().optional(),
              })
              .safeParse(parsedJson)
          : null;
        if (parsed?.success) {
          draft = {
            suggestedSelections: parsed.data.suggestedSelections,
            suggestedComment: parsed.data.suggestedComment,
            confidenceNote: parsed.data.confidenceNote ?? null,
            generatedAt: new Date().toISOString(),
          };
          mode = 'ai';
          message = null;
          reason = 'ai_success';
        } else {
          reason = 'fallback_invalid_output';
        }
      } catch {
        reason = 'fallback_llm_error';
      }
    }
    await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      await tx
        .update(gradeEntries)
        .set({ aiPregradeDraft: draft, updatedAt: new Date() })
        .where(
          and(
            eq(gradeEntries.distributionId, prep.distribution.id),
            inArray(gradeEntries.studentId, prep.studentIds),
          ),
        );
    });
    await writeAiAudit(deps.db, {
      orgId: auth.orgId,
      userId: auth.sub,
      eventType: 'assignment_ai_pregrade',
      taskKey: 'assignment_pregrade_draft',
      model,
      decision: mode,
      reason,
      inputText: JSON.stringify({ distributionId: params.distId, targetType: body.targetType, targetId: body.targetId }),
      outputText: JSON.stringify(draft),
    });
    return reply.send(AiPregradeResponseSchema.parse({ mode, message, draft }));
  });

  // ── 教師儲存批改草稿（個人／分組原子寫入） ──
  app.post('/api/v1/teacher/distributions/:distId/grades/draft', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const body = parseOrThrow(SaveGradeDraftSchema, request.body, '批改草稿格式錯誤');
    if (body.distributionId !== params.distId) {
      throw new AppError('VALIDATION_ERROR', '派發 ID 不一致', 400);
    }
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment } = await requireTeacherDistribution(tx, auth, params.distId);
      let studentIds: string[] = [];
      if (body.targetType === 'student') {
        const enrolled = await tx
          .select({ id: courseEnrollments.id })
          .from(courseEnrollments)
          .where(
            and(
              eq(courseEnrollments.courseId, distribution.courseId),
              eq(courseEnrollments.userId, body.targetId),
              eq(courseEnrollments.courseRole, 'student'),
            ),
          );
        if (!enrolled[0]) {
          throw new AppError('FORBIDDEN', '學生不在本班在籍名單中', 403);
        }
        studentIds = [body.targetId];
      } else {
        const groupRows = await tx
          .select()
          .from(assignmentGroups)
          .where(
            and(
              eq(assignmentGroups.id, body.targetId),
              eq(assignmentGroups.distributionId, distribution.id),
            ),
          );
        if (!groupRows[0]) throw new AppError('NOT_FOUND', '找不到分組', 404);
        studentIds = await getGroupMemberIds(tx, body.targetId);
      }
      if (studentIds.length === 0) throw new AppError('NOT_FOUND', '找不到批改對象', 404);
      const adjustmentKeys = Object.keys(body.memberAdjustments ?? {});
      if (adjustmentKeys.some((key) => !studentIds.includes(key))) {
        throw new AppError('VALIDATION_ERROR', '微調對象不在批改名單中', 400);
      }
      const rubricSnapshot = parseRubricSnapshot(assignment.rubricSnapshot);
      const maxScore = Number(assignment.maxScore);
      const baseScore = computeBaseScore({
        gradingMode: assignment.gradingMode,
        maxScore,
        rubricSnapshot,
        rubricSelections: body.rubricSelections,
        explicitBaseScore: body.baseScore,
      });
      if (
        assignment.gradingMode !== 'none' &&
        maxScore > 0 &&
        baseScore !== null &&
        baseScore > maxScore
      ) {
        throw new AppError('VALIDATION_ERROR', `分數不可超過作業滿分 ${maxScore}`, 400);
      }
      const targetSubmission = await findSubmissionForStudent(tx, {
        distributionId: distribution.id,
        studentId: studentIds[0]!,
        submissionMode: assignment.submissionMode,
      });
      const gradingStatus = distribution.gradesPublishedAt ? 'published' : 'draft';
      const now = new Date();
      const entries = [];
      for (const studentId of studentIds) {
        const existingRows = await tx
          .select()
          .from(gradeEntries)
          .where(
            and(
              eq(gradeEntries.distributionId, distribution.id),
              eq(gradeEntries.studentId, studentId),
            ),
          );
        const existing = existingRows[0] ?? null;
        if (existing?.gradingStatus === 'published') {
          throw new AppError('CONFLICT', '已發布成績請改用事後修改分數並填寫理由', 409);
        }
        const adjustment =
          body.memberAdjustments?.[studentId] ??
          (existing ? Number(existing.individualAdjustment) : 0);
        const finalScore =
          baseScore === null ? null : Math.max(0, round2(baseScore + adjustment));
        if (
          assignment.gradingMode !== 'none' &&
          maxScore > 0 &&
          finalScore !== null &&
          finalScore > maxScore
        ) {
          throw new AppError('VALIDATION_ERROR', `最終分數不可超過作業滿分 ${maxScore}`, 400);
        }
        let saved: GradeEntryRow;
        if (existing) {
          const updated = await tx
            .update(gradeEntries)
            .set({
              submissionId: targetSubmission?.submission.id ?? existing.submissionId,
              rubricSelections: body.rubricSelections,
              baseScore,
              individualAdjustment: adjustment,
              finalScore,
              teacherComment: body.teacherComment,
              gradingStatus,
              gradedBy: auth.sub,
              gradedAt: now,
              updatedAt: now,
            })
            .where(eq(gradeEntries.id, existing.id))
            .returning();
          saved = updated[0]!;
        } else {
          const inserted = await tx
            .insert(gradeEntries)
            .values({
              orgId: auth.orgId,
              distributionId: distribution.id,
              studentId,
              submissionId: targetSubmission?.submission.id ?? null,
              rubricSelections: body.rubricSelections,
              baseScore,
              individualAdjustment: adjustment,
              finalScore,
              teacherComment: body.teacherComment,
              gradingStatus,
              gradedBy: auth.sub,
              gradedAt: now,
              updatedAt: now,
            })
            .returning();
          saved = inserted[0]!;
        }
        entries.push({
          gradeEntryId: saved.id,
          studentId: saved.studentId,
          gradingStatus: saved.gradingStatus,
          baseScore: saved.baseScore !== null ? Number(saved.baseScore) : null,
          individualAdjustment: Number(saved.individualAdjustment),
          finalScore: saved.finalScore !== null ? Number(saved.finalScore) : null,
          teacherComment: saved.teacherComment,
        });
      }
      return {
        distributionId: distribution.id,
        updatedStudentIds: studentIds,
        entries,
      };
    });
    return reply.send(SaveGradeDraftResponseSchema.parse(result));
  });

  // ── 退回訂正 ──
  app.post('/api/v1/teacher/distributions/:distId/submissions/:submissionId/return', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(ReturnParamsSchema, request.params, '參數格式錯誤');
    const body = parseOrThrow(ReturnSubmissionSchema, request.body, '退回訂正格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      await requireTeacherDistribution(tx, auth, params.distId);
      const rows = await tx
        .select()
        .from(submissions)
        .where(
          and(
            eq(submissions.id, params.submissionId),
            eq(submissions.distributionId, params.distId),
          ),
        );
      const submission = rows[0];
      if (!submission) throw new AppError('NOT_FOUND', '找不到繳交紀錄', 404);
      const now = new Date();
      const updated = await tx
        .update(submissions)
        .set({ status: 'returned', returnReason: body.reason, returnedAt: now, updatedAt: now })
        .where(eq(submissions.id, submission.id))
        .returning();
      await writeAudit(tx, auth, 'assignment.submission_returned', 'submission', submission.id, {
        distributionId: params.distId,
        reason: body.reason,
      });
      return {
        id: updated[0]!.id,
        status: 'returned' as const,
        returnReason: body.reason,
        returnedAt: now.toISOString(),
      };
    });
    return reply.send(ReturnSubmissionResponseSchema.parse(result));
  });

  // ── 缺交催繳（10 分鐘冷卻） ──
  app.post('/api/v1/teacher/distributions/:distId/remind-missing', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const body = parseOrThrow(RemindMissingSchema, request.body ?? {}, '催繳格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      await requireTeacherDistribution(tx, auth, params.distId);
      const data = await getDistributionRowsWithSubmissions(tx, params.distId);
      const missing = data.students
        .filter((student) => !data.submissionsByStudent.has(student.studentId))
        .map((student) => student.studentId);
      const recentRows = await tx
        .select()
        .from(assignmentReminders)
        .where(eq(assignmentReminders.distributionId, params.distId))
        .orderBy(desc(assignmentReminders.createdAt))
        .limit(1);
      const recent = recentRows[0] ?? null;
      const now = new Date();
      if (recent) {
        const elapsed = now.getTime() - recent.createdAt.getTime();
        if (elapsed < ASSIGNMENT_LIMITS.reminderCooldownMs) {
          return {
            sentCount: 0,
            targetStudentIds: [],
            lastSentAt: recent.createdAt.toISOString(),
            cooldownRemainingSeconds: Math.ceil(
              (ASSIGNMENT_LIMITS.reminderCooldownMs - elapsed) / 1000,
            ),
          };
        }
      }
      if (missing.length === 0) {
        return {
          sentCount: 0,
          targetStudentIds: [],
          lastSentAt: recent?.createdAt.toISOString() ?? null,
          cooldownRemainingSeconds: 0,
        };
      }
      const message = body.message ?? '請儘快繳交作業';
      await tx.insert(assignmentReminders).values({
        orgId: auth.orgId,
        distributionId: params.distId,
        sentBy: auth.sub,
        targetStudentIds: missing,
        message,
      });
      return {
        sentCount: missing.length,
        targetStudentIds: missing,
        lastSentAt: now.toISOString(),
        cooldownRemainingSeconds: Math.floor(ASSIGNMENT_LIMITS.reminderCooldownMs / 1000),
      };
    });
    return reply.send(RemindMissingResponseSchema.parse(result));
  });

  // ── 統一發布成績 ──
  app.post('/api/v1/teacher/distributions/:distId/publish-grades', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution } = await requireTeacherDistribution(tx, auth, params.distId);
      const now = new Date();
      await tx
        .update(assignmentDistributions)
        .set({ gradesPublishedAt: now })
        .where(eq(assignmentDistributions.id, distribution.id));
      const updated = await tx
        .update(gradeEntries)
        .set({ gradingStatus: 'published', updatedAt: now })
        .where(
          and(
            eq(gradeEntries.distributionId, distribution.id),
            eq(gradeEntries.gradingStatus, 'draft'),
          ),
        )
        .returning({ id: gradeEntries.id });
      await writeAudit(tx, auth, 'assignment.grades_published', 'assignment_distribution', distribution.id, {
        publishedCount: updated.length,
      });
      return {
        distributionId: distribution.id,
        gradesPublishedAt: now.toISOString(),
        publishedCount: updated.length,
      };
    });
    return reply.send(PublishGradesResponseSchema.parse(result));
  });

  // ── 平時成績冊 ──
  app.get('/api/v1/teacher/courses/:courseId/gradebook', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(CourseParamsSchema, request.params, '班級 ID 格式錯誤');
    const gradebook = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, (tx) =>
      buildGradebook(tx, auth, params.courseId),
    );
    return reply.send(gradebook);
  });

  app.get('/api/v1/teacher/courses/:courseId/gradebook.csv', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(CourseParamsSchema, request.params, '班級 ID 格式錯誤');
    const gradebook = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, (tx) =>
      buildGradebook(tx, auth, params.courseId),
    );
    const header = ['學生編號', '姓名', ...gradebook.columns.map((column) => column.title), '總分', '平均'];
    const lines = [header.map(csvEscape).join(',')];
    for (const student of gradebook.students) {
      const cells = student.cells.map((cell) => {
        if (cell.finalScore !== null) return String(cell.finalScore);
        if (cell.isMissing) return '未交';
        return '—';
      });
      lines.push(
        [
          student.studentId,
          student.studentName,
          ...cells,
          String(student.totalScore),
          student.averageScore === null ? '' : String(student.averageScore),
        ]
          .map(csvEscape)
          .join(','),
      );
    }
    const csv = `\uFEFF${lines.join('\r\n')}\r\n`;
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="gradebook-${gradebook.courseId}.csv"`)
      .send(csv);
  });

  // ── 事後修改分數（必填理由＋雙寫稽核） ──
  app.patch('/api/v1/teacher/grade-entries/:id/override', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '成績 ID 格式錯誤');
    const body = parseOrThrow(OverrideScoreWithAuditSchema, request.body, '分數修改格式錯誤');
    if (body.gradeEntryId !== params.id) {
      throw new AppError('VALIDATION_ERROR', '成績 ID 不一致', 400);
    }
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(gradeEntries).where(eq(gradeEntries.id, params.id));
      const entry = rows[0];
      if (!entry) throw new AppError('NOT_FOUND', '找不到成績紀錄', 404);
      const { assignment } = await requireTeacherDistribution(tx, auth, entry.distributionId);
      const maxScore = Number(assignment.maxScore);
      if (
        assignment.gradingMode !== 'none' &&
        maxScore > 0 &&
        body.newFinalScore > maxScore
      ) {
        throw new AppError('VALIDATION_ERROR', `分數不可超過作業滿分 ${maxScore}`, 400);
      }
      const beforeScore = entry.finalScore !== null ? Number(entry.finalScore) : null;
      let baseScore = entry.baseScore !== null ? Number(entry.baseScore) : null;
      let adjustment = 0;
      if (baseScore === null) {
        baseScore = round2(body.newFinalScore);
        adjustment = 0;
      } else {
        adjustment = round2(body.newFinalScore - baseScore);
      }
      const now = new Date();
      const updated = await tx
        .update(gradeEntries)
        .set({
          baseScore,
          individualAdjustment: adjustment,
          finalScore: body.newFinalScore,
          gradingStatus: entry.gradingStatus === 'ungraded' ? 'draft' : entry.gradingStatus,
          gradedBy: auth.sub,
          gradedAt: now,
          updatedAt: now,
        })
        .where(eq(gradeEntries.id, entry.id))
        .returning();
      await tx.insert(gradeAuditLogs).values({
        orgId: auth.orgId,
        gradeEntryId: entry.id,
        actorId: auth.sub,
        beforeScore,
        afterScore: body.newFinalScore,
        reason: body.reason,
      });
      const auditInserted = await tx
        .insert(auditLogs)
        .values({
          orgId: auth.orgId,
          actorUserId: auth.sub,
          action: 'assignment.grade_override',
          targetType: 'grade_entry',
          targetId: entry.id,
          metaJson: {
            beforeScore,
            afterScore: body.newFinalScore,
            reason: body.reason,
            studentId: entry.studentId,
            distributionId: entry.distributionId,
          },
        })
        .returning({ id: auditLogs.id });
      return {
        gradeEntryId: updated[0]!.id,
        finalScore: Number(updated[0]!.finalScore),
        individualAdjustment: Number(updated[0]!.individualAdjustment),
        auditLogId: auditInserted[0]!.id,
      };
    });
    return reply.send(OverrideGradeResponseSchema.parse(result));
  });

  // ── 雙盲同儕互評：教師分配 ──
  app.post('/api/v1/teacher/distributions/:distId/peer-reviews/allocate', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const body = parseOrThrow(AllocatePeerReviewsSchema, request.body ?? {}, '互評配對格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment } = await requireTeacherDistribution(tx, auth, params.distId);
      const flags = await readFlags(tx, auth.orgId, distribution.courseId);
      assertFlagEnabled(flags, 'peer_review', '同儕互評功能未開啟');
      if (!assignment.peerReviewEnabled) {
        throw new AppError('VALIDATION_ERROR', '此作業未開啟同儕互評', 400);
      }
      const valid = await getValidSubmissionsWithReadyVersion(tx, distribution.id);
      if (valid.length < ASSIGNMENT_LIMITS.peerReviewMinSubmissions) {
        throw new AppError('VALIDATION_ERROR', '有效繳交少於 2 份，尚無法配對互評', 400);
      }
      const existingAssignments = await tx
        .select({ id: peerReviewAssignments.id })
        .from(peerReviewAssignments)
        .where(eq(peerReviewAssignments.distributionId, distribution.id));
      if (existingAssignments.length > 0) {
        const completed = await tx
          .select({ id: peerReviews.id })
          .from(peerReviews)
          .where(
            inArray(
              peerReviews.peerReviewAssignmentId,
              existingAssignments.map((row) => row.id),
            ),
          );
        if (completed.length > 0 && !body.force) {
          throw new AppError(
            'CONFLICT',
            '已有完成的互評，重新配對會清除現有回覆；請確認後以 force=true 重試',
            409,
          );
        }
      }
      await tx
        .delete(peerReviewAssignments)
        .where(eq(peerReviewAssignments.distributionId, distribution.id));
      const targets: Array<{
        submission: SubmissionRow;
        version: VersionRow;
        ownerIds: string[];
        label: string;
      }> = [];
      for (let index = 0; index < valid.length; index += 1) {
        const item = valid[index]!;
        const ownerIds = item.submission.studentId
          ? [item.submission.studentId]
          : item.submission.groupId
            ? await getGroupMemberIds(tx, item.submission.groupId)
            : [];
        targets.push({
          submission: item.submission,
          version: item.version,
          ownerIds,
          label: makeBlindLabel(index),
        });
      }
      const reviewers = [...new Set(targets.flatMap((target) => target.ownerIds))];
      let allocated = 0;
      for (let reviewerIndex = 0; reviewerIndex < reviewers.length; reviewerIndex += 1) {
        const reviewer = reviewers[reviewerIndex]!;
        const candidates = targets.filter((target) => !target.ownerIds.includes(reviewer));
        const count = Math.min(assignment.peerReviewCount, candidates.length);
        if (count === 0) continue;
        const start = reviewerIndex % candidates.length;
        const ordered = [...candidates.slice(start), ...candidates.slice(0, start)].slice(0, count);
        for (const target of ordered) {
          await tx
            .insert(peerReviewAssignments)
            .values({
              orgId: auth.orgId,
              distributionId: distribution.id,
              reviewerStudentId: reviewer,
              targetSubmissionId: target.submission.id,
              blindLabel: target.label,
              status: 'pending',
            })
            .onConflictDoNothing();
          allocated += 1;
        }
      }
      return {
        distributionId: distribution.id,
        validSubmissionCount: valid.length,
        allocatedCount: allocated,
        reviewerCount: reviewers.length,
        anonymousScoreHidden: valid.length < ASSIGNMENT_LIMITS.peerReviewMinClassSize,
      };
    });
    return reply.send(PeerReviewAllocateResponseSchema.parse(result));
  });

  // ── 學生雙盲互評列表 ──
  app.get('/api/v1/student/distributions/:distId/peer-reviews', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment, course } = await requireDistributionContext(tx, params.distId);
      await requireStudentEnrolled(tx, auth, course.id);
      const flags = await readFlags(tx, auth.orgId, course.id);
      assertFlagEnabled(flags, 'peer_review', '同儕互評功能未開啟');
      if (!assignment.peerReviewEnabled) {
        return {
          distributionId: distribution.id,
          peerReviewEnabled: false,
          anonymousScoreHidden: true,
          assignments: [],
        };
      }
      const validCount = await countValidSubmissions(tx, distribution.id);
      const rows = await tx
        .select()
        .from(peerReviewAssignments)
        .where(
          and(
            eq(peerReviewAssignments.distributionId, distribution.id),
            eq(peerReviewAssignments.reviewerStudentId, auth.sub),
          ),
        )
        .orderBy(asc(peerReviewAssignments.assignedAt));
      const assignmentsOut = [];
      for (const row of rows) {
        const subRows = await tx
          .select()
          .from(submissions)
          .where(eq(submissions.id, row.targetSubmissionId));
        const sub = subRows[0] ?? null;
        const versions = sub ? await getVersionsForSubmission(tx, sub.id) : [];
        const latestReady = getLatestReadyVersion(versions);
        const reviewRows = await tx
          .select()
          .from(peerReviews)
          .where(eq(peerReviews.peerReviewAssignmentId, row.id));
        assignmentsOut.push({
          id: row.id,
          distributionId: row.distributionId,
          blindLabel: row.blindLabel,
          status: row.status,
          versionId: latestReady?.id ?? null,
          versionMimeType: latestReady?.mimeType ?? null,
          versionFileSizeBytes: latestReady ? Number(latestReady.fileSizeBytes) : null,
          anonymousScoreHidden: validCount < ASSIGNMENT_LIMITS.peerReviewMinClassSize,
          assignedAt: row.assignedAt.toISOString(),
          submittedAt: reviewRows[0]?.submittedAt.toISOString() ?? null,
        });
      }
      return {
        distributionId: distribution.id,
        peerReviewEnabled: true,
        anonymousScoreHidden: validCount < ASSIGNMENT_LIMITS.peerReviewMinClassSize,
        assignments: assignmentsOut,
      };
    });
    return reply.send(StudentPeerReviewsResponseSchema.parse(result));
  });

  // ── 學生提交雙盲互評 ──
  app.post('/api/v1/student/peer-reviews/:assignId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(PeerReviewParamsSchema, request.params, '互評 ID 格式錯誤');
    const body = parseOrThrow(SubmitPeerReviewSchema, request.body, '互評格式錯誤');
    if (body.peerReviewAssignmentId !== params.assignId) {
      throw new AppError('VALIDATION_ERROR', '互評 ID 不一致', 400);
    }
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx
        .select()
        .from(peerReviewAssignments)
        .where(eq(peerReviewAssignments.id, params.assignId));
      const assignment = rows[0];
      if (!assignment || assignment.reviewerStudentId !== auth.sub) {
        throw new AppError('NOT_FOUND', '找不到互評任務', 404);
      }
      const distRows = await tx
        .select()
        .from(assignmentDistributions)
        .where(eq(assignmentDistributions.id, assignment.distributionId));
      const distribution = distRows[0];
      if (!distribution) throw new AppError('NOT_FOUND', '找不到作業派發', 404);
      const flags = await readFlags(tx, auth.orgId, distribution.courseId);
      assertFlagEnabled(flags, 'peer_review', '同儕互評功能未開啟');
      const isOutlierFlagged = body.comment.trim().length < 10;
      const existing = await tx
        .select()
        .from(peerReviews)
        .where(eq(peerReviews.peerReviewAssignmentId, assignment.id));
      let review: typeof peerReviews.$inferSelect;
      if (existing[0]) {
        const updated = await tx
          .update(peerReviews)
          .set({
            rubricSelections: body.rubricSelections,
            comment: body.comment,
            submittedAt: new Date(),
            isOutlierFlagged,
          })
          .where(eq(peerReviews.id, existing[0].id))
          .returning();
        review = updated[0]!;
      } else {
        const inserted = await tx
          .insert(peerReviews)
          .values({
            orgId: auth.orgId,
            peerReviewAssignmentId: assignment.id,
            rubricSelections: body.rubricSelections,
            comment: body.comment,
            isOutlierFlagged,
          })
          .returning();
        review = inserted[0]!;
      }
      await tx
        .update(peerReviewAssignments)
        .set({ status: 'completed' })
        .where(eq(peerReviewAssignments.id, assignment.id));
      return {
        id: review.id,
        peerReviewAssignmentId: assignment.id,
        isOutlierFlagged,
        status: 'completed' as const,
      };
    });
    return reply.send(SubmitPeerReviewResponseSchema.parse(result));
  });

  // ── 教師互評監控摘要 ──
  app.get('/api/v1/teacher/distributions/:distId/peer-reviews/summary', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution } = await requireTeacherDistribution(tx, auth, params.distId);
      const flags = await readFlags(tx, auth.orgId, distribution.courseId);
      assertFlagEnabled(flags, 'peer_review', '同儕互評功能未開啟');
      const validCount = await countValidSubmissions(tx, distribution.id);
      const rows = await tx
        .select()
        .from(peerReviewAssignments)
        .where(eq(peerReviewAssignments.distributionId, distribution.id))
        .orderBy(asc(peerReviewAssignments.assignedAt));
      const userMap = await loadUsersMap(
        tx,
        [...new Set(rows.map((row) => row.reviewerStudentId))],
      );
      const assignmentsOut = [];
      for (const row of rows) {
        const reviewRows = await tx
          .select()
          .from(peerReviews)
          .where(eq(peerReviews.peerReviewAssignmentId, row.id));
        const review = reviewRows[0] ?? null;
        assignmentsOut.push({
          id: row.id,
          distributionId: row.distributionId,
          blindLabel: row.blindLabel,
          reviewerStudentId: row.reviewerStudentId,
          reviewerName: userMap.get(row.reviewerStudentId)?.displayName ?? '已移除學生',
          targetSubmissionId: row.targetSubmissionId,
          status: row.status,
          review: review
            ? {
                id: review.id,
                rubricSelections: parseRubricSelections(review.rubricSelections),
                comment: review.comment,
                submittedAt: review.submittedAt.toISOString(),
                isOutlierFlagged: review.isOutlierFlagged,
                isExcluded: review.isExcluded,
                excludedReason: review.excludedReason,
              }
            : null,
        });
      }
      return {
        distributionId: distribution.id,
        validSubmissionCount: validCount,
        anonymousScoreHidden: validCount < ASSIGNMENT_LIMITS.peerReviewMinClassSize,
        assignments: assignmentsOut,
      };
    });
    return reply.send(TeacherPeerReviewSummarySchema.parse(result));
  });

  // ── 教師排除離群評分 ──
  app.patch('/api/v1/teacher/peer-reviews/:id/exclude', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const params = parseOrThrow(IdParamsSchema, request.params, '互評 ID 格式錯誤');
    const body = parseOrThrow(ExcludePeerReviewSchema, request.body, '排除格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(peerReviews).where(eq(peerReviews.id, params.id));
      const review = rows[0];
      if (!review) throw new AppError('NOT_FOUND', '找不到互評紀錄', 404);
      const assignRows = await tx
        .select()
        .from(peerReviewAssignments)
        .where(eq(peerReviewAssignments.id, review.peerReviewAssignmentId));
      const assignment = assignRows[0];
      if (!assignment) throw new AppError('NOT_FOUND', '找不到互評任務', 404);
      await requireTeacherDistribution(tx, auth, assignment.distributionId);
      const updated = await tx
        .update(peerReviews)
        .set({
          isExcluded: body.isExcluded,
          excludedReason: body.isExcluded ? (body.excludedReason ?? '教師判定為離群評分') : null,
          excludedBy: body.isExcluded ? auth.sub : null,
        })
        .where(eq(peerReviews.id, review.id))
        .returning();
      return {
        id: updated[0]!.id,
        isExcluded: updated[0]!.isExcluded,
        excludedReason: updated[0]!.excludedReason,
      };
    });
    return reply.send(ExcludePeerReviewResponseSchema.parse(result));
  });

  // ── 學生作業列表 ──
  app.get('/api/v1/student/assignments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const items = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const enrollments = await tx
        .select({ courseId: courseEnrollments.courseId })
        .from(courseEnrollments)
        .where(
          and(
            eq(courseEnrollments.userId, auth.sub),
            eq(courseEnrollments.courseRole, 'student'),
          ),
        );
      const out = [];
      for (const enrollment of enrollments) {
        const courseRows = await tx.select().from(courses).where(eq(courses.id, enrollment.courseId));
        const course = courseRows[0];
        if (!course || course.archivedAt) continue;
        const distRows = await tx
          .select({ distribution: assignmentDistributions, assignment: assignments })
          .from(assignmentDistributions)
          .innerJoin(assignments, eq(assignments.id, assignmentDistributions.assignmentId))
          .where(eq(assignmentDistributions.courseId, course.id))
          .orderBy(asc(assignmentDistributions.dueAt));
        for (const { distribution, assignment } of distRows) {
          out.push(await buildStudentAssignmentItem(tx, auth, distribution, assignment, course));
        }
      }
      return out;
    });
    return reply.send(StudentAssignmentsResponseSchema.parse({ items }));
  });

  // ── 學生作業詳情 ──
  app.get('/api/v1/student/distributions/:distId', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const detail = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment, course } = await requireDistributionContext(tx, params.distId);
      await requireStudentEnrolled(tx, auth, course.id);
      const item = await buildStudentAssignmentItem(tx, auth, distribution, assignment, course);
      const gradeRows = await tx
        .select()
        .from(gradeEntries)
        .where(
          and(
            eq(gradeEntries.distributionId, distribution.id),
            eq(gradeEntries.studentId, auth.sub),
          ),
        );
      const grade = gradeRows[0] ?? null;
      const subInfo = await findSubmissionForStudent(tx, {
        distributionId: distribution.id,
        studentId: auth.sub,
        submissionMode: assignment.submissionMode,
      });
      const versions = subInfo
        ? await getVersionsForSubmission(tx, subInfo.submission.id)
        : [];
      const published =
        distribution.gradesPublishedAt !== null && grade?.gradingStatus === 'published';
      const publishedGrade = published
        ? {
            rubricSelections: parseRubricSelections(grade?.rubricSelections),
            baseScore:
              grade?.baseScore !== null && grade?.baseScore !== undefined
                ? Number(grade.baseScore)
                : null,
            individualAdjustment:
              grade?.individualAdjustment !== null && grade?.individualAdjustment !== undefined
                ? Number(grade.individualAdjustment)
                : 0,
            finalScore:
              grade?.finalScore !== null && grade?.finalScore !== undefined
                ? Number(grade.finalScore)
                : null,
            teacherComment: grade?.teacherComment ?? '',
            gradedAt: grade?.gradedAt?.toISOString() ?? null,
          }
        : null;
      return StudentAssignmentDetailSchema.parse({
        item,
        attachments: parseAttachments(assignment.attachments),
        competencyTags: Array.isArray(assignment.competencyTags) ? assignment.competencyTags : [],
        versions: versions.map((version) => {
          const dto = toVersionDto(version);
          if (!published) dto.annotations = [];
          return dto;
        }),
        publishedGrade,
      });
    });
    return reply.send(detail);
  });

  // ── 學生一鍵加入學習歷程草稿 ──
  app.post('/api/v1/student/distributions/:distId/export-portfolio', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireStudentRole(auth);
    const params = parseOrThrow(DistParamsSchema, request.params, '派發 ID 格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const { distribution, assignment, course } = await requireDistributionContext(tx, params.distId);
      await requireStudentEnrolled(tx, auth, course.id);
      const flags = await readFlags(tx, auth.orgId, course.id);
      assertFlagEnabled(flags, 'portfolio_draft', '學習歷程草稿功能未開啟');
      const subInfo = await findSubmissionForStudent(tx, {
        distributionId: distribution.id,
        studentId: auth.sub,
        submissionMode: assignment.submissionMode,
      });
      if (!subInfo) throw new AppError('NOT_FOUND', '尚未繳交作業', 404);
      const versions = await getVersionsForSubmission(tx, subInfo.submission.id);
      const latestReady = getLatestReadyVersion(versions);
      if (!latestReady) throw new AppError('NOT_FOUND', '繳交檔案尚未完成安全掃描', 404);
      const session = await findSessionForAssignment(tx, {
        orgId: auth.orgId,
        courseId: course.id,
        lessonId: assignment.lessonId,
      });
      if (!session) throw new AppError('CONFLICT', '找不到可連結的課堂，無法建立學習歷程草稿', 409);
      const gradeRows = await tx
        .select()
        .from(gradeEntries)
        .where(
          and(
            eq(gradeEntries.distributionId, distribution.id),
            eq(gradeEntries.studentId, auth.sub),
          ),
        );
      const grade = gradeRows[0] ?? null;
      const published =
        distribution.gradesPublishedAt !== null && grade?.gradingStatus === 'published';
      const contentJson = {
        kind: 'assignment_portfolio_draft',
        assignmentId: assignment.id,
        title: assignment.title,
        unitName: assignment.unitName,
        description: assignment.description,
        versionId: latestReady.id,
        fileName: latestReady.fileName,
        contentSha256: latestReady.contentSha256,
        teacherComment: published ? (grade?.teacherComment ?? '') : null,
        finalScore:
          published && grade?.finalScore !== null && grade?.finalScore !== undefined
            ? Number(grade.finalScore)
            : null,
        exportedAt: new Date().toISOString(),
      };
      const upserted = await upsertPortfolioDraftFromAssignment(tx, {
        orgId: auth.orgId,
        sessionId: session.id,
        courseId: course.id,
        studentUserId: auth.sub,
        assignmentId: assignment.id,
        contentJson,
      });
      return ExportAssignmentPortfolioResponseSchema.parse(upserted);
    });
    return reply.send(result);
  });

  // ── 家長查詢孩子作業進度 ──
  app.get('/api/v1/parent/children/:studentId/assignments', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireParentRole(auth);
    const params = parseOrThrow(ParentParamsSchema, request.params, '學生 ID 格式錯誤');
    const result = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const approved = await isApprovedParent(tx, auth.orgId, auth.sub, params.studentId);
      if (!approved) throw new AppError('FORBIDDEN', '未核准的親子連結', 403);
      const studentRows = await tx
        .select({ id: users.id, displayName: users.displayName })
        .from(users)
        .where(
          and(
            eq(users.id, params.studentId),
            eq(users.orgId, auth.orgId),
            eq(users.role, 'student'),
          ),
        );
      const student = studentRows[0];
      if (!student) throw new AppError('NOT_FOUND', '找不到學生', 404);
      const enrollments = await tx
        .select({ courseId: courseEnrollments.courseId })
        .from(courseEnrollments)
        .where(
          and(
            eq(courseEnrollments.userId, student.id),
            eq(courseEnrollments.courseRole, 'student'),
          ),
        );
      const items = [];
      for (const enrollment of enrollments) {
        const courseRows = await tx.select().from(courses).where(eq(courses.id, enrollment.courseId));
        const course = courseRows[0];
        if (!course || course.archivedAt) continue;
        const flags = await readFlags(tx, auth.orgId, course.id);
        if (!flags.parent_digest) continue;
        const distRows = await tx
          .select({ distribution: assignmentDistributions, assignment: assignments })
          .from(assignmentDistributions)
          .innerJoin(assignments, eq(assignments.id, assignmentDistributions.assignmentId))
          .where(eq(assignmentDistributions.courseId, course.id))
          .orderBy(asc(assignmentDistributions.dueAt));
        for (const { distribution, assignment } of distRows) {
          const subInfo = await findSubmissionForStudent(tx, {
            distributionId: distribution.id,
            studentId: student.id,
            submissionMode: assignment.submissionMode,
          });
          const gradeRows = await tx
            .select()
            .from(gradeEntries)
            .where(
              and(
                eq(gradeEntries.distributionId, distribution.id),
                eq(gradeEntries.studentId, student.id),
              ),
            );
          const grade = gradeRows[0] ?? null;
          const published =
            distribution.gradesPublishedAt !== null && grade?.gradingStatus === 'published';
          const submissionStatus = !subInfo
            ? ('missing' as const)
            : subInfo.submission.status === 'returned'
              ? ('returned' as const)
              : subInfo.submission.isLate
                ? ('late' as const)
                : ('submitted' as const);
          items.push({
            distributionId: distribution.id,
            assignmentId: assignment.id,
            courseId: course.id,
            courseName: course.name,
            title: assignment.title,
            dueAt: distribution.dueAt.toISOString(),
            maxScore: Number(assignment.maxScore),
            gradesPublishedAt: distribution.gradesPublishedAt?.toISOString() ?? null,
            published,
            submissionStatus,
            finalScore:
              published && grade?.finalScore !== null && grade?.finalScore !== undefined
                ? Number(grade.finalScore)
                : null,
            teacherComment: published ? (grade?.teacherComment ?? '') : null,
            rubricSelections: published ? parseRubricSelections(grade?.rubricSelections) : null,
            showRubricToStudents: assignment.showRubricToStudents,
            rubricSnapshot: assignment.showRubricToStudents
              ? parseRubricSnapshot(assignment.rubricSnapshot)
              : null,
          });
        }
      }
      return ParentAssignmentsResponseSchema.parse({
        studentId: student.id,
        studentName: student.displayName,
        items,
      });
    });
    return reply.send(result);
  });
}
