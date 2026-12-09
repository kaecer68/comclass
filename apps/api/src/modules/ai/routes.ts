import type { FastifyInstance } from 'fastify';
import {
  ScaffoldRequestSchema,
  ScaffoldResponseSchema,
  createApiError,
} from '@comclass/contracts';
import type { ScaffoldRequest } from '@comclass/contracts';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { LlmClient } from './llm.js';

const SYSTEM_PROMPT = [
  '你是臺灣國中小教案設計顧問，熟悉 108 課綱。',
  '依題目給出三階差異化鷹架：scaffold（基礎步驟提示）、standard（標準任務說明）、challenge（進階挑戰）。',
  '每階 2 至 4 句、可直接放進課堂講義。',
  '所有文字一律使用臺灣正體中文（繁體），不得出現簡體字或中國大陸用語。',
  '只輸出 JSON：{"scaffold":"...","standard":"...","challenge":"...","rationale":"..."}，不要程式碼圍籬或額外文字。',
].join('\n');

function parseTiers(raw: string): { scaffold: string; standard: string; challenge: string; rationale: string } | null {
  const fenced = raw.match(/\{[\s\S]*\}/);
  if (!fenced) return null;
  try {
    const parsed = JSON.parse(fenced[0]) as Record<string, unknown>;
    const scaffold = typeof parsed.scaffold === 'string' ? parsed.scaffold.trim() : '';
    const standard = typeof parsed.standard === 'string' ? parsed.standard.trim() : '';
    const challenge = typeof parsed.challenge === 'string' ? parsed.challenge.trim() : '';
    if (!scaffold || !standard || !challenge) return null;
    return {
      scaffold,
      standard,
      challenge,
      rationale: typeof parsed.rationale === 'string' ? parsed.rationale.trim() : '',
    };
  } catch {
    return null;
  }
}

function templateTiers(input: ScaffoldRequest) {
  const codes = input.curriculumCodes.length > 0 ? `（對齊 ${input.curriculumCodes.join('、')}）` : '';
  return {
    scaffold: `步驟一：先用一個生活例子說明「${input.topic}」的現象。\n步驟二：引導學生列出已知與未知，提供關鍵詞提示卡${codes}。\n步驟三：以填空式學習單完成第一個例題，再核對答案。`,
    standard: `請學生以「${input.topic}」為主題，完成課本例題與兩題變形題。\n要求寫出解題步驟與理由，並在小組內互相檢查。`,
    challenge: `請學生自行設計一道與「${input.topic}」相關的應用題，附解題過程與檢核方式。\n進階：比較兩種不同解法的效率並說明選擇理由。`,
    rationale: 'AI 端點未設定或回應失敗，先以通用三階鷹架模板墊檔；教師可再修改。',
  };
}

const SCAFFOLD_WINDOW_MS = 60_000;
const SCAFFOLD_MAX_PER_WINDOW = 10;
const scaffoldBuckets = new Map<string, { count: number; resetAt: number }>();

function takeScaffoldSlot(userId: string): boolean {
  const now = Date.now();
  if (scaffoldBuckets.size > 2000) {
    for (const [key, entry] of scaffoldBuckets) {
      if (entry.resetAt <= now) scaffoldBuckets.delete(key);
    }
  }
  const bucket = scaffoldBuckets.get(userId);
  if (!bucket || bucket.resetAt <= now) {
    scaffoldBuckets.set(userId, { count: 1, resetAt: now + SCAFFOLD_WINDOW_MS });
    return true;
  }
  if (bucket.count >= SCAFFOLD_MAX_PER_WINDOW) return false;
  bucket.count += 1;
  return true;
}

export function registerAiRoutes(
  app: FastifyInstance,
  deps: { jwtSecret: string; llm?: LlmClient | null },
) {
  app.post('/api/v1/ai/scaffold', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    if (!takeScaffoldSlot(auth.sub)) {
      return reply
        .status(429)
        .send(createApiError('RATE_LIMITED', '鷹架生成次數過密，請稍後再試', request.id));
    }
    const parsed = ScaffoldRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '三階鷹架參數錯誤', request.id, parsed.error.issues));
    }
    const input = parsed.data;

    if (deps.llm) {
      const raw = await deps.llm.chat([
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            `題目：${input.topic}`,
            input.subject ? `科目：${input.subject}` : '',
            input.stage ? `學段：${input.stage}` : '',
            input.curriculumCodes.length > 0 ? `課綱碼：${input.curriculumCodes.join('、')}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ]);
      const tiers = raw ? parseTiers(raw) : null;
      if (tiers) {
        return reply.send(
          ScaffoldResponseSchema.parse({
            topic: input.topic,
            tiers: { scaffold: tiers.scaffold, standard: tiers.standard, challenge: tiers.challenge },
            mode: 'ai',
            rationale: tiers.rationale,
          }),
        );
      }
    }

    const tiers = templateTiers(input);
    return reply.send(
      ScaffoldResponseSchema.parse({
        topic: input.topic,
        tiers: { scaffold: tiers.scaffold, standard: tiers.standard, challenge: tiers.challenge },
        mode: 'template',
        rationale: tiers.rationale,
      }),
    );
  });
}
