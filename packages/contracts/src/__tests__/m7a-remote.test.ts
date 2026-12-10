import { describe, expect, it } from 'vitest';
import {
  AttendanceUpdateResponseSchema,
  AttendanceUpdateSchema,
  InternalParticipantSchema,
  RemoteInviteCreateSchema,
  RemoteJoinSchema,
  RemoteAdmitResponseSchema,
  RemoteRosterSchema,
  WsClientCommandSchema,
} from '../index.js';

describe('M7A 遠距參與契約', () => {
  it('InternalParticipant 舊快照缺少發言欄位時預設 false', () => {
    const parsed = InternalParticipantSchema.parse({
      participantId: 'p1',
      userId: null,
      displayName: '甲生',
      anonAlias: 'S-01',
      role: 'student',
      inPhysicalRoom: false,
      connected: true,
      handRaised: false,
      lastSeenAtMs: 0,
    });
    expect(parsed.speakingAllowed).toBe(false);
    expect(parsed.speakingRequested).toBe(false);
  });

  it('邀請名單限制 1–100 人且必須是 UUID', () => {
    expect(RemoteInviteCreateSchema.safeParse({ userIds: [] }).success).toBe(false);
    const ids = Array.from({ length: 101 }, (_, index) =>
      `0193f000-0000-7000-8000-${String(index).padStart(12, '0')}`,
    );
    expect(RemoteInviteCreateSchema.safeParse({ userIds: ids }).success).toBe(false);
    expect(
      RemoteInviteCreateSchema.safeParse({
        userIds: ['0193f000-0000-7000-8000-000000000001'],
      }).success,
    ).toBe(true);
  });

  it('join token 與出席模式驗證', () => {
    expect(RemoteJoinSchema.safeParse({ token: 'short' }).success).toBe(false);
    expect(AttendanceUpdateSchema.safeParse({ mode: 'excused', reason: '病假' }).success).toBe(true);
    expect(AttendanceUpdateSchema.safeParse({ mode: 'unknown' }).success).toBe(false);
  });

  it('教師核准回覆不含學生 wsToken', () => {
    const parsed = RemoteAdmitResponseSchema.parse({
      waitingId: 'w1',
      sessionId: 's1',
      status: 'admitted',
      participantId: 'p1',
      decidedAt: null,
      wsToken: 'should-be-stripped',
    });
    expect(parsed).not.toHaveProperty('wsToken');
  });

  it('遠距名冊只允許學生欄位，出席覆核回應可解析', () => {
    const roster = RemoteRosterSchema.parse({
      students: [{ userId: 'u1', displayName: '王小明' }],
    });
    expect(roster.students[0]?.displayName).toBe('王小明');
    expect(RemoteRosterSchema.safeParse({ students: [{ userId: 'u1' }] }).success).toBe(false);
    expect(RemoteRosterSchema.safeParse({ students: [] }).success).toBe(true);

    const reviewed = AttendanceUpdateResponseSchema.parse({
      userId: 'u1',
      mode: 'excused',
      reason: '病假',
      source: 'teacher',
      reviewStatus: 'approved',
      reviewedAt: '2026-12-10T02:10:00.000Z',
    });
    expect(reviewed.reviewStatus).toBe('approved');
    expect(
      AttendanceUpdateResponseSchema.safeParse({
        userId: 'u1',
        mode: 'unknown',
        reason: null,
        source: 'teacher',
        reviewStatus: 'approved',
        reviewedAt: null,
      }).success,
    ).toBe(false);
  });

  it('發言權 WS 指令可解析', () => {
    const setSpeaking = WsClientCommandSchema.parse({
      requestId: 'r1',
      type: 'control.set_speaking',
      payload: { participantId: 'p1', allowed: true },
    });
    expect(setSpeaking.type).toBe('control.set_speaking');

    const requestSpeaking = WsClientCommandSchema.parse({
      requestId: 'r2',
      type: 'student.request_speaking',
    });
    expect(requestSpeaking.type).toBe('student.request_speaking');
  });
});
