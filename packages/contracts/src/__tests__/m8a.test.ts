import { describe, expect, it } from 'vitest';
import {
  EVALUATIVE_TERMS,
  ParentReportContentSchema,
  ParentReportDtoSchema,
  TransparencyMetricsSchema,
  findEvaluativeTerm,
  parseArtifactContent,
} from '../m8a.js';

describe('M8A 契約', () => {
  it('評價性詞彙檢查可命中並回傳詞彙', () => {
    expect(findEvaluativeTerm('他對 AI 很依賴')).toBe('依賴');
    expect(findEvaluativeTerm('本堂課完成 2 次反思')).toBeNull();
    expect(EVALUATIVE_TERMS).toContain('依賴');
  });

  it('透明度說明白話不含評價性詞彙', () => {
    const ok = TransparencyMetricsSchema.safeParse({
      policyVersion: 'transparency-v1',
      aiDialogueCount: 3,
      guidedCount: 2,
      selfRevisionCount: 1,
      explanations: {
        dialogue: '本堂課與 AI 助教對話 3 次。',
        guided: '其中 2 次由 AI 引導思考。',
        revision: '你自主修改答案 1 次。',
      },
    });
    expect(ok.success).toBe(true);

    const bad = TransparencyMetricsSchema.safeParse({
      policyVersion: 'transparency-v1',
      aiDialogueCount: 3,
      guidedCount: 2,
      selfRevisionCount: 1,
      explanations: {
        dialogue: '你對 AI 很依賴。',
        guided: '引導 2 次。',
        revision: '修改 1 次。',
      },
    });
    expect(bad.success).toBe(false);
  });

  it('家長報告 schema 擋下評價性 AI 標籤並接受合規內容', () => {
    const good = ParentReportContentSchema.safeParse({
      version: 1,
      childDisplayName: '小明',
      periodLabel: '2026-12-15 課堂',
      weekTheme: '電與磁探究',
      inquiryTopics: ['磁場方向觀察'],
      representativeWorks: [{ kind: 'reflection', title: '觀察與提問', excerpt: '我發現磁鐵兩端吸力不同。' }],
      growthHighlights: ['完成一次反思記錄'],
      transparency: {
        policyVersion: 'transparency-v1',
        aiDialogueCount: 1,
        guidedCount: 1,
        selfRevisionCount: 0,
        explanations: {
          dialogue: '對話 1 次。',
          guided: '引導 1 次。',
          revision: '修改 0 次。',
        },
      },
    });
    expect(good.success).toBe(true);

    const bad = ParentReportContentSchema.safeParse({
      version: 1,
      childDisplayName: '小明',
      periodLabel: '2026-12-15 課堂',
      weekTheme: '電與磁探究',
      inquiryTopics: ['磁場方向觀察'],
      representativeWorks: [],
      growthHighlights: ['表現優秀'],
    });
    expect(bad.success).toBe(false);
  });

  it('portfolios 與 rubric 內容 schema 可解析', () => {
    const pf = parseArtifactContent('portfolio_draft', {
      version: 1,
      title: '自然科學學習歷程',
      lessonTitle: '電與磁',
      subject: '自然科學',
      gradeBand: '國中',
      curriculumCodes: ['Je-Ⅳ-1'],
      summary: '本堂課完成電與磁探究。',
      inquiryTopics: ['磁場方向觀察'],
      representativeWorks: [],
      sharedClassWorks: [],
      reflectionExcerpts: ['我學到磁場。'],
      makeupCompletion: [],
    });
    expect(pf.ok).toBe(true);
  });

  it('家長 DTO 不外洩 generationMode／model', () => {
    const dto = ParentReportDtoSchema.safeParse({
      id: '01960000-0000-7000-8000-000000000001',
      studentUserId: '01960000-0000-7000-8000-000000000002',
      childDisplayName: '小明',
      lessonTitle: '電與磁',
      publishedAt: '2026-12-15T00:00:00.000Z',
      weekTheme: '電與磁探究',
      inquiryTopics: [],
      representativeWorks: [],
      growthHighlights: [],
    });
    expect(dto.success).toBe(true);
    if (dto.success) {
      expect(Object.keys(dto.data)).not.toContain('generationMode');
      expect(Object.keys(dto.data)).not.toContain('model');
    }
  });

  it('規準評量的 evidence 也擋下評價性詞彙', () => {
    const valid = parseArtifactContent('rubric_assessment', {
      version: 1,
      criteria: [
        {
          code: 'Je-Ⅳ-1',
          label: '磁場觀察',
          evidence: '完成反思紀錄',
          descriptiveLevel: 'developing',
        },
      ],
      summary: '完成一項觀察整理。',
    });
    expect(valid.ok).toBe(true);

    const bad = parseArtifactContent('rubric_assessment', {
      version: 1,
      criteria: [
        {
          code: 'Je-Ⅳ-1',
          label: '磁場觀察',
          evidence: '上課非常依賴 AI',
          descriptiveLevel: 'developing',
        },
      ],
      summary: '完成一項觀察整理。',
    });
    expect(bad.ok).toBe(false);
  });
});
