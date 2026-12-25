import { describe, expect, it } from 'vitest';
import {
  ProjectedRoomStateSchema,
  WsClientCommandSchema,
  type InternalRoomState,
  type WsClientCommand,
} from '@comclass/contracts';
import { projectStateForRole } from '../projection.js';
import { RoomActor } from '../room-actor.js';

let requestSeq = 0;
function command(
  type: WsClientCommand['type'],
  payload: Record<string, unknown>,
): WsClientCommand {
  requestSeq += 1;
  return WsClientCommandSchema.parse({
    requestId: `req-${requestSeq}`,
    type,
    payload,
  });
}

function makeState(): InternalRoomState {
  const now = Date.now();
  const baseParticipant = {
    userId: null,
    inPhysicalRoom: true,
    connected: true,
    handRaised: false,
    speakingAllowed: false,
    speakingRequested: false,
    lastSeenAtMs: now,
  };
  return {
    sessionId: '0193f000-0000-7000-8000-000000000201',
    orgId: '0193f000-0000-7000-8000-000000000202',
    status: 'live',
    deliveryMode: 'general',
    auditPolicy: 'enrolled_only',
    version: 1,
    activeBlockId: 'b1',
    blocks: [
      {
        id: 'b1',
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '潮間帶觀察',
        curriculumCodes: [],
        payload: { slides: [{ title: '潮間帶', markdown: '退潮時觀察生物' }] },
      },
      {
        id: 'b2',
        type: 'presentation',
        phase: 'in_class',
        order: 1,
        title: '結論分享',
        curriculumCodes: [],
        payload: { slides: [{ title: '結論', markdown: '分享觀察結果' }] },
      },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlightSubmissionId: null,
    timer: null,
    pairingCode: '123456',
    joinCode: 'ABC234',
    observerCount: 1,
    participants: {
      lead1: {
        ...baseParticipant,
        participantId: 'lead1',
        userId: 'u-lead',
        displayName: '林老師',
        anonAlias: 'T-01',
        role: 'lead',
      },
      co1: {
        ...baseParticipant,
        participantId: 'co1',
        userId: 'u-co',
        displayName: '陳老師',
        anonAlias: 'T-02',
        role: 'co_teacher',
      },
      stu1: {
        ...baseParticipant,
        participantId: 'stu1',
        displayName: '王小明',
        anonAlias: 'S-01',
        role: 'student',
      },
      stu2: {
        ...baseParticipant,
        participantId: 'stu2',
        displayName: '李小花',
        anonAlias: 'S-02',
        role: 'student',
      },
      field1: {
        ...baseParticipant,
        participantId: 'field1',
        inPhysicalRoom: false,
        displayName: '外景講師',
        anonAlias: 'F-01',
        role: 'field',
      },
      proj1: {
        ...baseParticipant,
        participantId: 'proj1',
        displayName: '教室大屏',
        anonAlias: 'P-01',
        role: 'projector',
      },
      obs1: {
        ...baseParticipant,
        participantId: 'obs1',
        userId: 'u-obs',
        inPhysicalRoom: false,
        displayName: '觀課主任',
        anonAlias: 'O-01',
        role: 'observer',
      },
    },
    submissionsByBlock: {},
    seenMutationIds: {},
    fieldTask: null,
    fieldAssets: [],
  };
}

describe('P1-5 跨地域翻轉雙視窗與學生投影權交接（RoomActor）', () => {
  it('lead 與 co_teacher 可授予／收回 flippedPresenter，預設切到 flipped_dual、收回切回 block', () => {
    const leadState = makeState();
    const leadActor = new RoomActor(leadState);
    const granted = leadActor.applyCommand(
      leadState.participants.lead1!,
      command('control.set_flipped_presenter', {
        participantId: 'stu1',
        enableDualView: true,
      }),
    );
    expect(granted.ok).toBe(true);
    expect(leadActor.getState().flippedPresenter).toMatchObject({ participantId: 'stu1' });
    expect(leadActor.getState().flippedPresenter?.grantedAtMs).toBeGreaterThanOrEqual(0);
    expect(leadActor.getState().projectorView).toBe('flipped_dual');

    const revoked = leadActor.applyCommand(
      leadState.participants.lead1!,
      command('control.set_flipped_presenter', { participantId: null }),
    );
    expect(revoked.ok).toBe(true);
    expect(leadActor.getState().flippedPresenter).toBeNull();
    expect(leadActor.getState().projectorView).toBe('block');

    const coState = makeState();
    const coActor = new RoomActor(coState);
    const coGranted = coActor.applyCommand(
      coState.participants.co1!,
      command('control.set_flipped_presenter', {
        participantId: 'stu2',
        enableDualView: true,
      }),
    );
    expect(coGranted.ok).toBe(true);
    expect(coActor.getState().flippedPresenter?.participantId).toBe('stu2');
    expect(coActor.getState().projectorView).toBe('flipped_dual');

    const noDualState = makeState();
    const noDualActor = new RoomActor(noDualState);
    const noDual = noDualActor.applyCommand(
      noDualState.participants.co1!,
      command('control.set_flipped_presenter', {
        participantId: 'stu1',
        enableDualView: false,
      }),
    );
    expect(noDual.ok).toBe(true);
    expect(noDualActor.getState().flippedPresenter?.participantId).toBe('stu1');
    expect(noDualActor.getState().projectorView).toBe('block');
  });

  it('學生或外景節點發 control.set_flipped_presenter 被拒 FORBIDDEN', () => {
    const state = makeState();
    const actor = new RoomActor(state);
    for (const viewerId of ['stu1', 'stu2', 'field1', 'proj1', 'obs1']) {
      const result = actor.applyCommand(
        state.participants[viewerId]!,
        command('control.set_flipped_presenter', { participantId: 'stu1' }),
      );
      expect(result.ok, viewerId).toBe(false);
      if (!result.ok) expect(result.errorCode, viewerId).toBe('FORBIDDEN');
    }
  });

  it('授予對象不存在回 NOT_FOUND、非學生回 VALIDATION_ERROR', () => {
    const state = makeState();
    const actor = new RoomActor(state);
    const missing = actor.applyCommand(
      state.participants.lead1!,
      command('control.set_flipped_presenter', { participantId: 'missing-student' }),
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errorCode).toBe('NOT_FOUND');

    const nonStudent = actor.applyCommand(
      state.participants.lead1!,
      command('control.set_flipped_presenter', { participantId: 'co1' }),
    );
    expect(nonStudent.ok).toBe(false);
    if (!nonStudent.ok) expect(nonStudent.errorCode).toBe('VALIDATION_ERROR');
  });

  it('被授權學生於 live 可切頁，但不可鎖屏／下課；收回後再切頁被拒 FORBIDDEN', () => {
    const state = makeState();
    const actor = new RoomActor(state);
    const grant = actor.applyCommand(
      state.participants.lead1!,
      command('control.set_flipped_presenter', { participantId: 'stu1' }),
    );
    expect(grant.ok).toBe(true);

    const unauthorized = actor.applyCommand(
      state.participants.stu2!,
      command('control.goto_block', { blockId: 'b2' }),
    );
    expect(unauthorized.ok).toBe(false);
    if (!unauthorized.ok) expect(unauthorized.errorCode).toBe('FORBIDDEN');

    const goto = actor.applyCommand(
      state.participants.stu1!,
      command('control.goto_block', { blockId: 'b2' }),
    );
    expect(goto.ok).toBe(true);
    expect(actor.getState().activeBlockId).toBe('b2');

    const lock = actor.applyCommand(
      state.participants.stu1!,
      command('control.set_lock', { locked: true }),
    );
    expect(lock.ok).toBe(false);
    if (!lock.ok) expect(lock.errorCode).toBe('FORBIDDEN');

    const end = actor.applyCommand(
      state.participants.stu1!,
      command('control.end_session', {}),
    );
    expect(end.ok).toBe(false);
    if (!end.ok) expect(end.errorCode).toBe('FORBIDDEN');
    expect(actor.getState().status).toBe('live');

    const revoke = actor.applyCommand(
      state.participants.lead1!,
      command('control.set_flipped_presenter', { participantId: null }),
    );
    expect(revoke.ok).toBe(true);
    const afterRevoke = actor.applyCommand(
      state.participants.stu1!,
      command('control.goto_block', { blockId: 'b1' }),
    );
    expect(afterRevoke.ok).toBe(false);
    if (!afterRevoke.ok) expect(afterRevoke.errorCode).toBe('FORBIDDEN');
  });

  it('投影隱私：projector／observer 只見 anonAlias、student 多 isSelf、lead／co_teacher 見實名', () => {
    const state = makeState();
    state.flippedPresenter = { participantId: 'stu1', grantedAtMs: 1234 };
    state.projectorView = 'flipped_dual';

    const leadView = projectStateForRole(state, state.participants.lead1!);
    expect(leadView.flippedPresenter).toEqual({
      participantId: 'stu1',
      displayLabel: '王小明',
      grantedAtMs: 1234,
    });
    const coView = projectStateForRole(state, state.participants.co1!);
    expect(coView.flippedPresenter).toMatchObject({
      participantId: 'stu1',
      displayLabel: '王小明',
      grantedAtMs: 1234,
    });

    const projector = projectStateForRole(state, state.participants.proj1!);
    expect(projector.flippedPresenter).toEqual({ displayLabel: 'S-01', grantedAtMs: 1234 });
    expect(projector.flippedPresenter).not.toHaveProperty('participantId');
    expect(projector.flippedPresenter).not.toHaveProperty('isSelf');
    expect(JSON.stringify(projector.flippedPresenter)).not.toContain('王小明');
    expect(JSON.stringify(projector.flippedPresenter)).not.toContain('stu1');

    const observer = projectStateForRole(state, state.participants.obs1!);
    expect(observer.flippedPresenter).toEqual({ displayLabel: 'S-01', grantedAtMs: 1234 });
    expect(observer.flippedPresenter).not.toHaveProperty('participantId');
    expect(observer.flippedPresenter).not.toHaveProperty('isSelf');
    expect(JSON.stringify(observer.flippedPresenter)).not.toContain('王小明');

    const student = projectStateForRole(state, state.participants.stu1!);
    expect(student.flippedPresenter).toEqual({
      displayLabel: 'S-01',
      grantedAtMs: 1234,
      isSelf: true,
    });
    expect(student.flippedPresenter).not.toHaveProperty('participantId');
    expect(JSON.stringify(student.flippedPresenter)).not.toContain('王小明');
    const otherStudent = projectStateForRole(state, state.participants.stu2!);
    expect(otherStudent.flippedPresenter).toEqual({
      displayLabel: 'S-01',
      grantedAtMs: 1234,
      isSelf: false,
    });
    expect(otherStudent.flippedPresenter).not.toHaveProperty('participantId');

    for (const view of [leadView, coView, projector, observer, student, otherStudent]) {
      expect(() => ProjectedRoomStateSchema.parse(view)).not.toThrow();
    }

    state.flippedPresenter = { participantId: 'removed-student', grantedAtMs: 1234 };
    const missing = projectStateForRole(state, state.participants.proj1!);
    expect(missing.flippedPresenter).toBeNull();
  });

  it('下課（control.end_session）清除 flippedPresenter 並把 flipped_dual 切回 block', () => {
    const state = makeState();
    const actor = new RoomActor(state);
    actor.applyCommand(
      state.participants.lead1!,
      command('control.set_flipped_presenter', { participantId: 'stu1' }),
    );
    expect(actor.getState().projectorView).toBe('flipped_dual');
    const ended = actor.applyCommand(
      state.participants.lead1!,
      command('control.end_session', {}),
    );
    expect(ended.ok).toBe(true);
    expect(actor.getState().status).toBe('ended');
    expect(actor.getState().flippedPresenter).toBeNull();
    expect(actor.getState().projectorView).toBe('block');
    const projected = projectStateForRole(actor.getState(), actor.getState().participants.lead1!);
    expect(projected.flippedPresenter).toBeNull();
  });
});
