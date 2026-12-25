import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  aiArtifacts,
  courseEnrollments,
  courses,
  errorNotebookEntries,
  errorNotebookPrintExports,
  errorReviewLogs,
  selfAssessmentAttempts,
  selfAssessmentQuestions,
  selfAssessments,
  selfDirectedExports,
  selfDirectedLogs,
  selfDirectedPlanRevisions,
  selfDirectedPlans,
  sessions,
  users,
  type Database,
  type TenantTransaction,
} from '@comclass/db';
import {
  AiSplitPlanModelOutputSchema,
  LEARNING_BLOCK_LIMITS,
  SocraticHintModelOutputSchema,
  type AiSplitPlanResponse,
  type ErrorNotebookEntry,
  type ErrorNotebookPrintExport,
  type ParentLearningBlocksDigest,
  type SelfAssessmentQuestionPublic,
  type SelfAssessmentQuestion,
  type SelfAssessment,
  type SelfDirectedExport,
  type SelfDirectedLog,
  type SelfDirectedMilestone,
  type SelfDirectedPlan,
  type SelfDirectedPlanRevision,
  type TeacherSelfDirectedPlan,
} from '@comclass/contracts';
import { AppError } from '../../errors.js';
import {
  buildTutorSystemPrompt,
  postcheckTutorReply,
  precheckUserMessage,
} from '../ai/safety.js';
import type { AuthClaims } from '../auth/jwt.js';
import {
  extractJsonObject,
  isApprovedParent,
  isOrgAdmin,
  requireCourseTeacher,
  requireStudentEnrolled,
  writeAiAudit,
  writeAudit,
} from '../assignments/service.js';

export type SelfDirectedPlanRow = typeof selfDirectedPlans.$inferSelect;
export type SelfDirectedLogRow = typeof selfDirectedLogs.$inferSelect;
export type SelfDirectedRevisionRow = typeof selfDirectedPlanRevisions.$inferSelect;
export type SelfDirectedExportRow = typeof selfDirectedExports.$inferSelect;
export type ErrorEntryRow = typeof errorNotebookEntries.$inferSelect;
export type ErrorPrintExportRow = typeof errorNotebookPrintExports.$inferSelect;
export type SelfAssessmentRow = typeof selfAssessments.$inferSelect;
export type SelfAssessmentQuestionRow = typeof selfAssessmentQuestions.$inferSelect;

export type LearningBlockFlagKey =
  | 'self_directed_plan'
  | 'self_assessment_errorlog'
  | 'ai_tutor'
  | 'portfolio_draft'
  | 'parent_digest';

export function assertLearningFlag(
  flags: Record<string, boolean>,
  key: LearningBlockFlagKey,
  message: string,
): void {
  if (!flags[key]) throw new AppError('NOT_FOUND', message, 404);
}

export function requireStudentRole(auth: AuthClaims): void {
  if (auth.role !== 'student') throw new AppError('FORBIDDEN', '僅學生可執行此操作', 403);
}

export function requireParentRole(auth: AuthClaims): void {
  if (auth.role !== 'parent') throw new AppError('FORBIDDEN', '僅家長可查詢此資料', 403);
}

export function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function toSelfDirectedLogDto(row: SelfDirectedLogRow): SelfDirectedLog {
  return {
    id: row.id,
    planId: row.planId,
    weekNo: row.weekNo,
    hoursSpent: Number(row.hoursSpent),
    moodStatus: row.moodStatus,
    summary: row.summary,
    scanStatus: row.scanStatus,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes !== null ? Number(row.fileSizeBytes) : null,
    exifStripped: row.exifStripped,
    scannedAt: iso(row.scannedAt),
    teacherAcknowledgedAt: iso(row.teacherAcknowledgedAt),
    hasPhoto: Boolean(row.originalKey || row.s3Key || row.scanStatus !== 'none'),
    photoReady: row.scanStatus === 'ready' && Boolean(row.s3Key),
    createdAt: row.createdAt.toISOString(),
  };
}

export function toSelfDirectedRevisionDto(
  row: SelfDirectedRevisionRow,
  actorName?: string,
): SelfDirectedPlanRevision {
  return {
    id: row.id,
    planId: row.planId,
    actorId: row.actorId,
    ...(actorName ? { actorName } : {}),
    revisionType: row.revisionType,
    reason: row.reason,
    snapshotBefore: (row.snapshotBefore as SelfDirectedPlanRevision['snapshotBefore']) ?? null,
    snapshotAfter: (row.snapshotAfter as SelfDirectedPlanRevision['snapshotAfter']) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toSelfDirectedExportDto(row: SelfDirectedExportRow): SelfDirectedExport {
  return {
    id: row.id,
    planId: row.planId,
    reflection: row.reflection,
    status: row.status,
    fileSizeBytes: row.fileSizeBytes !== null ? Number(row.fileSizeBytes) : null,
    within4mbLimit: row.within4mbLimit,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    completedAt: iso(row.completedAt),
  };
}

export function toErrorEntryDto(row: ErrorEntryRow): ErrorNotebookEntry {
  return {
    id: row.id,
    courseId: row.courseId,
    sourceType: row.sourceType,
    sourceQuestionId: row.sourceQuestionId,
    subject: row.subject,
    unitName: row.unitName,
    title: row.title,
    questionText: row.questionText,
    causes: Array.isArray(row.causes) ? (row.causes as ErrorNotebookEntry['causes']) : [],
    solutionNote: row.solutionNote,
    masteredCount: row.masteredCount,
    lastReviewedAt: iso(row.lastReviewedAt),
    nextReviewAt: iso(row.nextReviewAt),
    scanStatus: row.scanStatus,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes !== null ? Number(row.fileSizeBytes) : null,
    exifStripped: row.exifStripped,
    scannedAt: iso(row.scannedAt),
    rotationDeg: row.rotationDeg as ErrorNotebookEntry['rotationDeg'],
    hasPhoto: Boolean(row.originalKey || row.s3Key || row.scanStatus !== 'none'),
    photoReady: row.scanStatus === 'ready' && Boolean(row.s3Key),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toErrorPrintExportDto(row: ErrorPrintExportRow): ErrorNotebookPrintExport {
  return {
    id: row.id,
    studentId: row.studentId,
    subject: row.subject,
    unitName: row.unitName,
    entryIds: Array.isArray(row.entryIds) ? (row.entryIds as string[]) : [],
    status: row.status,
    fileSizeBytes: row.fileSizeBytes !== null ? Number(row.fileSizeBytes) : null,
    createdAt: row.createdAt.toISOString(),
    completedAt: iso(row.completedAt),
  };
}

export function toQuestionPublicDto(row: SelfAssessmentQuestionRow): SelfAssessmentQuestionPublic {
  return {
    id: row.id,
    orderIndex: row.orderIndex,
    conceptTag: row.conceptTag,
    stem: row.stem,
    options: Array.isArray(row.options) ? (row.options as string[]) : [],
  };
}

export function toQuestionTeacherDto(row: SelfAssessmentQuestionRow): SelfAssessmentQuestion {
  return {
    ...toQuestionPublicDto(row),
    correctIndex: row.correctIndex,
    explanation: row.explanation,
  };
}

export function toSelfAssessmentDto(
  row: SelfAssessmentRow,
  questions: SelfAssessmentQuestionRow[],
): SelfAssessment {
  return {
    id: row.id,
    courseId: row.courseId,
    subject: row.subject,
    unitName: row.unitName,
    title: row.title,
    phase: row.phase,
    isPublished: row.isPublished,
    createdAt: row.createdAt.toISOString(),
    questions: questions.map(toQuestionPublicDto),
  };
}

export function planSnapshot(plan: SelfDirectedPlanRow): {
  title: string;
  motivation: string;
  targetHours: number;
  milestones: SelfDirectedMilestone[];
} {
  return {
    title: plan.title,
    motivation: plan.motivation,
    targetHours: Number(plan.targetHours),
    milestones: Array.isArray(plan.milestones)
      ? (plan.milestones as SelfDirectedMilestone[])
      : [],
  };
}

export async function getActorNames(
  tx: TenantTransaction,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await tx
    .select({ id: users.id, displayName: users.displayName })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((row) => [row.id, row.displayName]));
}

export async function buildSelfDirectedPlanDto(
  tx: TenantTransaction,
  plan: SelfDirectedPlanRow,
): Promise<SelfDirectedPlan> {
  const [logs, revisions, exports, courseRows, advisorRows] = await Promise.all([
    tx
      .select()
      .from(selfDirectedLogs)
      .where(eq(selfDirectedLogs.planId, plan.id))
      .orderBy(desc(selfDirectedLogs.createdAt)),
    tx
      .select()
      .from(selfDirectedPlanRevisions)
      .where(eq(selfDirectedPlanRevisions.planId, plan.id))
      .orderBy(desc(selfDirectedPlanRevisions.createdAt)),
    tx
      .select()
      .from(selfDirectedExports)
      .where(eq(selfDirectedExports.planId, plan.id))
      .orderBy(desc(selfDirectedExports.createdAt)),
    plan.courseId
      ? tx.select({ name: courses.name }).from(courses).where(eq(courses.id, plan.courseId))
      : Promise.resolve([]),
    plan.advisorTeacherId
      ? tx.select({ name: users.displayName }).from(users).where(eq(users.id, plan.advisorTeacherId))
      : Promise.resolve([]),
  ]);
  const actorNames = await getActorNames(tx, revisions.map((row) => row.actorId));
  const totalHours = logs.reduce((sum, log) => sum + Number(log.hoursSpent), 0);
  return {
    id: plan.id,
    studentId: plan.studentId,
    courseId: plan.courseId,
    courseName: courseRows[0]?.name ?? null,
    advisorTeacherId: plan.advisorTeacherId,
    advisorTeacherName: advisorRows[0]?.name ?? null,
    academicTerm: plan.academicTerm,
    category: plan.category,
    title: plan.title,
    motivation: plan.motivation,
    targetHours: Number(plan.targetHours),
    milestones: Array.isArray(plan.milestones)
      ? (plan.milestones as SelfDirectedMilestone[])
      : [],
    status: plan.status,
    approvedAt: iso(plan.approvedAt),
    approvedBy: plan.approvedBy,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
    totalHours: Math.round(totalHours * 10) / 10,
    logs: logs.map(toSelfDirectedLogDto),
    revisions: revisions.map((row) => toSelfDirectedRevisionDto(row, actorNames.get(row.actorId))),
    exports: exports.map(toSelfDirectedExportDto),
  };
}

export async function buildTeacherPlanDto(
  tx: TenantTransaction,
  plan: SelfDirectedPlanRow,
): Promise<TeacherSelfDirectedPlan> {
  const base = await buildSelfDirectedPlanDto(tx, plan);
  const studentRows = await tx
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, plan.studentId));
  const latestLog = base.logs[0] ?? null;
  return {
    ...base,
    studentName: studentRows[0]?.displayName ?? '學生',
    latestLogAt: latestLog?.createdAt ?? null,
    latestLogSummary: latestLog?.summary ?? null,
    latestMood: latestLog?.moodStatus ?? null,
    revisionCount: base.revisions.length,
    guidanceCount: base.revisions.filter((rev) => rev.revisionType === 'teacher_feedback').length,
  };
}

export function planAttentionState(
  plan: SelfDirectedPlanRow,
  latestLog: SelfDirectedLogRow | null,
  now = new Date(),
): 'needs_approval' | 'stuck' | 'smooth' | 'other' {
  if (plan.status === 'pending_approval') return 'needs_approval';
  if (plan.status !== 'active') return 'other';
  if (!latestLog) return 'stuck';
  if (latestLog.moodStatus === 'stuck') return 'stuck';
  const days = (now.getTime() - latestLog.createdAt.getTime()) / (1000 * 60 * 60 * 24);
  if (days > 14) return 'stuck';
  return 'smooth';
}

export async function findAdvisorTeacherId(
  tx: TenantTransaction,
  courseId: string | null | undefined,
): Promise<string | null> {
  if (!courseId) return null;
  const courseRows = await tx
    .select({ createdBy: courses.createdBy })
    .from(courses)
    .where(eq(courses.id, courseId));
  const course = courseRows[0];
  if (!course) throw new AppError('NOT_FOUND', '找不到班級', 404);
  if (course.createdBy) return course.createdBy;
  const teacherRows = await tx
    .select({ userId: courseEnrollments.userId })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.courseId, courseId),
        inArray(courseEnrollments.courseRole, ['teacher', 'co_teacher']),
      ),
    )
    .limit(1);
  return teacherRows[0]?.userId ?? null;
}

export async function requireStudentPlan(
  tx: TenantTransaction,
  auth: AuthClaims,
  planId: string,
): Promise<SelfDirectedPlanRow> {
  requireStudentRole(auth);
  const rows = await tx.select().from(selfDirectedPlans).where(eq(selfDirectedPlans.id, planId));
  const plan = rows[0];
  if (!plan || plan.studentId !== auth.sub) {
    throw new AppError('NOT_FOUND', '找不到自主學習計畫', 404);
  }
  return plan;
}

export async function requireTeacherPlan(
  tx: TenantTransaction,
  auth: AuthClaims,
  planId: string,
): Promise<SelfDirectedPlanRow> {
  const rows = await tx.select().from(selfDirectedPlans).where(eq(selfDirectedPlans.id, planId));
  const plan = rows[0];
  if (!plan) throw new AppError('NOT_FOUND', '找不到自主學習計畫', 404);
  if (isOrgAdmin(auth)) return plan;
  if (plan.advisorTeacherId === auth.sub) return plan;
  if (plan.courseId) {
    try {
      await requireCourseTeacher(tx, auth, plan.courseId);
      return plan;
    } catch {
      // fall through
    }
  }
  throw new AppError('NOT_FOUND', '找不到自主學習計畫', 404);
}

export async function getTaughtCourseIds(
  tx: TenantTransaction,
  auth: AuthClaims,
): Promise<Set<string>> {
  const courseRows = await tx.select().from(courses);
  const ids = new Set<string>();
  if (isOrgAdmin(auth)) {
    for (const course of courseRows) ids.add(course.id);
    return ids;
  }
  for (const course of courseRows) {
    if (course.createdBy === auth.sub) ids.add(course.id);
  }
  const enrollments = await tx
    .select({ courseId: courseEnrollments.courseId })
    .from(courseEnrollments)
    .where(
      and(
        eq(courseEnrollments.userId, auth.sub),
        inArray(courseEnrollments.courseRole, ['teacher', 'co_teacher']),
      ),
    );
  for (const row of enrollments) ids.add(row.courseId);
  return ids;
}

export function fallbackMilestones(input: {
  title: string;
  category: string;
  motivation?: string;
}): SelfDirectedMilestone[] {
  const focus = input.title || '自主學習主題';
  const categoryLabel: Record<string, string> = {
    coding: '程式實作',
    language: '語言自學',
    science: '自然探究',
    humanities: '人文田野',
    other: '自主探索',
  };
  const label = categoryLabel[input.category] ?? '自主探索';
  return [
    {
      title: `階段一：${focus}的起步準備`,
      weeks: '第 1–3 週',
      hours: 3,
      description: `認識${label}所需工具與資料，設定可達成的小目標並完成第一個練習。`,
    },
    {
      title: `階段二：${focus}的核心實作`,
      weeks: '第 4–9 週',
      hours: 6,
      description: '完成第一個可運作的小成果，記錄遇到的問題與修正方式。',
    },
    {
      title: `階段三：${focus}的實測與微調`,
      weeks: '第 10–14 週',
      hours: 5,
      description: '實際測試成果，依回饋縮小或調整範圍，留下失敗與修正紀錄。',
    },
    {
      title: `階段四：${focus}的成果與反思`,
      weeks: '第 15–18 週',
      hours: 4,
      description: '整理作品與學習紀錄，撰寫反思並完成多元表現報告。',
    },
  ];
}

export function buildAiSplitPrompt(input: {
  title: string;
  category: string;
  motivation: string;
}): string {
  return `請以台灣高中 108 課綱自主學習為情境，將以下主題拆成 4 階段、共 18 週的進度草稿。只輸出 JSON，欄位固定為 milestones 陣列，每筆含 title（階段名稱）、weeks（週次區間，例如 第 1–3 週）、hours（建議時數，數字）、description（具體可執行內容，1–300 字）。主題：${input.title}；類別：${input.category}；動機：${input.motivation || '未填寫'}。所有文字使用臺灣正體中文。`;
}

export async function splitPlanWithAi(
  db: Database,
  deps: { llm: import('../ai/llm.js').LlmClient | null },
  input: {
    orgId: string;
    userId: string;
    planId: string;
    title: string;
    category: string;
    motivation: string;
  },
): Promise<AiSplitPlanResponse> {
  const fallback = fallbackMilestones(input);
  let milestones = fallback;
  let mode: 'ai' | 'fallback' = 'fallback';
  let message: string | null = '目前未啟用 AI 模型，已套用 4 階段標準進度草稿，可自由修改。';
  let model: string | null = null;
  let reason = 'fallback_no_model';
  if (deps.llm) {
    model = deps.llm.model;
    try {
      const content = await deps.llm.chat(
        [
          { role: 'system', content: '你是台灣高中自主學習的課程設計助手，只回傳合法 JSON。' },
          { role: 'user', content: buildAiSplitPrompt(input) },
        ],
        { maxTokens: 2500, temperature: 0.3 },
      );
      const parsedJson = content ? extractJsonObject(content) : null;
      const parsed = parsedJson ? AiSplitPlanModelOutputSchema.safeParse(parsedJson) : null;
      if (parsed?.success) {
        milestones = parsed.data.milestones;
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
  await writeAiAudit(db, {
    orgId: input.orgId,
    userId: input.userId,
    eventType: 'self_directed_plan_split',
    taskKey: 'self_directed_plan_split',
    model,
    decision: mode,
    reason,
    inputText: JSON.stringify({ title: input.title, category: input.category, motivation: input.motivation }),
    outputText: JSON.stringify({ milestones }),
  });
  return { mode, milestones, message };
}

export function validateUploadKey(input: {
  orgId: string;
  scope: 'self-directed' | 'error-notebook';
  uploadId: string;
  originalKey: string;
}): string {
  const expected = `quarantine/learning-blocks/${input.orgId}/${input.scope}/${input.uploadId}`;
  if (input.originalKey !== expected) {
    throw new AppError('VALIDATION_ERROR', '附件上傳金鑰不合法', 400);
  }
  return expected;
}

export function buildFallbackHint(entry: ErrorEntryRow, hintLevel: number): string {
  const step = Math.min(3, Math.max(1, hintLevel || 1));
  if (step === 1) {
    return `先別急著看解答。請重新讀一次「${entry.title}」：題目給了哪些已知條件？最後要求的是哪一個量？把你的想法寫在紙上。`;
  }
  if (step === 2) {
    return `想想「${entry.unitName}」這個單元最重要的核心概念是什麼？把已知條件畫成圖或列成式子，看看目前還缺哪一步。`;
  }
  return '現在請你親手把式子寫下來，檢查正負號、單位與計算步驟；完成後再按「我已自己重算，核對解法」對照。';
}

export async function requestErrorHint(
  db: Database,
  deps: { llm: import('../ai/llm.js').LlmClient | null },
  input: {
    orgId: string;
    userId: string;
    entry: ErrorEntryRow;
    message: string;
    hintLevel: number;
  },
): Promise<{
  reply: string;
  hintLevel: number;
  flagged: boolean;
  category: string | null;
  mode: 'ai' | 'fallback';
}> {
  const requestedLevel = Math.min(
    LEARNING_BLOCK_LIMITS.maxHintLevel,
    Math.max(1, input.hintLevel || 1),
  );
  const precheck = precheckUserMessage(input.message);
  if (!precheck.allowed) {
    const safeReply =
      precheck.safeReply ?? '我們回到題目本身，先從你卡住的步驟開始討論。';
    await writeAiAudit(db, {
      orgId: input.orgId,
      userId: input.userId,
      eventType: 'error_notebook_hint',
      taskKey: 'error_notebook_socratic_hint',
      model: null,
      decision: 'blocked',
      reason: `precheck:${precheck.category ?? 'unknown'}`,
      inputText: input.message,
      outputText: safeReply,
    });
    return {
      reply: safeReply,
      hintLevel: requestedLevel,
      flagged: true,
      category: precheck.category,
      mode: 'fallback',
    };
  }
  let reply = buildFallbackHint(input.entry, requestedLevel);
  let mode: 'ai' | 'fallback' = 'fallback';
  let model: string | null = null;
  let reason = 'fallback_no_model';
  if (deps.llm) {
    model = deps.llm.model;
    try {
      const systemPrompt = buildTutorSystemPrompt({
        stage: 'high',
        subject: input.entry.subject,
        curriculumCodes: [],
        hintLevel: requestedLevel,
      });
      const content = await deps.llm.chat(
        [
          { role: 'system', content: `${systemPrompt}\n只輸出 JSON：{"reply":"..."}，reply 為不超過 120 字的引導問題或提示。` },
          {
            role: 'user',
            content: `題目：${input.entry.title}\n單元：${input.entry.unitName}\n題目內容：${input.entry.questionText || '（照片題，請引導學生重讀題目）'}\n學生訊息：${input.message}\n提示層級：${requestedLevel}/3`,
          },
        ],
        { maxTokens: 1200, temperature: 0.2 },
      );
      const parsedJson = content ? extractJsonObject(content) : null;
      const parsed = parsedJson ? SocraticHintModelOutputSchema.safeParse(parsedJson) : null;
      if (parsed?.success) {
        reply = parsed.data.reply;
        mode = 'ai';
        reason = 'ai_success';
      } else {
        reason = 'fallback_invalid_output';
      }
    } catch {
      reason = 'fallback_llm_error';
    }
  }
  const postcheck = postcheckTutorReply(reply);
  const finalReply = postcheck.reply;
  await writeAiAudit(db, {
    orgId: input.orgId,
    userId: input.userId,
    eventType: 'error_notebook_hint',
    taskKey: 'error_notebook_socratic_hint',
    model,
    decision: postcheck.flagged ? 'flagged' : mode,
    reason: postcheck.flagged ? 'postcheck:answer_leak' : reason,
    inputText: input.message,
    outputText: finalReply,
  });
  return {
    reply: finalReply,
    hintLevel: requestedLevel,
    flagged: postcheck.flagged,
    category: postcheck.category,
    mode,
  };
}

export async function requestVariantQuestion(
  db: Database,
  deps: { llm: import('../ai/llm.js').LlmClient | null },
  input: { orgId: string; userId: string; entry: ErrorEntryRow },
): Promise<{ question: string; mode: 'ai' | 'fallback' }> {
  const fallback = `變式練習：請把「${input.entry.title}」中的已知數字或條件替換成另一組數值，先在紙上重新列式推導一次，再對照原題解法檢查步驟。`;
  let question = fallback;
  let mode: 'ai' | 'fallback' = 'fallback';
  let model: string | null = null;
  let reason = 'fallback_no_model';
  if (deps.llm) {
    model = deps.llm.model;
    try {
      const content = await deps.llm.chat(
        [
          { role: 'system', content: '你是台灣高中教師，請出同概念但換數字的變式練習題。只輸出 JSON：{"question":"..."}。不要附答案。' },
          {
            role: 'user',
            content: `科目：${input.entry.subject}\n單元：${input.entry.unitName}\n原題：${input.entry.title}\n題目內容：${input.entry.questionText || '（照片題）'}\n請產生一題同概念變式題，不要提供解答或最終數值答案。`,
          },
        ],
        { maxTokens: 1200, temperature: 0.4 },
      );
      const parsedJson = content ? extractJsonObject(content) : null;
      const parsed = parsedJson
        ? SocraticHintModelOutputSchema.safeParse({ reply: (parsedJson as { question?: string }).question })
        : null;
      if (parsed?.success) {
        question = parsed.data.reply;
        mode = 'ai';
        reason = 'ai_success';
      } else {
        reason = 'fallback_invalid_output';
      }
    } catch {
      reason = 'fallback_llm_error';
    }
  }
  const postcheck = postcheckTutorReply(question);
  const finalQuestion = postcheck.reply;
  await writeAiAudit(db, {
    orgId: input.orgId,
    userId: input.userId,
    eventType: 'error_notebook_variant',
    taskKey: 'error_notebook_variant',
    model,
    decision: postcheck.flagged ? 'flagged' : mode,
    reason: postcheck.flagged ? 'postcheck:answer_leak' : reason,
    inputText: JSON.stringify({ entryId: input.entry.id, title: input.entry.title }),
    outputText: finalQuestion,
  });
  return { question: finalQuestion, mode };
}

export function startOfTaipeiWeek(now = new Date()): Date {
  const taipeiMs = now.getTime() + 8 * 60 * 60 * 1000;
  const taipei = new Date(taipeiMs);
  const day = taipei.getUTCDay();
  const diff = (day + 6) % 7;
  const mondayTaipei = Date.UTC(
    taipei.getUTCFullYear(),
    taipei.getUTCMonth(),
    taipei.getUTCDate() - diff,
    0,
    0,
    0,
  );
  return new Date(mondayTaipei - 8 * 60 * 60 * 1000);
}

export async function getParentLearningBlocksDigest(
  tx: TenantTransaction,
  orgId: string,
  parentUserId: string,
  studentUserId: string,
): Promise<ParentLearningBlocksDigest> {
  const approved = await isApprovedParent(tx, orgId, parentUserId, studentUserId);
  if (!approved) throw new AppError('FORBIDDEN', '未核准的親子連結', 403);
  const plans = await tx
    .select()
    .from(selfDirectedPlans)
    .where(eq(selfDirectedPlans.studentId, studentUserId));
  const planIds = plans.map((plan) => plan.id);
  const logs = planIds.length
    ? await tx
        .select()
        .from(selfDirectedLogs)
        .where(inArray(selfDirectedLogs.planId, planIds))
    : [];
  const weekStart = startOfTaipeiWeek();
  const selfDirectedHours = logs.reduce((sum, log) => sum + Number(log.hoursSpent), 0);
  const targetHours = plans
    .filter((plan) => plan.status !== 'archived')
    .reduce((sum, plan) => sum + Number(plan.targetHours), 0);
  const loggedThisWeek = logs.some((log) => log.createdAt.getTime() >= weekStart.getTime());
  const reviews = await tx
    .select()
    .from(errorReviewLogs)
    .where(eq(errorReviewLogs.studentId, studentUserId));
  const weeklyReviews = reviews.filter((row) => row.createdAt.getTime() >= weekStart.getTime());
  return {
    studentId: studentUserId,
    selfDirectedHours: Math.round(selfDirectedHours * 10) / 10,
    targetHours: Math.round(targetHours * 10) / 10,
    loggedThisWeek,
    weeklyReviewedErrors: weeklyReviews.length,
    weeklyMasteredErrors: weeklyReviews.filter((row) => row.outcome === 'mastered').length,
  };
}

export async function syncSelfDirectedPortfolioDraft(
  tx: TenantTransaction,
  input: {
    orgId: string;
    studentUserId: string;
    plan: SelfDirectedPlanRow;
    contentJson: Record<string, unknown>;
  },
): Promise<{ artifactId: string; mode: 'created' | 'updated' | 'existing' } | null> {
  if (!input.plan.courseId) return null;
  const sessionRows = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.orgId, input.orgId),
        eq(sessions.courseId, input.plan.courseId),
      ),
    )
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  const sessionId = sessionRows[0]?.id;
  if (!sessionId) return null;
  const existing = await tx
    .select()
    .from(aiArtifacts)
    .where(
      and(
        eq(aiArtifacts.orgId, input.orgId),
        eq(aiArtifacts.sessionId, sessionId),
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
      sessionId,
      courseId: input.plan.courseId,
      studentUserId: input.studentUserId,
      artifactType: 'portfolio_draft',
      status: 'draft',
      contentJson: input.contentJson,
      generationMode: 'template_fallback',
    })
    .returning({ id: aiArtifacts.id });
  return { artifactId: inserted[0]!.id, mode: 'created' };
}

export async function requireCourseTeacherForLearning(
  tx: TenantTransaction,
  auth: AuthClaims,
  courseId: string,
): Promise<typeof courses.$inferSelect> {
  return requireCourseTeacher(tx, auth, courseId);
}

export async function requireStudentEnrolledForLearning(
  tx: TenantTransaction,
  auth: AuthClaims,
  courseId: string,
): Promise<void> {
  await requireStudentEnrolled(tx, auth, courseId);
}

export async function writeLearningAudit(
  tx: TenantTransaction,
  auth: AuthClaims,
  action: string,
  targetType: string,
  targetId: string,
  meta: Record<string, unknown>,
): Promise<void> {
  await writeAudit(tx, auth, action, targetType, targetId, meta);
}

export async function getCourseName(
  tx: TenantTransaction,
  courseId: string | null,
): Promise<string | null> {
  if (!courseId) return null;
  const rows = await tx.select({ name: courses.name }).from(courses).where(eq(courses.id, courseId));
  return rows[0]?.name ?? null;
}

export async function getSelfAssessmentQuestions(
  tx: TenantTransaction,
  assessmentId: string,
): Promise<SelfAssessmentQuestionRow[]> {
  return tx
    .select()
    .from(selfAssessmentQuestions)
    .where(eq(selfAssessmentQuestions.assessmentId, assessmentId))
    .orderBy(asc(selfAssessmentQuestions.orderIndex));
}

export async function getAssessmentAttemptCount(
  tx: TenantTransaction,
  assessmentId: string,
): Promise<number> {
  const rows = await tx
    .select({ count: sql<number>`count(distinct ${selfAssessmentAttempts.studentId})::int` })
    .from(selfAssessmentAttempts)
    .where(eq(selfAssessmentAttempts.assessmentId, assessmentId));
  return Number(rows[0]?.count ?? 0);
}
