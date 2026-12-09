import { describe, expect, it } from 'vitest';
import {
  CreateCourseSchema,
  CreateSessionSchema,
  EnrollByCodeSchema,
  ParentOverviewSchema,
  SessionListItemSchema,
} from '../index.js';

describe('M3.5 contracts', () => {
  it('validates course creation and uppercase 6-char enroll code', () => {
    const course = CreateCourseSchema.parse({
      name: '七年甲班 自然科學',
      subject: '自然',
      gradeBand: '國中',
      academicTerm: '115上',
    });
    expect(course.name).toBe('七年甲班 自然科學');

    expect(EnrollByCodeSchema.safeParse({ enrollCode: 'abc123' }).success).toBe(false);
    expect(EnrollByCodeSchema.safeParse({ enrollCode: 'CLS234' }).success).toBe(true);
  });

  it('allows optional courseId and scheduledAt on CreateSessionSchema', () => {
    const bare = CreateSessionSchema.parse({ lessonId: '0193f000-0000-7000-8000-000000000001' });
    expect(bare.courseId).toBeUndefined();

    const scheduled = CreateSessionSchema.parse({
      lessonId: '0193f000-0000-7000-8000-000000000001',
      courseId: '0193f000-0000-7000-8000-000000000099',
      startMode: 'pre_class',
      scheduledAt: '2026-12-10T08:00:00.000Z',
    });
    expect(scheduled.courseId).toBe('0193f000-0000-7000-8000-000000000099');
  });

  it('validates SessionListItemSchema and ParentOverviewSchema', () => {
    const item = SessionListItemSchema.parse({
      id: '0193f000-0000-7000-8000-000000000010',
      lessonId: '0193f000-0000-7000-8000-000000000001',
      lessonTitle: '浮力探索',
      courseId: null,
      courseName: null,
      status: 'pre_class',
      joinCode: 'ABC234',
      scheduledAt: null,
      startedAt: null,
      endedAt: null,
      createdAt: '2026-12-09T02:00:00.000Z',
    });
    expect(item.lessonTitle).toBe('浮力探索');

    const parent = ParentOverviewSchema.parse({ children: [] });
    expect(parent.children).toEqual([]);
  });
});
