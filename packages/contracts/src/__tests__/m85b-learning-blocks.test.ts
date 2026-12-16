import { describe, expect, it } from 'vitest';
import {
  AiSplitPlanInputSchema,
  CreateErrorEntrySchema,
  CreateErrorPrintExportSchema,
  CreatePlanRevisionSchema,
  CreateSelfAssessmentSchema,
  CreateSelfDirectedPlanSchema,
  CreateWeeklyLogSchema,
  ErrorCauseSchema,
  LEARNING_BLOCK_LIMITS,
  LearningBlockUploadBindingSchema,
  LearningBlockUploadInitSchema,
  ParentLearningBlocksDigestSchema,
  ReviewErrorOutcomeSchema,
  RotationDegSchema,
  SelfAssessmentAttemptResultSchema,
  SocraticErrorHintInputSchema,
  SubmitSelfAssessmentAttemptSchema,
  TeacherCourseConceptStatsSchema,
} from '../learning-blocks.js';

describe('M8.5-B 學習區塊共享契約', () => {
  it('自主學習計畫建立預設值與範本格式', () => {
    const parsed = CreateSelfDirectedPlanSchema.parse({
      academicTerm: '115上',
      category: 'coding',
      title: '校園氣象小工具',
    });
    expect(parsed.motivation).toBe('');
    expect(parsed.targetHours).toBe(18);
    expect(parsed.milestones).toEqual([]);
    expect(parsed.submit).toBe(false);
  });

  it('自主學習計畫拒絕未知類別與超過上限的階段', () => {
    expect(() =>
      CreateSelfDirectedPlanSchema.parse({
        academicTerm: '115上',
        category: 'unknown',
        title: 'x',
      }),
    ).toThrow();
    expect(() =>
      CreateSelfDirectedPlanSchema.parse({
        academicTerm: '115上',
        category: 'coding',
        title: 'x',
        milestones: Array.from({ length: 13 }, () => ({ title: '階段' })),
      }),
    ).toThrow();
  });

  it('每週紀錄驗證週次、時數、狀態與摘要', () => {
    const parsed = CreateWeeklyLogSchema.parse({
      weekNo: 12,
      hoursSpent: 2.5,
      moodStatus: 'stuck',
      summary: '感測器讀不到數值',
    });
    expect(parsed.moodStatus).toBe('stuck');
    expect(() => CreateWeeklyLogSchema.parse({ weekNo: 0, hoursSpent: 1, summary: 'x' })).toThrow();
    expect(() => CreateWeeklyLogSchema.parse({ weekNo: 1, hoursSpent: 12.5, summary: 'x' })).toThrow();
    expect(() => CreateWeeklyLogSchema.parse({ weekNo: 1, hoursSpent: 0, summary: 'x' })).toThrow();
    expect(() => CreateWeeklyLogSchema.parse({ weekNo: 1, hoursSpent: 1, summary: '' })).toThrow();
  });

  it('期中調整必填理由並可選更新目標時數', () => {
    const parsed = CreatePlanRevisionSchema.parse({ reason: '縮小範圍', targetHours: 16 });
    expect(parsed.targetHours).toBe(16);
    expect(() => CreatePlanRevisionSchema.parse({ reason: '' })).toThrow();
  });

  it('照片上傳限制 MIME 與 25MB 大小', () => {
    const parsed = LearningBlockUploadInitSchema.parse({
      fileName: '實作照片.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 1024,
    });
    expect(parsed.mimeType).toBe('image/jpeg');
    expect(() =>
      LearningBlockUploadInitSchema.parse({
        fileName: 'x.gif',
        mimeType: 'image/gif',
        fileSizeBytes: 1024,
      }),
    ).toThrow();
    expect(() =>
      LearningBlockUploadInitSchema.parse({
        fileName: 'x.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: LEARNING_BLOCK_LIMITS.maxUploadBytes + 1,
      }),
    ).toThrow();
  });

  it('上傳綁定需要 UUID uploadId 與 originalKey', () => {
    const parsed = LearningBlockUploadBindingSchema.parse({
      uploadId: '11111111-1111-4111-8111-111111111111',
      originalKey: 'quarantine/learning-blocks/org/self-directed/id',
      fileName: 'photo.png',
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });
    expect(parsed.uploadId).toBe('11111111-1111-4111-8111-111111111111');
    expect(() =>
      LearningBlockUploadBindingSchema.parse({
        uploadId: 'not-a-uuid',
        originalKey: 'x',
        fileName: 'photo.png',
        mimeType: 'image/png',
        fileSizeBytes: 2048,
      }),
    ).toThrow();
  });

  it('錯題本驗證旋轉角度、錯因與錯因數量上限', () => {
    expect(RotationDegSchema.parse(90)).toBe(90);
    expect(() => RotationDegSchema.parse(45)).toThrow();
    const parsed = CreateErrorEntrySchema.parse({
      subject: '數學',
      unitName: '多項式',
      title: '餘式定理',
      causes: ['觀念模糊', '計算粗心'],
      rotationDeg: 180,
    });
    expect(parsed.causes).toEqual(['觀念模糊', '計算粗心']);
    expect(() =>
      CreateErrorEntrySchema.parse({
        subject: '數學',
        unitName: '多項式',
        title: 'x',
        causes: Array.from({ length: 6 }, () => '觀念模糊'),
      }),
    ).toThrow();
    expect(ErrorCauseSchema.options).toContain('時間不夠');
  });

  it('複習結果與紙本匯出格式', () => {
    expect(ReviewErrorOutcomeSchema.parse({ outcome: 'mastered' }).outcome).toBe('mastered');
    expect(() => ReviewErrorOutcomeSchema.parse({ outcome: 'maybe' })).toThrow();
    const parsed = CreateErrorPrintExportSchema.parse({ subject: '數學', entryIds: [] });
    expect(parsed.subject).toBe('數學');
  });

  it('逐步提示層級限制 0 到 3 且訊息必填', () => {
    const parsed = SocraticErrorHintInputSchema.parse({ message: '下一步是什麼？', hintLevel: 3 });
    expect(parsed.hintLevel).toBe(3);
    expect(() =>
      SocraticErrorHintInputSchema.parse({ message: 'x', hintLevel: 4 }),
    ).toThrow();
    expect(() => SocraticErrorHintInputSchema.parse({ message: '', hintLevel: 1 })).toThrow();
  });

  it('自我評測題組與作答格式驗證', () => {
    const parsed = CreateSelfAssessmentSchema.parse({
      subject: '數學',
      unitName: '多項式',
      title: '課後檢核',
      questions: [
        { conceptTag: '餘式定理', stem: 'f(2)=?', options: ['5', '3'], correctIndex: 0 },
      ],
    });
    expect(parsed.questions).toHaveLength(1);
    expect(parsed.phase).toBe('post');
    expect(() =>
      CreateSelfAssessmentSchema.parse({
        subject: '數學',
        unitName: '多項式',
        title: 'x',
        questions: [{ conceptTag: 'a', stem: 'b', options: ['only-one'], correctIndex: 0 }],
      }),
    ).toThrow();
    const attempt = SubmitSelfAssessmentAttemptSchema.parse({
      answers: { '11111111-1111-4111-8111-111111111111': 0 },
    });
    expect(attempt.answers['11111111-1111-4111-8111-111111111111']).toBe(0);
  });

  it('匿名概念熱點與家長摘要結構', () => {
    const stats = TeacherCourseConceptStatsSchema.parse({
      assessmentId: '11111111-1111-4111-8111-111111111111',
      totalParticipants: 3,
      privacyThresholdMet: false,
      stats: [],
    });
    expect(stats.privacyThresholdMet).toBe(false);
    const digest = ParentLearningBlocksDigestSchema.parse({
      studentId: '11111111-1111-4111-8111-111111111111',
      selfDirectedHours: 12,
      targetHours: 18,
      loggedThisWeek: true,
      weeklyReviewedErrors: 8,
      weeklyMasteredErrors: 5,
    });
    expect(digest.selfDirectedHours).toBe(12);
  });

  it('AI 拆解輸入與作答結果 schema 可解析', () => {
    expect(AiSplitPlanInputSchema.parse({ title: '自主學習' }).title).toBe('自主學習');
    const result = SelfAssessmentAttemptResultSchema.parse({
      attemptId: '11111111-1111-4111-8111-111111111111',
      assessmentId: '22222222-2222-4222-8222-222222222222',
      correctCount: 1,
      totalCount: 2,
      wrongQuestionIds: ['33333333-3333-4333-8333-333333333333'],
      results: [],
    });
    expect(result.correctCount).toBe(1);
  });
});
