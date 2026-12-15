import { createHash } from 'node:crypto';
import { and, eq, gte, inArray, isNotNull } from 'drizzle-orm';
import {
  aiArtifacts,
  aiAuditEvents,
  lessons,
  mediaAssets,
  moduleFlags,
  organizations,
  quizSubmissions,
  resolveModel,
  sessionEvents,
  sessionParticipants,
  sessions,
  users,
  videoMakeupAssignments,
  videoRecordings,
  withTenantContext,
  type AiTaskRegistryEntry,
  type Database,
  type TenantTransaction,
} from '@comclass/db';
import {
  DEFAULT_MODULE_FLAGS,
  ModuleFlagsPatchSchema,
  ModuleFlagsSchema,
  buildParentDigestSystemPrompt,
  buildPortfolioSystemPrompt,
  buildRubricSystemPrompt,
  buildTransparencyMetrics,
  findEvaluativeTerm,
  postcheckArtifactContent,
  stageFromGradeBand,
  type LlmClient,
  type ParentReportContent,
  type PortfolioDraftContent,
  type PortfolioMakeupCompletion,
  type PortfolioRepresentativeWork,
  type RubricAssessmentContent,
  type SharedClassWork,
  type TransparencyMetrics,
} from '@comclass/contracts';

export interface ArtifactsDeps {
  db: Database;
  llm?: LlmClient | null;
  aiBudgetMs?: number;
  now?: () => Date;
}

export interface ArtifactsRunResult {
  sessionId: string;
  students: number;
  created: number;
  aiEnhanced: number;
  skipped?: 'not_ended' | 'no_students' | 'disabled';
}

interface BlockLike {
  id: string;
  type: string;
  title?: string;
  curriculumCodes?: string[];
  payload?: Record<string, unknown>;
}

interface MakeupRow {
  recordingId: string;
  title: string;
  status: 'assigned' | 'watched' | 'completed';
  watchedSeconds: number;
  requiredSeconds: number;
  completedAt: Date | null;
}

interface StudentComputed {
  studentId: string;
  displayName: string;
  portfolio: PortfolioDraftContent;
  rubric: RubricAssessmentContent;
  parent: ParentReportContent;
  transparency: TransparencyMetrics;
  counts: { quizCount: number; reflectionCount: number; makeupCompleted: number; fieldCount: number };
  aiDialogueCount: number;
  guidedCount: number;
  selfRevisionCount: number;
}

function sha16(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function safeGenerated(text: string, fallback: string, maxLength = 200): string {
  const trimmed = text.trim();
  if (!trimmed) return fallback;
  if (findEvaluativeTerm(trimmed)) return fallback;
  return trimmed.slice(0, maxLength);
}

function summarizeAnswers(answers: Record<string, unknown>): string {
  const filled = Object.values(answers).filter((value) => {
    if (value === null || value === undefined) return false;
    if (typeof value === 'string') return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    return true;
  }).length;
  return `完成 ${filled} 項作答`;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function mergePortfolioContent(
  template: PortfolioDraftContent,
  parsed: Record<string, unknown>,
): unknown {
  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 600)
      : template.summary;
  const topics = Array.isArray(parsed.inquiryTopics)
    ? parsed.inquiryTopics
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 80))
        .slice(0, 5)
    : template.inquiryTopics;
  return {
    ...template,
    summary,
    inquiryTopics: topics.length > 0 ? topics : template.inquiryTopics,
  };
}

function mergeRubricContent(
  template: RubricAssessmentContent,
  parsed: Record<string, unknown>,
): unknown {
  const criteria = Array.isArray(parsed.criteria) ? parsed.criteria : null;
  if (!criteria) return template;
  return {
    version: 1,
    criteria,
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 600)
        : template.summary,
  };
}

function mergeParentContent(
  template: ParentReportContent,
  parsed: Record<string, unknown>,
): unknown {
  const weekTheme =
    typeof parsed.weekTheme === 'string' && parsed.weekTheme.trim()
      ? parsed.weekTheme.trim().slice(0, 120)
      : template.weekTheme;
  const topics = Array.isArray(parsed.inquiryTopics)
    ? parsed.inquiryTopics
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 80))
        .slice(0, 5)
    : template.inquiryTopics;
  const highlights = Array.isArray(parsed.growthHighlights)
    ? parsed.growthHighlights
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 120))
        .slice(0, 5)
    : template.growthHighlights;
  return {
    ...template,
    weekTheme,
    inquiryTopics: topics.length > 0 ? topics : template.inquiryTopics,
    growthHighlights: highlights.length > 0 ? highlights : template.growthHighlights,
  };
}

function buildStudentComputed(input: {
  studentId: string;
  displayName: string;
  lessonTitle: string;
  subject: string;
  gradeBand: string;
  endedAt: Date;
  blocks: BlockLike[];
  events: Array<{ verb: string; payloadJson: Record<string, unknown> }>;
  submissions: Array<{
    blockId: string;
    answersJson: Record<string, unknown>;
    submittedAt: Date;
  }>;
  fieldAssets: Array<{ id: string; caption: string | null }>;
  classExports: Array<{ id: string; caption: string | null }>;
  makeup: MakeupRow[];
  audits: Array<{ decision: string | null }>;
}): StudentComputed {
  const { blocks, lessonTitle, subject, gradeBand } = input;
  const curriculumCodes = [
    ...new Set(blocks.flatMap((block) => block.curriculumCodes ?? [])),
  ].slice(0, 8);

  const latestByBlock = new Map<string, { answersJson: Record<string, unknown>; submittedAt: Date }>();
  for (const submission of [...input.submissions].sort(
    (a, b) => a.submittedAt.getTime() - b.submittedAt.getTime(),
  )) {
    latestByBlock.set(submission.blockId, submission);
  }

  const reflectionExcerpts: string[] = [];
  const reflectionWorkSeen = new Set<string>();
  const representativeWorks: PortfolioRepresentativeWork[] = [];
  let quizCount = 0;

  for (const block of blocks) {
    const payload = block.payload ?? {};
    if (block.type === 'reflection') {
      const submission = latestByBlock.get(block.id);
      if (!submission) continue;
      const include = payload.includeInPortfolio !== false;
      const prompts = Array.isArray(payload.prompts)
        ? payload.prompts.filter((item): item is string => typeof item === 'string')
        : [];
      const blockExcerpts: string[] = [];
      for (let index = 0; index < prompts.length; index += 1) {
        const value = submission.answersJson[`reflection-${index}`];
        if (typeof value === 'string' && value.trim()) {
          blockExcerpts.push(value.trim().slice(0, 200));
        }
      }
      if (blockExcerpts.length > 0 && include) {
        reflectionExcerpts.push(...blockExcerpts);
        if (!reflectionWorkSeen.has(block.id)) {
          reflectionWorkSeen.add(block.id);
          representativeWorks.push({
            kind: 'reflection',
            blockId: block.id,
            title: safeGenerated(block.title ?? '反思紀錄', '反思紀錄', 80),
            excerpt: blockExcerpts[0]!.slice(0, 120),
          });
        }
      }
      continue;
    }

    const submission = latestByBlock.get(block.id);
    if (submission) {
      quizCount += 1;
      representativeWorks.push({
        kind: 'quiz',
        blockId: block.id,
        title: safeGenerated(block.title ?? '課堂作答', '課堂作答', 80),
        excerpt: summarizeAnswers(submission.answersJson),
      });
    }
  }

  const fieldAssets = input.fieldAssets;
  for (const asset of fieldAssets) {
    const caption = asset.caption?.trim() || '外景素材';
    representativeWorks.push({
      kind: 'field_asset',
      title: caption.slice(0, 80),
      excerpt: caption.slice(0, 120),
      assetId: asset.id,
    });
  }

  const sharedClassWorks: SharedClassWork[] = input.classExports.slice(0, 6).map((asset) => ({
    kind: 'whiteboard_export' as const,
    assetId: asset.id,
    title: asset.caption?.trim() || '班級共用白板匯出',
    caption: asset.caption ?? null,
  }));

  const makeupCompletion: PortfolioMakeupCompletion[] = input.makeup.map((assignment) => ({
    recordingId: assignment.recordingId,
    title: assignment.title,
    status: assignment.status,
    watchedSeconds: assignment.watchedSeconds,
    requiredSeconds: assignment.requiredSeconds,
    completedAt: assignment.completedAt ? assignment.completedAt.toISOString() : null,
  }));
  const makeupCompleted = input.makeup.filter((item) => item.status === 'completed').length;

  const aiDialogueCount = input.audits.length;
  const guidedCount = input.audits.filter((item) => item.decision === 'allowed').length;

  const submitCounts = new Map<string, number>();
  for (const event of input.events) {
    if (event.verb !== 'submit_quiz') continue;
    const blockId =
      typeof event.payloadJson.blockId === 'string' ? event.payloadJson.blockId : 'unknown';
    submitCounts.set(blockId, (submitCounts.get(blockId) ?? 0) + 1);
  }
  let selfRevisionCount = 0;
  for (const count of submitCounts.values()) {
    selfRevisionCount += Math.max(0, count - 1);
  }

  const topicTitles = [
    ...new Set(
      blocks
        .map((block) => block.title?.trim() ?? '')
        .filter((title) => title.length > 0),
    ),
  ]
    .slice(0, 5)
    .map((title) => safeGenerated(title, '課堂探究'));
  const inquiryTopics =
    topicTitles.length > 0
      ? topicTitles
      : [safeGenerated(lessonTitle, '課堂探究', 80)];

  const facts: string[] = [];
  if (quizCount > 0) facts.push(`提交 ${quizCount} 份課堂作答`);
  if (reflectionExcerpts.length > 0) facts.push(`完成 ${reflectionExcerpts.length} 則反思`);
  if (makeupCompleted > 0) facts.push(`完成 ${makeupCompleted} 堂補課`);
  if (fieldAssets.length > 0) facts.push(`上傳 ${fieldAssets.length} 筆外景素材`);
  const summary = safeGenerated(
    facts.length > 0
      ? `本堂課「${lessonTitle}」：${facts.join('、')}。`
      : `本堂課「${lessonTitle}」已完成課堂學習活動紀錄。`,
    '本堂課已完成課堂學習活動紀錄。',
    600,
  );

  const portfolio: PortfolioDraftContent = {
    version: 1,
    title: safeGenerated(`${lessonTitle} 學習歷程`, '課堂學習歷程', 120),
    lessonTitle,
    subject,
    gradeBand,
    curriculumCodes,
    summary,
    inquiryTopics,
    representativeWorks: representativeWorks.slice(0, 8),
    sharedClassWorks,
    reflectionExcerpts,
    makeupCompletion,
  };

  const level =
    reflectionExcerpts.length > 0 && quizCount > 0
      ? 'proficient'
      : quizCount > 0 || reflectionExcerpts.length > 0 || fieldAssets.length > 0
        ? 'developing'
        : 'emerging';
  const criteria = (blocks.length > 0 ? blocks.slice(0, 5) : []).map((block) => {
    const evidence =
      block.type === 'reflection'
        ? '完成反思紀錄'
        : latestByBlock.has(block.id)
          ? '完成課堂作答'
          : block.type === 'field_mission' && fieldAssets.length > 0
            ? '上傳外景素材'
            : '參與課堂活動';
    return {
      code: block.curriculumCodes?.[0] ?? null,
      label: safeGenerated(block.title ?? '課程活動', '課程活動', 80),
      evidence,
      descriptiveLevel: level as 'emerging' | 'developing' | 'proficient',
    };
  });
  const rubric: RubricAssessmentContent = {
    version: 1,
    criteria:
      criteria.length > 0
        ? criteria
        : [
            {
              code: null,
              label: safeGenerated(lessonTitle, '課程活動', 80),
              evidence: '參與課堂活動',
              descriptiveLevel: 'emerging',
            },
          ],
    summary: `本堂課完成 ${criteria.length > 0 ? criteria.length : 1} 項課程活動的觀察整理。`,
  };

  const transparency = buildTransparencyMetrics({
    aiDialogueCount,
    guidedCount,
    selfRevisionCount,
  });

  const growthHighlights: string[] = [];
  if (quizCount > 0) growthHighlights.push(`完成 ${quizCount} 次課堂作答`);
  if (reflectionExcerpts.length > 0) growthHighlights.push(`完成 ${reflectionExcerpts.length} 則反思記錄`);
  if (makeupCompleted > 0) growthHighlights.push(`完成 ${makeupCompleted} 堂補課`);
  if (fieldAssets.length > 0) growthHighlights.push(`上傳 ${fieldAssets.length} 筆外景素材`);
  if (growthHighlights.length === 0) growthHighlights.push('參與本堂課學習活動');

  const parentWorks = [
    ...portfolio.representativeWorks.slice(0, 5).map((work) => ({
      kind: work.kind,
      title: work.title,
      excerpt: work.excerpt,
      assetId: work.assetId ?? null,
    })),
    ...sharedClassWorks.slice(0, 2).map((work) => ({
      kind: 'whiteboard_export' as const,
      title: work.title,
      excerpt: '課堂共用作品',
      assetId: work.assetId,
    })),
  ];

  const parent: ParentReportContent = {
    version: 1,
    childDisplayName: input.displayName,
    periodLabel: `${input.endedAt.toISOString().slice(0, 10)} 課堂`,
    weekTheme: safeGenerated(lessonTitle, '本週課堂探究', 80),
    inquiryTopics,
    representativeWorks: parentWorks,
    growthHighlights,
    transparency,
  };

  return {
    studentId: input.studentId,
    displayName: input.displayName,
    portfolio,
    rubric,
    parent,
    transparency,
    counts: {
      quizCount,
      reflectionCount: reflectionExcerpts.length,
      makeupCompleted,
      fieldCount: fieldAssets.length,
    },
    aiDialogueCount,
    guidedCount,
    selfRevisionCount,
  };
}

async function writeAudit(
  tx: TenantTransaction,
  input: {
    orgId: string;
    userId: string;
    sessionId: string;
    eventType: 'portfolio_generated' | 'parent_digest_generated';
    taskKey: 'portfolio_draft' | 'parent_digest';
    model: string | null;
    decision: 'allowed' | 'fallback';
    reason: string;
    inputHash: string;
    outputHash: string;
  },
): Promise<void> {
  await tx.insert(aiAuditEvents).values({
    orgId: input.orgId,
    userId: input.userId,
    sessionId: input.sessionId,
    eventType: input.eventType,
    taskKey: input.taskKey,
    model: input.model,
    decision: input.decision,
    reason: input.reason,
    inputHash: input.inputHash,
    outputHash: input.outputHash,
  });
}

/** 產生單一課堂的歷程草稿（晨模板先行、AI 加值在時間預算內進行）。 */
export async function runArtifactGeneration(
  deps: ArtifactsDeps,
  input: { orgId: string; sessionId: string },
): Promise<ArtifactsRunResult> {
  const { orgId, sessionId } = input;
  const now = deps.now ?? (() => new Date());
  const startedAt = now();

  return withTenantContext(deps.db, { orgId, userId: null }, async (tx) => {
    const sessionRows = await tx
      .select()
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .limit(1);
    const session = sessionRows[0];
    if (!session || session.status !== 'ended') {
      return { sessionId, students: 0, created: 0, aiEnhanced: 0, skipped: 'not_ended' };
    }

    const lessonRows = await tx
      .select()
      .from(lessons)
      .where(eq(lessons.id, session.lessonId))
      .limit(1);
    const lesson = lessonRows[0];
    const blocks = (
      (session.lessonSnapshotJson?.blocks ?? lesson?.astJson?.blocks ?? []) as unknown as BlockLike[]
    ).filter((block) => block && typeof block.id === 'string');
    const lessonTitle = lesson?.title ?? '課堂';
    const subject = lesson?.subject ?? '課程';
    const gradeBand = lesson?.gradeBand ?? '';

    const participants = await tx
      .select()
      .from(sessionParticipants)
      .where(
        and(
          eq(sessionParticipants.sessionId, sessionId),
          eq(sessionParticipants.nodeRole, 'student'),
          isNotNull(sessionParticipants.userId),
          eq(sessionParticipants.isGuest, false),
        ),
      );
    const studentIds = [
      ...new Set(participants.map((p) => p.userId).filter((id): id is string => Boolean(id))),
    ];
    if (studentIds.length === 0) {
      return { sessionId, students: 0, created: 0, aiEnhanced: 0, skipped: 'no_students' };
    }

    const flagRows = await tx.select().from(moduleFlags).where(eq(moduleFlags.orgId, orgId));
    const orgPatch = ModuleFlagsPatchSchema.parse(
      flagRows.find((row) => row.scope === 'org')?.flags ?? {},
    );
    const coursePatch = session.courseId
      ? ModuleFlagsPatchSchema.parse(
          flagRows.find((row) => row.scope === 'course' && row.courseId === session.courseId)
            ?.flags ?? {},
        )
      : {};
    const effective = ModuleFlagsSchema.parse({
      ...DEFAULT_MODULE_FLAGS,
      ...orgPatch,
      ...coursePatch,
    });
    const wantPortfolio = effective.portfolio_draft;
    const wantParent = effective.parent_digest;
    if (!wantPortfolio && !wantParent) {
      return { sessionId, students: studentIds.length, created: 0, aiEnhanced: 0, skipped: 'disabled' };
    }

    const participantToStudent = new Map<string, string>();
    for (const participant of participants) {
      if (participant.userId) participantToStudent.set(participant.id, participant.userId);
    }

    const studentUsers = await tx
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(inArray(users.id, studentIds));
    const displayNameMap = new Map(studentUsers.map((row) => [row.id, row.displayName]));

    const events = await tx
      .select({ actorParticipantId: sessionEvents.actorParticipantId, verb: sessionEvents.verb, payloadJson: sessionEvents.payloadJson })
      .from(sessionEvents)
      .where(eq(sessionEvents.sessionId, sessionId));

    const submissions = await tx
      .select({ participantId: quizSubmissions.participantId, blockId: quizSubmissions.blockId, answersJson: quizSubmissions.answersJson, submittedAt: quizSubmissions.submittedAt })
      .from(quizSubmissions)
      .where(eq(quizSubmissions.sessionId, sessionId));

    const assets = await tx
      .select()
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.sessionId, sessionId),
          eq(mediaAssets.status, 'ready'),
          eq(mediaAssets.moderationStatus, 'approved'),
        ),
      );
    const classExports = assets.filter((asset) => asset.purpose === 'whiteboard_export');

    const recordings = await tx
      .select({ id: videoRecordings.id, title: videoRecordings.title })
      .from(videoRecordings)
      .where(eq(videoRecordings.sessionId, sessionId));
    const recordingMap = new Map(recordings.map((row) => [row.id, row.title]));
    const assignments =
      recordings.length > 0
        ? await tx
            .select()
            .from(videoMakeupAssignments)
            .where(
              and(
                inArray(
                  videoMakeupAssignments.recordingId,
                  recordings.map((row) => row.id),
                ),
                inArray(videoMakeupAssignments.studentId, studentIds),
              ),
            )
        : [];

    const audits = await tx
      .select({ userId: aiAuditEvents.userId, decision: aiAuditEvents.decision })
      .from(aiAuditEvents)
      .where(
        and(
          eq(aiAuditEvents.orgId, orgId),
          eq(aiAuditEvents.sessionId, sessionId),
          eq(aiAuditEvents.eventType, 'ai_tutor_chat'),
        ),
      );

    const endedAt = session.endedAt ?? startedAt;
    const computedByStudent = new Map<string, StudentComputed>();
    for (const studentId of studentIds) {
      const studentEvents = events
        .filter(
          (event) =>
            event.actorParticipantId &&
            participantToStudent.get(event.actorParticipantId) === studentId,
        )
        .map((event) => ({ verb: event.verb, payloadJson: event.payloadJson ?? {} }));
      const studentSubmissions = submissions
        .filter(
          (submission) => participantToStudent.get(submission.participantId) === studentId,
        )
        .map((submission) => ({
          blockId: submission.blockId,
          answersJson: submission.answersJson ?? {},
          submittedAt: submission.submittedAt,
        }));
      const studentFieldAssets = assets.filter(
        (asset) =>
          asset.origin === 'field' &&
          asset.uploaderParticipantId &&
          participantToStudent.get(asset.uploaderParticipantId) === studentId,
      );
      const studentMakeup: MakeupRow[] = assignments
        .filter((row) => row.studentId === studentId)
        .map((row) => ({
          recordingId: row.recordingId,
          title: recordingMap.get(row.recordingId) ?? '課堂錄影',
          status: row.status,
          watchedSeconds: row.watchedSeconds,
          requiredSeconds: row.requiredSeconds,
          completedAt: row.completedAt,
        }));
      const studentAudits = audits.filter((row) => row.userId === studentId);

      computedByStudent.set(
        studentId,
        buildStudentComputed({
          studentId,
          displayName: displayNameMap.get(studentId) ?? '學生',
          lessonTitle,
          subject,
          gradeBand,
          endedAt,
          blocks,
          events: studentEvents,
          submissions: studentSubmissions,
          fieldAssets: studentFieldAssets.map((asset) => ({ id: asset.id, caption: asset.caption })),
          classExports: classExports.map((asset) => ({ id: asset.id, caption: asset.caption })),
          makeup: studentMakeup,
          audits: studentAudits,
        }),
      );
    }

    // 第一階段：先寫入模板草稿（確保 3 分鐘 SLA 不依賴 LLM）。
    const rows: Array<typeof aiArtifacts.$inferInsert> = [];
    for (const studentId of studentIds) {
      const computed = computedByStudent.get(studentId)!;
      if (wantPortfolio) {
        rows.push({
          orgId,
          sessionId,
          courseId: session.courseId ?? null,
          studentUserId: studentId,
          artifactType: 'portfolio_draft',
          status: 'draft',
          contentJson: computed.portfolio as unknown as Record<string, unknown>,
          transparencyJson: null,
          transparencyHidden: false,
          generationMode: 'template_fallback',
          model: null,
          promptVersion: 'm8a-v1',
        });
        rows.push({
          orgId,
          sessionId,
          courseId: session.courseId ?? null,
          studentUserId: studentId,
          artifactType: 'rubric_assessment',
          status: 'draft',
          contentJson: computed.rubric as unknown as Record<string, unknown>,
          transparencyJson: null,
          transparencyHidden: false,
          generationMode: 'template_fallback',
          model: null,
          promptVersion: 'm8a-v1',
        });
      }
      if (wantParent) {
        rows.push({
          orgId,
          sessionId,
          courseId: session.courseId ?? null,
          studentUserId: studentId,
          artifactType: 'parent_report',
          status: 'draft',
          contentJson: computed.parent as unknown as Record<string, unknown>,
          transparencyJson: computed.transparency as unknown as Record<string, unknown>,
          transparencyHidden: false,
          generationMode: 'template_fallback',
          model: null,
          promptVersion: 'm8a-v1',
        });
      }
    }

    const inserted =
      rows.length > 0
        ? await tx
            .insert(aiArtifacts)
            .values(rows)
            .onConflictDoNothing({
              target: [aiArtifacts.sessionId, aiArtifacts.studentUserId, aiArtifacts.artifactType],
            })
            .returning({
              id: aiArtifacts.id,
              studentUserId: aiArtifacts.studentUserId,
              artifactType: aiArtifacts.artifactType,
              contentJson: aiArtifacts.contentJson,
            })
        : [];

    // 第二階段：在時間預算內嘗試 AI 加值（失敗或逾時維持模板草稿）。
    let aiEnhanced = 0;
    const stage = stageFromGradeBand(gradeBand);
    const llm = deps.llm ?? null;
    const deadline = Date.now() + (deps.aiBudgetMs ?? 120_000);
    const registryByTask = new Map<string, AiTaskRegistryEntry | null>();

    for (const row of inserted) {
      const computed = computedByStudent.get(row.studentUserId);
      if (!computed) continue;
      const isParent = row.artifactType === 'parent_report';
      const taskKey: 'portfolio_draft' | 'parent_digest' = isParent ? 'parent_digest' : 'portfolio_draft';
      const eventType = isParent ? 'parent_digest_generated' : 'portfolio_generated';
      const inputHash = sha16(`${sessionId}:${row.studentUserId}:${row.artifactType}`);

      if (!llm || !stage) {
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: null,
          decision: 'fallback',
          reason: !llm ? 'llm_unavailable' : 'no_approved_model:unknown',
          inputHash,
          outputHash: sha16(JSON.stringify(row.contentJson)),
        });
        continue;
      }
      if (!registryByTask.has(taskKey)) {
        registryByTask.set(taskKey, await resolveModel(deps.db, { taskKey, stage }));
      }
      const entry = registryByTask.get(taskKey) ?? null;
      if (!entry) {
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: null,
          decision: 'fallback',
          reason: `no_approved_model:${stage}`,
          inputHash,
          outputHash: sha16(JSON.stringify(row.contentJson)),
        });
        continue;
      }
      if (Date.now() > deadline) {
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: entry.model,
          decision: 'fallback',
          reason: 'ai_budget_exhausted',
          inputHash,
          outputHash: sha16(JSON.stringify(row.contentJson)),
        });
        continue;
      }

      let raw: string | null = null;
      try {
        const systemPrompt = isParent
          ? buildParentDigestSystemPrompt({ stage, subject, lessonTitle })
          : row.artifactType === 'rubric_assessment'
            ? buildRubricSystemPrompt({
                stage,
                subject,
                blocks: blocks.map((block) => ({
                  title: block.title ?? '課程活動',
                  type: block.type,
                  curriculumCodes: block.curriculumCodes ?? [],
                })),
              })
            : buildPortfolioSystemPrompt({
                stage,
                subject,
                gradeBand,
                curriculumCodes: computed.portfolio.curriculumCodes,
              });
        const userPayload = isParent
          ? {
              lesson: { title: lessonTitle, subject, gradeBand },
              facts: computed.counts,
            }
          : row.artifactType === 'rubric_assessment'
            ? {
                lesson: { title: lessonTitle, subject, gradeBand },
                blocks: blocks.map((block) => ({
                  title: block.title ?? '課程活動',
                  type: block.type,
                  curriculumCodes: block.curriculumCodes ?? [],
                })),
                evidence: computed.counts,
              }
            : {
                lesson: {
                  title: lessonTitle,
                  subject,
                  gradeBand,
                  curriculumCodes: computed.portfolio.curriculumCodes,
                },
                facts: computed.counts,
              };
        raw = await llm.chatWithModel(
          entry.model,
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: JSON.stringify(userPayload) },
          ],
          { maxTokens: 1200, temperature: 0.3 },
        );
      } catch {
        raw = null;
      }

      if (raw === null) {
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: entry.model,
          decision: 'fallback',
          reason: 'llm_call_failed',
          inputHash,
          outputHash: sha16(JSON.stringify(row.contentJson)),
        });
        continue;
      }
      const parsed = extractJsonObject(raw);
      if (!parsed) {
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: entry.model,
          decision: 'fallback',
          reason: 'invalid_json',
          inputHash,
          outputHash: sha16(raw),
        });
        continue;
      }
      const merged =
        row.artifactType === 'portfolio_draft'
          ? mergePortfolioContent(computed.portfolio, parsed)
          : row.artifactType === 'rubric_assessment'
            ? mergeRubricContent(computed.rubric, parsed)
            : mergeParentContent(computed.parent, parsed);
      const check = postcheckArtifactContent(row.artifactType, merged);
      if (!check.ok) {
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: entry.model,
          decision: 'fallback',
          reason: `postcheck:${check.reason}`,
          inputHash,
          outputHash: sha16(JSON.stringify(merged)),
        });
        continue;
      }

      const updated = await tx
        .update(aiArtifacts)
        .set({
          contentJson: check.data as Record<string, unknown>,
          generationMode: 'ai',
          model: entry.model,
          updatedAt: now(),
        })
        .where(and(eq(aiArtifacts.id, row.id), eq(aiArtifacts.status, 'draft')))
        .returning({ id: aiArtifacts.id });
      if (updated.length > 0) {
        aiEnhanced += 1;
        await writeAudit(tx, {
          orgId,
          userId: row.studentUserId,
          sessionId,
          eventType,
          taskKey,
          model: entry.model,
          decision: 'allowed',
          reason: 'ok',
          inputHash,
          outputHash: sha16(JSON.stringify(check.data)),
        });
      }
    }

    return {
      sessionId,
      students: studentIds.length,
      created: inserted.length,
      aiEnhanced,
    };
  });
}

/**
 * 補償掃描：找出近 24 小時已結束、尚無任何歷程草稿、且具備產生資格
 * （至少一位實名學生、且 portfolio_draft 或 parent_digest 至少一旗標開啟）的課堂。
 * 無資格課堂在掃描端即跳過，避免每 30 秒重複入列。
 */
export async function findMissingEndedSessions(deps: {
  db: Database;
  now?: () => Date;
  windowMs?: number;
}): Promise<Array<{ orgId: string; sessionId: string }>> {
  const now = (deps.now ?? (() => new Date()))();
  const cutoff = new Date(now.getTime() - (deps.windowMs ?? 24 * 60 * 60 * 1000));
  const orgRows = await deps.db.select({ id: organizations.id }).from(organizations);
  const out: Array<{ orgId: string; sessionId: string }> = [];
  for (const orgRow of orgRows) {
    const orgId = orgRow.id;
    const missing = await withTenantContext(deps.db, { orgId, userId: null }, async (tx) => {
      const ended = await tx
        .select({ id: sessions.id, courseId: sessions.courseId })
        .from(sessions)
        .where(and(eq(sessions.status, 'ended'), gte(sessions.endedAt, cutoff)));
      if (ended.length === 0) return [];
      const ids = ended.map((row) => row.id);
      const existing = await tx
        .selectDistinct({ sessionId: aiArtifacts.sessionId })
        .from(aiArtifacts)
        .where(inArray(aiArtifacts.sessionId, ids));
      const have = new Set(existing.map((row) => row.sessionId));
      const candidates = ended.filter((row) => !have.has(row.id));
      if (candidates.length === 0) return [];

      const flagRows = await tx.select().from(moduleFlags).where(eq(moduleFlags.orgId, orgId));
      const orgFlags = ModuleFlagsSchema.parse({
        ...DEFAULT_MODULE_FLAGS,
        ...ModuleFlagsPatchSchema.parse(
          flagRows.find((row) => row.scope === 'org')?.flags ?? {},
        ),
      });
      const courseFlags = new Map<string, Record<string, boolean>>();
      for (const row of flagRows) {
        if (row.scope === 'course' && row.courseId) {
          courseFlags.set(row.courseId, ModuleFlagsPatchSchema.parse(row.flags));
        }
      }

      const candidateIds = candidates.map((row) => row.id);
      const eligible = await tx
        .select({ sessionId: sessionParticipants.sessionId })
        .from(sessionParticipants)
        .where(
          and(
            inArray(sessionParticipants.sessionId, candidateIds),
            eq(sessionParticipants.nodeRole, 'student'),
            isNotNull(sessionParticipants.userId),
            eq(sessionParticipants.isGuest, false),
          ),
        );
      const hasEligibleStudent = new Set(eligible.map((row) => row.sessionId));

      return candidates
        .filter((session) => {
          if (!hasEligibleStudent.has(session.id)) return false;
          const patch = session.courseId ? (courseFlags.get(session.courseId) ?? {}) : {};
          const effective = ModuleFlagsSchema.parse({ ...orgFlags, ...patch });
          return effective.portfolio_draft || effective.parent_digest;
        })
        .map((session) => session.id);
    });
    for (const sessionId of missing) out.push({ orgId, sessionId });
  }
  return out;
}
