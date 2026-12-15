import { describe, expect, it } from 'vitest';
import {
  COMMUNITY_ATTACHMENT_LIMITS,
  CreateCommunityMessageSchema,
  DEFAULT_MODULE_FLAGS,
  MODULE_FLAG_KEYS,
  MODULE_FLAG_STAGE_PRESETS,
  ModuleFlagsSchema,
  UpdateCourseModuleFlagsSchema,
  UpdateCalendarEventSchema,
  UpdateCourseScheduleSchema,
  validateCommunityAttachmentInput,
} from '../index.js';

describe('M7.8 R3＋M8.2 contracts', () => {
  it('module flags include 14 keys with student_group_start default false', () => {
    expect(MODULE_FLAG_KEYS).toHaveLength(14);
    expect(MODULE_FLAG_KEYS).toContain('student_group_start');
    expect(DEFAULT_MODULE_FLAGS.student_group_start).toBe(false);
    expect(DEFAULT_MODULE_FLAGS.learning_community).toBe(true);
    expect(ModuleFlagsSchema.parse(DEFAULT_MODULE_FLAGS).student_group_start).toBe(false);
    for (const stage of ['elementary', 'junior', 'high'] as const) {
      const preset = MODULE_FLAG_STAGE_PRESETS[stage];
      expect(Object.keys(preset)).toHaveLength(14);
      expect(ModuleFlagsSchema.parse(preset)).toEqual(preset);
    }
    expect(
      UpdateCourseModuleFlagsSchema.parse({
        moduleFlags: { portfolio_draft: false },
        resetKeys: ['student_group_start'],
      }).resetKeys,
    ).toEqual(['student_group_start']);
  });

  it('community attachment limits enforce tiered sizes and MIME', () => {
    expect(
      validateCommunityAttachmentInput({
        mimeType: 'image/png',
        sizeBytes: 1024,
      }).ok,
    ).toBe(true);
    expect(
      validateCommunityAttachmentInput({
        mimeType: 'application/pdf',
        sizeBytes: COMMUNITY_ATTACHMENT_LIMITS.documentMaxBytes + 1,
      }).ok,
    ).toBe(false);
    expect(
      validateCommunityAttachmentInput({
        mimeType: 'audio/webm;codecs=opus',
        sizeBytes: COMMUNITY_ATTACHMENT_LIMITS.mediaMaxBytes,
        kind: 'voice',
      }),
    ).toMatchObject({ ok: true, mimeType: 'audio/webm', kind: 'voice' });
    expect(
      validateCommunityAttachmentInput({
        mimeType: 'video/mp4',
        sizeBytes: COMMUNITY_ATTACHMENT_LIMITS.mediaMaxBytes + 1,
      }).ok,
    ).toBe(false);
    expect(
      validateCommunityAttachmentInput({
        mimeType: 'application/x-msdownload',
        sizeBytes: 10,
      }).ok,
    ).toBe(false);
    expect(
      validateCommunityAttachmentInput({
        mimeType: 'application/pdf',
        sizeBytes: 10,
        kind: 'voice',
      }).ok,
    ).toBe(false);
  });

  it('community message requires content or attachments', () => {
    expect(() =>
      CreateCommunityMessageSchema.parse({ clientMutationId: 'm1' }),
    ).toThrow();
    expect(
      CreateCommunityMessageSchema.parse({
        clientMutationId: 'm2',
        attachmentIds: ['0193f000-0000-7000-8000-000000000001'],
      }).attachmentIds,
    ).toHaveLength(1);
  });

  it('R3 schedule/calendar update schemas validate partial updates', () => {
    expect(
      UpdateCourseScheduleSchema.parse({
        sessionType: 'online',
        sessionTypeLabel: '線上課',
      }).sessionType,
    ).toBe('online');
    expect(() => UpdateCourseScheduleSchema.parse({})).toThrow();
    expect(
      UpdateCalendarEventSchema.parse({ visibility: 'public' }).visibility,
    ).toBe('public');
    expect(() =>
      UpdateCalendarEventSchema.parse({
        startAt: '2026-12-15T10:00:00.000Z',
        endAt: '2026-12-15T09:00:00.000Z',
      }),
    ).toThrow();
  });
});
