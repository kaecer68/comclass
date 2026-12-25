import { describe, expect, it } from 'vitest';
import {
  AI_PLATFORM_TUTOR_HINT_PATH,
  AiStageSchema,
  AiTutorHintRequestSchema,
  aiPlatformSigningString,
  canonicalHubJson,
} from '../index.js';

describe('@comclass/wire（MIT 線路契約）', () => {
  it('學段與 tutor hint 契約可用', () => {
    expect(AiStageSchema.parse('junior')).toBe('junior');
    const parsed = AiTutorHintRequestSchema.parse({
      stage: 'junior',
      subject: '數學',
      gradeBand: '國中',
      question: '這題怎麼開始？',
    });
    expect(parsed.hintLevel).toBe(0);
  });

  it('canonical JSON 與簽章字串穩定', () => {
    expect(canonicalHubJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(aiPlatformSigningString(AI_PLATFORM_TUTOR_HINT_PATH, '1', { b: 1, a: 2 })).toBe(
      '1./internal/v1/tutor-hint.{"a":2,"b":1}',
    );
  });
});
