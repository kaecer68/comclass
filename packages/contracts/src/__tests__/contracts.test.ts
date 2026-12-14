import { describe, expect, it } from 'vitest';
import {
  LessonASTSchema,
  WsClientCommandSchema,
  ProjectedRoomStateSchema,
  parseEnv,
} from '../index.js';

describe('contracts', () => {
  it('validates a 3-phase LessonAST including presentation and quiz blocks', () => {
    const parsed = LessonASTSchema.parse({
      schemaVersion: 1,
      blocks: [
        {
          id: '0193f000-0000-7000-8000-000000000001',
          type: 'presentation',
          phase: 'in_class',
          order: 0,
          title: '單元導入：力的平衡',
          curriculumCodes: ['自-J-A1'],
          teacherOnlyNotes: '提醒學生觀察摩擦力方向',
          payload: {
            slides: [{ title: '封面', markdown: '# 力的平衡' }],
            speakerNotes: '控制時間 5 分鐘',
          },
        },
        {
          id: '0193f000-0000-7000-8000-000000000002',
          type: 'quiz',
          phase: 'in_class',
          order: 1,
          title: '隨堂概念檢核',
          curriculumCodes: ['自-J-A1'],
          payload: {
            showResultAfterSubmit: true,
            questions: [
              {
                id: 'q1',
                kind: 'single_choice',
                prompt: '靜止於桌面的書本合力為多少？',
                options: ['0 N', '9.8 N'],
                correctIndex: 0,
              },
            ],
          },
        },
      ],
    });
    expect(parsed.blocks).toHaveLength(2);
  });

  it('requires clientMutationId on student.submit_quiz command', () => {
    const missing = WsClientCommandSchema.safeParse({
      type: 'student.submit_quiz',
      requestId: 'req-1',
      payload: { blockId: 'b1', answers: { q1: 0 } },
    });
    expect(missing.success).toBe(false);

    const valid = WsClientCommandSchema.safeParse({
      type: 'student.submit_quiz',
      requestId: 'req-1',
      clientMutationId: 'mut-1',
      payload: { blockId: 'b1', answers: { q1: 0 } },
    });
    expect(valid.success).toBe(true);
  });

  it('accepts the blank projector view so teachers can stop projecting', () => {
    const parsed = WsClientCommandSchema.safeParse({
      type: 'control.set_view',
      requestId: 'req-blank',
      payload: { view: 'blank' },
    });
    expect(parsed.success).toBe(true);

    const invalid = WsClientCommandSchema.safeParse({
      type: 'control.set_view',
      requestId: 'req-blank',
      payload: { view: 'idle_but_not_supported' },
    });
    expect(invalid.success).toBe(false);
  });

  it('fails fast when required env secrets are missing', () => {
    expect(() => parseEnv({})).toThrow();
  });

  it('validates projected room state schema', () => {
    const res = ProjectedRoomStateSchema.safeParse({
      sessionId: '0193f000-0000-7000-8000-000000000010',
      viewerRole: 'projector',
      status: 'live',
      version: 1,
      activeBlockId: '0193f000-0000-7000-8000-000000000001',
      activeBlock: {
        id: '0193f000-0000-7000-8000-000000000001',
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '單元導入',
        curriculumCodes: [],
        payload: { slides: [{ title: '封面', markdown: '# Hi' }] },
      },
      blocksSummary: [],
      screenLocked: false,
      projectorAnonymous: true,
      projectorView: 'block',
      spotlight: null,
      timer: null,
      observerCount: 0,
      participants: [],
    });
    expect(res.success).toBe(true);
  });
});
