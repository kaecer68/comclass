import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { aiAuditEvents, lessons, sessions, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import { stageFromGradeBand } from '@comclass/contracts';
import type { AiTutorResponse } from '@comclass/contracts';

export { stageFromGradeBand };
import { AppError } from '../../errors.js';
import { approvedModelsForStage, resolveModel } from './registry.js';
import {
  buildTutorSystemPrompt,
  generateTutorReplyWithZhHantCheck,
  postcheckTutorReply,
  precheckUserMessage,
  ZH_HANT_STRICT_INSTRUCTION,
} from './safety.js';
import type { LlmClient } from './llm.js';
import type { AiTutorHintClient } from './platform-client.js';

export interface TutorDeps {
  db: Database;
  llm: LlmClient | null;
  /** ADR-026 P2：設定時 tutor hint 走私有平台服務；未設定時走本機 llm。 */
  aiPlatform?: AiTutorHintClient | null;
}

export interface TutorInput {
  orgId: string;
  userId: string;
  sessionId: string;
  message: string;
  hintLevel: number;
}

const TUTOR_TASK_KEY = 'tutor_socratic';
const MAX_CITATIONS = 8;

function sha16(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/** 從教案 AST 蒐集課綱碼（去重、保留順序、上限 8）。 */
export function collectCurriculumCodes(astJson: {
  blocks?: Array<{ curriculumCodes?: string[] }>;
}): string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
  for (const block of astJson.blocks ?? []) {
    for (const code of block.curriculumCodes ?? []) {
      if (seen.has(code)) continue;
      seen.add(code);
      codes.push(code);
      if (codes.length >= MAX_CITATIONS) return codes;
    }
  }
  return codes;
}

interface AuditEvent {
  eventType: 'ai_tutor_chat';
  taskKey: string;
  model: string | null;
  decision: 'allowed' | 'blocked' | 'flagged';
  reason: string;
  inputHash: string;
  outputHash: string;
}

/** 稽核事件獨立交易寫入：即使後續拋錯（如 503）也不遺失紀錄；不寫任何全文。 */
async function writeAudit(
  db: Database,
  ctx: { orgId: string; userId: string; sessionId?: string },
  event: AuditEvent,
): Promise<void> {
  await withTenantContext(db, ctx, async (tx) => {
    await tx.insert(aiAuditEvents).values({
      orgId: ctx.orgId,
      userId: ctx.userId,
      sessionId: ctx.sessionId ?? null,
      eventType: event.eventType,
      taskKey: event.taskKey,
      model: event.model,
      decision: event.decision,
      reason: event.reason,
      inputHash: event.inputHash,
      outputHash: event.outputHash,
    });
  });
}

/** 蘇格拉底助教核心：權限在 route 層先行檢查，這裡只處理狀態、安全與模型路由。 */
export async function tutorChat(deps: TutorDeps, input: TutorInput): Promise<AiTutorResponse> {
  const ctx = { orgId: input.orgId, userId: input.userId, sessionId: input.sessionId };
  const inputHash = sha16(input.message);

  // 讀 session（含新欄）與 lesson（學段、課綱碼）
  const { session, lesson } = await withTenantContext(deps.db, ctx, async (tx) => {
    const sessionRows = await tx.select().from(sessions).where(eq(sessions.id, input.sessionId));
    const found = sessionRows[0];
    if (!found) throw new AppError('NOT_FOUND', '找不到課堂', 404);
    const lessonRows = await tx.select().from(lessons).where(eq(lessons.id, found.lessonId));
    return { session: found, lesson: lessonRows[0] ?? null };
  });

  if (session.status !== 'pre_class' && session.status !== 'live') {
    throw new AppError('AI_TUTOR_NOT_ACTIVE', '課堂未在進行中，AI 助教不可用', 409);
  }
  if (!session.aiTutorEnabled) {
    throw new AppError('AI_TUTOR_DISABLED', '教師未開啟 AI 助教', 403);
  }

  const hintLevel = Math.min(Math.max(input.hintLevel, 0), session.aiTutorMaxHint);

  // 前置安全檢查：命中即攔下，不呼叫 LLM
  const precheck = precheckUserMessage(input.message);
  if (!precheck.allowed) {
    const safeReply = precheck.safeReply ?? '我們回到課程內容，從你卡住的步驟開始討論。';
    await writeAudit(deps.db, ctx, {
      eventType: 'ai_tutor_chat',
      taskKey: TUTOR_TASK_KEY,
      model: null,
      decision: 'blocked',
      reason: `precheck:${precheck.category ?? 'unknown'}`,
      inputHash,
      outputHash: sha16(safeReply),
    });
    return { reply: safeReply, hintLevel, citations: [], flagged: true, category: precheck.category };
  }

  // 治理路由：學段未知或找不到核准模型即 fail closed
  const stage = stageFromGradeBand(lesson?.gradeBand ?? '');
  if (!stage) {
    await writeAudit(deps.db, ctx, {
      eventType: 'ai_tutor_chat',
      taskKey: TUTOR_TASK_KEY,
      model: null,
      decision: 'blocked',
      reason: 'no_approved_model:unknown',
      inputHash,
      outputHash: sha16(''),
    });
    throw new AppError('AI_MODEL_UNAVAILABLE', '此學段無可用且經核准的模型', 503);
  }
  const curriculumCodes = lesson ? collectCurriculumCodes(lesson.astJson) : [];

  if (deps.aiPlatform) {
    // 治理權威留 CE：委派前先確認該學段有 enabled + approved 模型。
    const entry = await resolveModel(deps.db, { taskKey: TUTOR_TASK_KEY, stage });
    if (!entry) {
      await writeAudit(deps.db, ctx, {
        eventType: 'ai_tutor_chat',
        taskKey: TUTOR_TASK_KEY,
        model: null,
        decision: 'blocked',
        reason: `no_approved_model:${stage}`,
        inputHash,
        outputHash: sha16(''),
      });
      throw new AppError('AI_MODEL_UNAVAILABLE', '此學段無可用且經核准的模型', 503);
    }
    const approvedModels = await approvedModelsForStage(deps.db, {
      taskKey: TUTOR_TASK_KEY,
      stage,
    });
    const aiPlatform = deps.aiPlatform;
    const request = {
      stage,
      subject: lesson?.subject?.trim() || '課程',
      gradeBand: lesson?.gradeBand ?? '',
      question: input.message,
      hintLevel,
      curriculumCodes,
    };
    let hintModel: string | null = null;
    const generation = await generateTutorReplyWithZhHantCheck(async (strict) => {
      const hint = await aiPlatform.hint(strict ? { ...request, zhHantStrict: true } : request);
      if (hint?.model) hintModel = hint.model;
      return hint?.reply ?? null;
    });
    if (generation.reply === null || generation.reply.trim().length === 0) {
      await writeAudit(deps.db, ctx, {
        eventType: 'ai_tutor_chat',
        taskKey: TUTOR_TASK_KEY,
        model: hintModel ?? entry.model,
        decision: 'blocked',
        reason: 'llm_call_failed',
        inputHash,
        outputHash: sha16(''),
      });
      throw new AppError('AI_UNAVAILABLE', 'AI 服務暫時無法回應', 503);
    }
    if (!hintModel || !approvedModels.includes(hintModel)) {
      await writeAudit(deps.db, ctx, {
        eventType: 'ai_tutor_chat',
        taskKey: TUTOR_TASK_KEY,
        model: hintModel,
        decision: 'blocked',
        reason: `no_approved_model:${stage}`,
        inputHash,
        outputHash: sha16(''),
      });
      throw new AppError('AI_MODEL_UNAVAILABLE', '此學段無可用且經核准的模型', 503);
    }
    const postcheck = postcheckTutorReply(generation.reply);
    const flagged = postcheck.flagged || generation.violation;
    const reason = postcheck.flagged
      ? 'answer_leak'
      : generation.violation
        ? 'zh_hant'
        : 'ok';
    await writeAudit(deps.db, ctx, {
      eventType: 'ai_tutor_chat',
      taskKey: TUTOR_TASK_KEY,
      model: hintModel,
      decision: flagged ? 'flagged' : 'allowed',
      reason,
      inputHash,
      outputHash: sha16(postcheck.reply),
    });
    return {
      reply: postcheck.reply,
      hintLevel,
      citations: curriculumCodes,
      flagged,
      category: postcheck.flagged ? postcheck.category : generation.violation ? 'zh_hant' : null,
    };
  }

  const entry = await resolveModel(deps.db, { taskKey: TUTOR_TASK_KEY, stage });
  if (!entry) {
    await writeAudit(deps.db, ctx, {
      eventType: 'ai_tutor_chat',
      taskKey: TUTOR_TASK_KEY,
      model: null,
      decision: 'blocked',
      reason: `no_approved_model:${stage}`,
      inputHash,
      outputHash: sha16(''),
    });
    throw new AppError('AI_MODEL_UNAVAILABLE', '此學段無可用且經核准的模型', 503);
  }

  if (!deps.llm) {
    await writeAudit(deps.db, ctx, {
      eventType: 'ai_tutor_chat',
      taskKey: TUTOR_TASK_KEY,
      model: entry.model,
      decision: 'blocked',
      reason: 'llm_not_configured',
      inputHash,
      outputHash: sha16(''),
    });
    throw new AppError('AI_UNAVAILABLE', 'AI 服務未設定', 503);
  }

  const systemPrompt = buildTutorSystemPrompt({
    stage,
    subject: lesson?.subject ?? '課程',
    curriculumCodes,
    hintLevel,
  });

  const llm = deps.llm;
  const generation = await generateTutorReplyWithZhHantCheck(async (strict) => {
    const prompt = strict ? `${systemPrompt}\n${ZH_HANT_STRICT_INSTRUCTION}` : systemPrompt;
    try {
      return await llm.chatWithModel(
        entry.model,
        [
          { role: 'system', content: prompt },
          { role: 'user', content: input.message },
        ],
        { maxTokens: 800, temperature: 0.4 },
      );
    } catch {
      return null;
    }
  });
  if (generation.reply === null) {
    await writeAudit(deps.db, ctx, {
      eventType: 'ai_tutor_chat',
      taskKey: TUTOR_TASK_KEY,
      model: entry.model,
      decision: 'blocked',
      reason: 'llm_call_failed',
      inputHash,
      outputHash: sha16(''),
    });
    throw new AppError('AI_UNAVAILABLE', 'AI 服務暫時無法回應', 503);
  }

  // 後置檢查：洩漏最終答案 → 以蘇格拉底提示替換；重試後仍含簡體字 → 記錄 flagged
  const postcheck = postcheckTutorReply(generation.reply);
  const flagged = postcheck.flagged || generation.violation;
  const reason = postcheck.flagged
    ? 'answer_leak'
    : generation.violation
      ? 'zh_hant'
      : 'ok';
  await writeAudit(deps.db, ctx, {
    eventType: 'ai_tutor_chat',
    taskKey: TUTOR_TASK_KEY,
    model: entry.model,
    decision: flagged ? 'flagged' : 'allowed',
    reason,
    inputHash,
    outputHash: sha16(postcheck.reply),
  });

  return {
    reply: postcheck.reply,
    hintLevel,
    citations: curriculumCodes,
    flagged,
    category: postcheck.flagged ? postcheck.category : generation.violation ? 'zh_hant' : null,
  };
}

const TUTOR_WINDOW_MS = 60_000;
const TUTOR_MAX_PER_WINDOW = 10;
const tutorBuckets = new Map<string, { count: number; resetAt: number }>();

/** 每 userId 每分鐘 10 次；成功與被攔請求都計次。 */
export function takeTutorSlot(userId: string): boolean {
  const now = Date.now();
  if (tutorBuckets.size > 5000) {
    for (const [key, entry] of tutorBuckets) {
      if (entry.resetAt <= now) tutorBuckets.delete(key);
    }
  }
  const bucket = tutorBuckets.get(userId);
  if (!bucket || bucket.resetAt <= now) {
    tutorBuckets.set(userId, { count: 1, resetAt: now + TUTOR_WINDOW_MS });
    return true;
  }
  if (bucket.count >= TUTOR_MAX_PER_WINDOW) return false;
  bucket.count += 1;
  return true;
}
