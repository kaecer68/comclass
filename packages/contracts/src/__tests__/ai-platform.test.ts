import { describe, expect, it } from 'vitest';
import {
  AI_PLATFORM_TIMESTAMP_WINDOW_MS,
  AI_PLATFORM_TUTOR_HINT_PATH,
  AiTutorHintRequestSchema,
  AiTutorHintResponseSchema,
  aiPlatformSigningString,
  isAiPlatformTimestampFresh,
} from '../ai-platform.js';

describe('ADR-026 P2 AI 平台 tutor hint 契約', () => {
  it('合法請求套用預設值並保留欄位', () => {
    const parsed = AiTutorHintRequestSchema.parse({
      stage: 'junior',
      subject: '數學',
      gradeBand: '國中',
      question: '這題怎麼開始？',
    });
    expect(parsed).toEqual({
      stage: 'junior',
      subject: '數學',
      gradeBand: '國中',
      question: '這題怎麼開始？',
      hintLevel: 0,
      curriculumCodes: [],
    });
  });

  it('拒絕未知學段、空白問題與過長內容', () => {
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'college',
        subject: '數學',
        question: '這題怎麼開始？',
      }).success,
    ).toBe(false);
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'junior',
        subject: '數學',
        question: '   ',
      }).success,
    ).toBe(false);
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'junior',
        subject: '數學',
        question: '問'.repeat(2001),
      }).success,
    ).toBe(false);
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'junior',
        subject: '數學',
        question: '問題',
        lessonContext: '脈'.repeat(4001),
      }).success,
    ).toBe(false);
  });

  it('限制課綱碼與對話長度', () => {
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'high',
        subject: '物理',
        question: '問題',
        curriculumCodes: Array.from({ length: 9 }, (_, i) => `CODE-${i}`),
      }).success,
    ).toBe(false);
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'high',
        subject: '物理',
        question: '問題',
        conversation: Array.from({ length: 11 }, () => ({ role: 'user', content: '訊息' })),
      }).success,
    ).toBe(false);
    expect(
      AiTutorHintRequestSchema.parse({
        stage: 'high',
        subject: '物理',
        question: '問題',
        conversation: [{ role: 'assistant', content: '你先想想已知條件。' }],
      }).conversation?.length,
    ).toBe(1);
  });

  it('strict 拒絕夾帶學生個資等未知欄位', () => {
    expect(
      AiTutorHintRequestSchema.safeParse({
        stage: 'junior',
        subject: '數學',
        question: '問題',
        studentName: '王小明',
      }).success,
    ).toBe(false);
  });

  it('回應契約允許 reply／model 為 null', () => {
    expect(AiTutorHintResponseSchema.parse({ reply: null, model: null })).toEqual({
      reply: null,
      model: null,
    });
    expect(AiTutorHintResponseSchema.parse({ reply: '提示', model: 'm1' })).toEqual({
      reply: '提示',
      model: 'm1',
    });
    expect(AiTutorHintResponseSchema.safeParse({ reply: '提示', model: 'm1', extra: 1 }).success).toBe(
      false,
    );
    expect(
      AiTutorHintResponseSchema.safeParse({ reply: '字'.repeat(4001), model: 'm1' }).success,
    ).toBe(false);
    expect(
      AiTutorHintResponseSchema.safeParse({ reply: '字'.repeat(4000), model: 'm1' }).success,
    ).toBe(true);
    expect(
      AiTutorHintResponseSchema.safeParse({ reply: '提示', model: 'm'.repeat(201) }).success,
    ).toBe(false);
    expect(
      AiTutorHintResponseSchema.safeParse({ reply: '提示', model: 'm'.repeat(200) }).success,
    ).toBe(true);
  });

  it('簽章字串採 timestamp.path.canonical JSON 且時間戳時窗可驗證', () => {
    const a = aiPlatformSigningString(AI_PLATFORM_TUTOR_HINT_PATH, '1700000000000', {
      b: 1,
      a: { d: 2, c: 3 },
    });
    const b = aiPlatformSigningString(AI_PLATFORM_TUTOR_HINT_PATH, '1700000000000', {
      a: { c: 3, d: 2 },
      b: 1,
    });
    expect(a).toBe(b);
    expect(a).toBe(
      '1700000000000./internal/v1/tutor-hint.{"a":{"c":3,"d":2},"b":1}',
    );
    expect(
      aiPlatformSigningString('/internal/v1/other', '1700000000000', {
        b: 1,
        a: { d: 2, c: 3 },
      }),
    ).not.toBe(a);

    const now = 1_700_000_000_000;
    expect(isAiPlatformTimestampFresh(String(now), now)).toBe(true);
    expect(isAiPlatformTimestampFresh(String(now - AI_PLATFORM_TIMESTAMP_WINDOW_MS), now)).toBe(true);
    expect(isAiPlatformTimestampFresh(String(now - AI_PLATFORM_TIMESTAMP_WINDOW_MS - 1), now)).toBe(false);
    expect(isAiPlatformTimestampFresh(String(now + AI_PLATFORM_TIMESTAMP_WINDOW_MS + 1), now)).toBe(false);
    expect(isAiPlatformTimestampFresh('not-a-number', now)).toBe(false);
  });
});
