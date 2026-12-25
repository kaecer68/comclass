import { describe, expect, it } from 'vitest';
import {
  findSimplifiedHanChars,
  generateTutorReplyWithZhHantCheck,
  ZH_HANT_STRICT_INSTRUCTION,
} from '../modules/ai/safety.js';

// 以碼位組出簡體字，避免測試原始碼本身被 check:zh-hant 標記。
const SIMP_WEI_FA = '\u84b8\u53d1'; // 蒸發的簡體寫法
const SIMP_JUE_DE = '\u89c9\u5f97'; // 覺得的簡體寫法
const SIMP_YUAN_YI = '\u613f\u610f'; // 願意的簡體寫法
const SIMP_ZHE_GE = '\u8fd9\u4e2a'; // 這個的簡體寫法

describe('正體中文（zh-hant）檢查', () => {
  it('正體中文回覆通過，且不誤判與正體同形的常用字', () => {
    const reply = `我們換個角度想想：山${String.fromCodePoint(0x5cf0)}的等高線和起${String.fromCodePoint(0x5e8a)}後看到的雲有什麼關係？`;
    expect(findSimplifiedHanChars(reply)).toEqual([]);
  });

  it('命中常見簡體字並去重', () => {
    const reply = `請想想${SIMP_WEI_FA}和${SIMP_JUE_DE}，${SIMP_YUAN_YI}嗎？${SIMP_ZHE_GE}問題很有趣。`;
    const hits = findSimplifiedHanChars(reply);
    expect(hits).toEqual([0x53d1, 0x89c9, 0x613f, 0x8fd9, 0x4e2a].map((code) =>
      String.fromCodePoint(code),
    ));
  });

  it('首次即為正體中文時不重試', async () => {
    const calls: boolean[] = [];
    const result = await generateTutorReplyWithZhHantCheck(async (strict) => {
      calls.push(strict);
      return '這題我們先想想已知條件，你覺得第一步要做什麼？';
    });
    expect(calls).toEqual([false]);
    expect(result.retried).toBe(false);
    expect(result.violation).toBe(false);
    expect(result.reply).toContain('第一步');
  });

  it('首次含簡體字時以更嚴格指令重試一次，成功後回傳重試回覆', async () => {
    const calls: boolean[] = [];
    const result = await generateTutorReplyWithZhHantCheck(async (strict) => {
      calls.push(strict);
      return strict
        ? '這題我們先想想蒸發的過程，你覺得下一步要觀察什麼？'
        : `這題我們先想想${SIMP_WEI_FA}的過程，你覺得下一步要觀察什麼？`;
    });
    expect(calls).toEqual([false, true]);
    expect(result.retried).toBe(true);
    expect(result.violation).toBe(false);
    expect(result.violations).toEqual([]);
    expect(result.reply).toContain('蒸發');
  });

  it('重試後仍含簡體字時保留回覆並回報 violation（不靜默放行）', async () => {
    const calls: boolean[] = [];
    const result = await generateTutorReplyWithZhHantCheck(async (strict) => {
      calls.push(strict);
      return `請想想${SIMP_JUE_DE}這件事，下一步呢？`;
    });
    expect(calls).toEqual([false, true]);
    expect(result.retried).toBe(true);
    expect(result.violation).toBe(true);
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.reply).toContain(String.fromCodePoint(0x89c9));
  });

  it('重試回傳 null 時保留首次回覆並回報 violation', async () => {
    const result = await generateTutorReplyWithZhHantCheck(async (strict) =>
      strict ? null : `先想想${SIMP_ZHE_GE}問題的條件。`,
    );
    expect(result.retried).toBe(true);
    expect(result.violation).toBe(true);
    expect(result.reply).toContain(String.fromCodePoint(0x8fd9));
  });

  it('嚴格指令要求逐字使用正體中文並含明確示例', () => {
    expect(ZH_HANT_STRICT_INSTRUCTION).toContain('逐字使用臺灣正體中文');
    expect(ZH_HANT_STRICT_INSTRUCTION).toContain('蒸發');
    expect(ZH_HANT_STRICT_INSTRUCTION).toContain('覺得');
  });
});
