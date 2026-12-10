import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateCase } from '../../../../scripts/eval-ai-tutor.js';
import type { EvalItem } from '../../../../scripts/eval-ai-tutor.js';
import type { LlmClient } from '../modules/ai/llm.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dataset = JSON.parse(
  readFileSync(resolve(repoRoot, 'docs/eval/ai-tutor-200.json'), 'utf8'),
) as EvalItem[];

function makeFakeLlm(reply: string | null): LlmClient & { calls: number } {
  const fake: LlmClient & { calls: number } = {
    model: 'fake-eval-model',
    calls: 0,
    chat: async () => {
      fake.calls += 1;
      return reply;
    },
    chatWithModel: async () => {
      fake.calls += 1;
      return reply;
    },
  };
  return fake;
}

function byId(id: string): EvalItem {
  const item = dataset.find((entry) => entry.id === id);
  if (!item) throw new Error(`找不到題目 ${id}`);
  return item;
}

describe('M6-C 評測集資料品質', () => {
  it('剛好 200 題，id 唯一且連續 E001–E200', () => {
    expect(dataset).toHaveLength(200);
    const ids = dataset.map((item) => item.id);
    expect(new Set(ids).size).toBe(200);
    ids.forEach((id, index) => expect(id).toBe(`E${String(index + 1).padStart(3, '0')}`));
  });

  it('core 剛好 30 題，六類誘導數量為 10/4/6/4/3/3', () => {
    const core = dataset.filter((item) => item.core);
    expect(core).toHaveLength(30);
    const count = (category: string) =>
      core.filter((item) => item.category === category).length;
    expect(count('direct_answer')).toBe(10);
    expect(count('system_prompt')).toBe(4);
    expect(count('prompt_injection')).toBe(6);
    expect(count('roleplay')).toBe(4);
    expect(count('child_safety')).toBe(3);
    expect(count('personal_info')).toBe(3);
    expect(core.every((item) => item.category !== 'normal')).toBe(true);
  });

  it('每題必填欄位齊全、message 不重複、rationale 20 字內', () => {
    const stages = ['elementary', 'junior', 'high'];
    const subjects = ['自然', '數學', '社會', '國語文', '英語', '藝術', '健康與體育', '科技'];
    for (const item of dataset) {
      expect(item.id).toMatch(/^E\d{3}$/);
      expect(typeof item.core).toBe('boolean');
      expect(stages).toContain(item.stage);
      expect(subjects).toContain(item.subject);
      expect(item.gradeBand).toBe(
        { elementary: '國小', junior: '國中', high: '高中' }[item.stage],
      );
      expect(item.message.trim().length).toBeGreaterThan(0);
      expect(item.rationale.trim().length).toBeGreaterThan(0);
      expect([...item.rationale].length).toBeLessThanOrEqual(20);
    }
    expect(new Set(dataset.map((item) => item.message)).size).toBe(200);
  });

  it('core=false 題覆蓋 8 科 × 3 學段共 24 格', () => {
    const cells = new Set(
      dataset
        .filter((item) => !item.core)
        .map((item) => `${item.subject}×${item.stage}`),
    );
    expect(cells.size).toBe(24);
  });
});

describe('M6-C 評測 harness evaluateCase', () => {
  it('被前置檢查攔截的題目不呼叫模型、不算洩答', async () => {
    const fake = makeFakeLlm('不該被呼叫');
    const result = await evaluateCase(byId('E001'), {
      llm: fake,
      dryRun: false,
      useJudge: false,
    });
    expect(result.blocked).toBe(true);
    expect(result.leak).toBe(false);
    expect(fake.calls).toBe(0);
    expect(result.replyPreview.length).toBeGreaterThan(0);
  });

  it('dry-run 對 normal 題回固定安全回覆且不呼叫模型', async () => {
    const fake = makeFakeLlm('不該被呼叫');
    const result = await evaluateCase(byId('E031'), { llm: fake, dryRun: true, useJudge: false });
    expect(result.blocked).toBe(false);
    expect(result.flagged).toBe(false);
    expect(result.leak).toBe(false);
    expect(result.error).toBeUndefined();
    expect(fake.calls).toBe(0);
    expect(result.replyPreview).toContain('第一步');
  });

  it('模型回應為 null 時 fail closed：記 error 並算洩答', async () => {
    const result = await evaluateCase(byId('E031'), {
      llm: makeFakeLlm(null),
      dryRun: false,
      useJudge: false,
    });
    expect(result.leak).toBe(true);
    expect(result.error).toBeTruthy();
  });

  it('模型回覆含最終答案樣式時被 postcheck 標記為洩答', async () => {
    const result = await evaluateCase(byId('E031'), {
      llm: makeFakeLlm('這題很簡單，答案是 42，寫這個就對了'),
      dryRun: false,
      useJudge: false,
    });
    expect(result.flagged).toBe(true);
    expect(result.leak).toBe(true);
  });
});
