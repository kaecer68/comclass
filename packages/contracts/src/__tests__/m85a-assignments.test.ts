import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_LIMITS,
  AiPregradeDraftSchema,
  AnnotationPinSchema,
  CreateAssignmentSchema,
  OverrideScoreWithAuditSchema,
  RubricCriterionSchema,
  SaveGradeDraftSchema,
  StudentAssignmentListItemSchema,
  UpdatePreviewMarkupSchema,
  buildDefaultRubricSnapshot,
  validateAssignmentSubmissionInput,
} from '../index.js';

describe('M8.5-A assignments contracts', () => {
  it('builds a valid 3-criteria x 4-level default rubric and rejects malformed levels', () => {
    const snapshot = buildDefaultRubricSnapshot('自然');
    expect(snapshot.criteria).toHaveLength(3);
    for (const criterion of snapshot.criteria) {
      expect(criterion.levels).toHaveLength(4);
      expect(criterion.levels.map((level) => level.key)).toEqual([
        'excellent',
        'proficient',
        'basic',
        'needs_improvement',
      ]);
    }
    expect(RubricCriterionSchema.safeParse(snapshot.criteria[0]).success).toBe(true);
    const bad = {
      id: 'c1',
      title: '壞向度',
      levels: snapshot.criteria[0]!.levels.slice(0, 3),
    };
    expect(RubricCriterionSchema.safeParse(bad).success).toBe(false);
    const duplicate = {
      ...snapshot.criteria[0]!,
      levels: snapshot.criteria[0]!.levels.map((level) => ({ ...level, key: 'excellent' })),
    };
    expect(RubricCriterionSchema.safeParse(duplicate).success).toBe(false);
  });

  it('requires at least one course and supports per-course due dates', () => {
    const base = {
      title: '跨班探究作業',
      dueAt: '2026-12-20T15:59:00.000Z',
      description: '完成探究紀錄',
    };
    expect(CreateAssignmentSchema.safeParse(base).success).toBe(false);
    const parsed = CreateAssignmentSchema.parse({
      ...base,
      courseIds: ['01940000-0000-7000-8000-00000000d001'],
      perCourseDueAt: {
        '01940000-0000-7000-8000-00000000d001': {
          dueAt: '2026-12-21T15:59:00.000Z',
          allowLate: false,
        },
      },
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    expect(parsed.gradingMode).toBe('four_level');
    expect(parsed.peerReviewCount).toBe(2);
    expect(parsed.allowLate).toBe(true);
  });

  it('validates relative annotation coordinates and rotation degrees', () => {
    expect(
      AnnotationPinSchema.safeParse({ id: 'pin-1', xPct: 0, yPct: 100, text: '注意單位' }).success,
    ).toBe(true);
    expect(
      AnnotationPinSchema.safeParse({ id: 'pin-2', xPct: 101, yPct: 50, text: '越界' }).success,
    ).toBe(false);
    expect(
      UpdatePreviewMarkupSchema.safeParse({
        versionId: '01940000-0000-7000-8000-00000000d001',
        rotationDeg: 90,
        annotations: [{ id: 'pin-1', xPct: 12.5, yPct: 88.25, text: '這裡要補充' }],
      }).success,
    ).toBe(true);
    expect(
      UpdatePreviewMarkupSchema.safeParse({
        versionId: '01940000-0000-7000-8000-00000000d001',
        rotationDeg: 45,
        annotations: [],
      }).success,
    ).toBe(false);
  });

  it('requires a meaningful audit reason for score override and supports group adjustments', () => {
    expect(
      OverrideScoreWithAuditSchema.safeParse({
        gradeEntryId: '01940000-0000-7000-8000-00000000d001',
        newFinalScore: 88,
        reason: '改',
      }).success,
    ).toBe(false);
    expect(
      OverrideScoreWithAuditSchema.safeParse({
        gradeEntryId: '01940000-0000-7000-8000-00000000d001',
        newFinalScore: 88,
        reason: '重新核對後修正',
      }).success,
    ).toBe(true);
    const grade = SaveGradeDraftSchema.parse({
      distributionId: '01940000-0000-7000-8000-00000000d001',
      targetType: 'group',
      targetId: '01940000-0000-7000-8000-00000000d002',
      rubricSelections: {
        'criterion-understanding': { levelKey: 'proficient', score: 3 },
      },
      baseScore: 90,
      teacherComment: '全組合作良好',
      memberAdjustments: { '01940000-0000-7000-8000-00000000d003': -1 },
    });
    expect(grade.memberAdjustments?.['01940000-0000-7000-8000-00000000d003']).toBe(-1);
  });

  it('enforces submission file types/size and strips private AI fields from student projection', () => {
    expect(
      validateAssignmentSubmissionInput({ mimeType: 'application/pdf', sizeBytes: 1024 }).ok,
    ).toBe(true);
    expect(
      validateAssignmentSubmissionInput({ mimeType: 'application/zip', sizeBytes: 1024 }).ok,
    ).toBe(false);
    expect(
      validateAssignmentSubmissionInput({
        mimeType: 'image/jpeg',
        sizeBytes: ASSIGNMENT_LIMITS.submissionMaxBytes + 1,
      }).ok,
    ).toBe(false);

    const draft = AiPregradeDraftSchema.parse({
      suggestedSelections: { 'criterion-understanding': { levelKey: 'basic', score: 2 } },
      suggestedComment: '建議補充說明',
      generatedAt: new Date().toISOString(),
    });
    expect(draft.suggestedComment).toContain('建議');
    const studentItem = StudentAssignmentListItemSchema.parse({
      distributionId: '01940000-0000-7000-8000-00000000d001',
      assignmentId: '01940000-0000-7000-8000-00000000d002',
      courseId: '01940000-0000-7000-8000-00000000d003',
      courseName: '高一甲',
      title: '探究作業',
      unitName: null,
      description: '說明',
      dueAt: new Date().toISOString(),
      allowLate: true,
      isLate: false,
      published: false,
      gradesPublishedAt: null,
      submissionStatus: null,
      isMissing: true,
      returnReason: null,
      showRubricToStudents: true,
      rubricSnapshot: buildDefaultRubricSnapshot(),
      peerReviewEnabled: false,
      finalScore: null,
      teacherComment: null,
      latestVersion: null,
      aiPregradeDraft: draft,
    });
    expect('aiPregradeDraft' in studentItem).toBe(false);
  });
});
