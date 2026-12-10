import { describe, expect, it } from 'vitest';
import {
  AiAuditEventSchema,
  AiAuditQuerySchema,
  AiAuditResponseSchema,
  AiByokCreateSchema,
  AiByokMetadataSchema,
  AiStageSchema,
  AiTaskRegistryEntrySchema,
  AiTutorRequestSchema,
} from '../ai-governance.js';

describe('M6-A AI 治理契約', () => {
  it('AiStageSchema 只接受三個學段', () => {
    expect(AiStageSchema.parse('elementary')).toBe('elementary');
    expect(AiStageSchema.parse('junior')).toBe('junior');
    expect(AiStageSchema.parse('high')).toBe('high');
    expect(AiStageSchema.safeParse('college').success).toBe(false);
  });

  it('AiTaskRegistryEntrySchema 驗證合法列且 notes 可為 null', () => {
    const entry = {
      id: '0193b6d1-0000-7000-8000-000000000001',
      taskKey: 'tutor.chat',
      provider: 'openai',
      model: 'gpt-4o-mini',
      displayName: '助教（低階）',
      minStage: 'elementary',
      maxStage: 'junior',
      enabled: true,
      approvalStatus: 'approved',
      costTier: 'low',
      notes: null,
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    };
    expect(AiTaskRegistryEntrySchema.parse(entry).notes).toBeNull();
    const withNotes = AiTaskRegistryEntrySchema.parse({ ...entry, notes: '僅供測試' });
    expect(withNotes.notes).toBe('僅供測試');
    expect(AiTaskRegistryEntrySchema.safeParse({ ...entry, approvalStatus: 'unknown' }).success).toBe(false);
    expect(AiTaskRegistryEntrySchema.safeParse({ ...entry, costTier: 'free' }).success).toBe(false);
  });

  it('AiByokCreateSchema 限制 label 與 apiKey 長度', () => {
    expect(
      AiByokCreateSchema.parse({ label: '我的金鑰', apiKey: 'sk-test-12345678' }).provider,
    ).toBeUndefined();
    expect(AiByokCreateSchema.safeParse({ label: '', apiKey: 'sk-test-12345678' }).success).toBe(false);
    expect(AiByokCreateSchema.safeParse({ label: 'x'.repeat(61), apiKey: 'sk-test-12345678' }).success).toBe(false);
    expect(AiByokCreateSchema.safeParse({ label: '金鑰', apiKey: 'short' }).success).toBe(false);
    expect(
      AiByokCreateSchema.safeParse({ label: '金鑰', apiKey: 'k'.repeat(4097) }).success,
    ).toBe(false);
  });

  it('AiByokMetadataSchema 不含任何密文欄位', () => {
    const metadata = AiByokMetadataSchema.parse({
      id: '0193b6d1-0000-7000-8000-000000000002',
      label: '金鑰',
      fingerprint: 'a1b2c3d4e5f60718',
      status: 'active',
      createdAt: '2026-12-10T00:00:00.000Z',
    });
    expect(metadata).not.toHaveProperty('apiKey');
    expect(metadata).not.toHaveProperty('ciphertext');
    expect(Object.keys(metadata).sort()).toEqual(['createdAt', 'fingerprint', 'id', 'label', 'status']);
  });

  it('AiTutorRequestSchema 要求至少一個 id 且 hintLevel 預設 0', () => {
    const parsed = AiTutorRequestSchema.parse({ message: '我不懂這題', sessionId: '0193b6d1-0000-7000-8000-000000000003' });
    expect(parsed.hintLevel).toBe(0);
    expect(
      AiTutorRequestSchema.safeParse({ message: '我不懂這題' }).success,
    ).toBe(false);
    expect(
      AiTutorRequestSchema.safeParse({ message: '', sessionId: '0193b6d1-0000-7000-8000-000000000003' }).success,
    ).toBe(false);
    expect(
      AiTutorRequestSchema.parse({
        message: '提示我',
        lessonId: '0193b6d1-0000-7000-8000-000000000004',
        hintLevel: 3,
      }).hintLevel,
    ).toBe(3);
  });

  it('AiAuditResponseSchema 解析稽核摘要並拒絕敏感或未知欄位', () => {
    const payload = {
      windowDays: 7,
      summary: {
        total: 1,
        blocked: 1,
        allowed: 0,
        byDecision: { blocked: 1 },
        byEventType: { ai_tutor_chat: 1 },
      },
      events: [
        {
          id: '0193b6d1-0000-7000-8000-000000000005',
          createdAt: '2026-12-10T00:00:00.000Z',
          eventType: 'ai_tutor_chat',
          taskKey: 'tutor_socratic',
          model: null,
          decision: 'blocked',
          reason: 'precheck:prompt_injection',
        },
      ],
    };
    const parsed = AiAuditResponseSchema.parse(payload);
    expect(parsed.summary.total).toBe(1);
    expect(parsed.summary.blocked).toBe(1);
    expect(parsed.events[0]?.decision).toBe('blocked');

    // 頂層、summary 與事件層級都拒絕額外欄位
    expect(AiAuditResponseSchema.safeParse({ ...payload, extra: true }).success).toBe(false);
    expect(
      AiAuditResponseSchema.safeParse({
        ...payload,
        summary: { ...payload.summary, secret: 1 },
      }).success,
    ).toBe(false);
    const event = payload.events[0]!;
    expect(AiAuditEventSchema.safeParse({ ...event, inputHash: 'abc' }).success).toBe(false);
    expect(AiAuditEventSchema.safeParse({ ...event, outputHash: 'abc' }).success).toBe(false);
    expect(AiAuditEventSchema.safeParse({ ...event, prompt: 'system prompt' }).success).toBe(false);
    expect(AiAuditEventSchema.safeParse({ ...event, reply: '答案是 42' }).success).toBe(false);
    expect(
      AiAuditEventSchema.safeParse({ ...event, decision: 'unknown-decision' }).success,
    ).toBe(true);
  });

  it('AiAuditQuerySchema 限制 limit 範圍並提供預設值', () => {
    expect(AiAuditQuerySchema.parse({}).limit).toBe(50);
    expect(AiAuditQuerySchema.parse({ limit: '10' }).limit).toBe(10);
    expect(AiAuditQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(AiAuditQuerySchema.safeParse({ limit: '201' }).success).toBe(false);
    expect(AiAuditQuerySchema.safeParse({ limit: 'abc' }).success).toBe(false);
    expect(AiAuditQuerySchema.safeParse({ limit: '1.5' }).success).toBe(false);
  });
});
