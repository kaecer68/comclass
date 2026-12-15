import { describe, expect, it } from 'vitest';
import { projectStateForRole } from '../projection.js';
import { RoomActor } from '../room-actor.js';
import { ProjectedRoomStateSchema, type InternalRoomState } from '@comclass/contracts';

function makeFixtureState(): InternalRoomState {
  return {
    sessionId: '0193f000-0000-7000-8000-000000000010',
    orgId: '0193f000-0000-7000-8000-000000000101',
    status: 'live',
    deliveryMode: 'online',
    auditPolicy: 'code_required',
    version: 1,
    activeBlockId: 'b1',
    blocks: [
      {
        id: 'b1',
        type: 'quiz',
        phase: 'in_class',
        order: 0,
        title: '隨堂測驗',
        curriculumCodes: [],
        teacherOnlyNotes: '機密備課提示：學生常誤選 B',
        payload: {
          showResultAfterSubmit: true,
          questions: [
            {
              id: 'q1',
              kind: 'single_choice',
              prompt: '1+1=?',
              options: ['1', '2'],
              correctIndex: 1,
            },
            {
              id: 'q2',
              kind: 'multi_choice',
              prompt: '選出偶數',
              options: ['1', '2', '3', '4'],
              correctIndexes: [1, 3],
            },
            {
              id: 'q3',
              kind: 'short_text',
              prompt: '寫下答案',
              acceptedAnswers: ['二'],
            },
          ],
        },
      },
      {
        id: 'b2',
        type: 'presentation',
        phase: 'in_class',
        order: 1,
        title: '總結',
        curriculumCodes: [],
        payload: { slides: [{ title: '結論', markdown: '很棒' }], speakerNotes: '不要念出來' },
      },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlightSubmissionId: null,
    timer: null,
    pairingCode: '123456',
    joinCode: 'ABC234',
    observerCount: 2,
    participants: {
      lead1: {
        participantId: 'lead1',
        userId: 'u-lead',
        displayName: '陳老師',
        anonAlias: 'T-01',
        role: 'lead',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
      stu1: {
        participantId: 'stu1',
        userId: null,
        displayName: '王小明',
        anonAlias: 'S-01',
        role: 'student',
        inPhysicalRoom: true,
        connected: true,
        handRaised: true,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
      proj1: {
        participantId: 'proj1',
        userId: null,
        displayName: '三年二班大屏',
        anonAlias: 'P-01',
        role: 'projector',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
      obs1: {
        participantId: 'obs1',
        userId: 'u-obs',
        displayName: '張主任',
        anonAlias: 'O-01',
        role: 'observer',
        inPhysicalRoom: false,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
    },
    submissionsByBlock: {
      b1: {
        stu1: {
          submissionId: 'sub1',
          blockId: 'b1',
          participantId: 'stu1',
          answers: { q1: 1 },
          submittedAtMs: 100,
        },
      },
    },
    seenMutationIds: {},
    fieldTask: null,
    fieldAssets: [],
  };
}

describe('projectStateForRole (Privacy-by-Default)', () => {
  it('strips student real names, teacherOnlyNotes, and raisedHands from projector view', () => {
    const state = makeFixtureState();
    state.spotlightSubmissionId = 'sub1';
    state.projectorView = 'spotlight';
    const proj = projectStateForRole(state, state.participants.proj1!);

    const serialized = JSON.stringify(proj);
    expect(serialized).not.toContain('王小明');
    expect(serialized).not.toContain('機密備課提示');
    expect(serialized).not.toContain('correctIndex');
    expect(serialized).not.toContain('correctIndexes');
    expect(serialized).not.toContain('acceptedAnswers');
    expect(proj.spotlight?.authorLabel).toBe('S-01');
    expect(proj.observerCount).toBe(2);
    expect(proj.participants.every((p) => p.displayName === p.anonAlias)).toBe(true);

    const teacherView = projectStateForRole(state, state.participants.lead1!);
    expect(JSON.stringify(teacherView.activeBlock)).toContain('correctIndex');
    expect(JSON.stringify(teacherView.activeBlock)).toContain('acceptedAnswers');

    const parsedProjector = ProjectedRoomStateSchema.parse(proj);
    expect(JSON.stringify(parsedProjector.activeBlock)).not.toContain('correctIndex');
    const parsedTeacher = ProjectedRoomStateSchema.parse(teacherView);
    expect(JSON.stringify(parsedTeacher.activeBlock)).toContain('correctIndex');
  });

  it('replaces student names with anonAlias for observer and forbids observer commands', () => {
    const state = makeFixtureState();
    const obsView = projectStateForRole(state, state.participants.obs1!);
    expect(JSON.stringify(obsView)).not.toContain('王小明');
    expect(JSON.stringify(obsView)).not.toContain('機密備課提示');
    expect(JSON.stringify(obsView)).not.toContain('correctIndex');
    expect(JSON.stringify(obsView)).not.toContain('correctIndexes');
    expect(JSON.stringify(obsView)).not.toContain('acceptedAnswers');
    expect(obsView.activeBlock?.teacherOnlyNotes).toBeUndefined();
    expect(obsView.deliveryMode).toBe('online');
    expect(obsView.auditPolicy).toBe('code_required');
    expect(obsView.joinCode).toBeUndefined();
    expect(obsView.pairingCode).toBeUndefined();
    expect(obsView.submissions).toBeUndefined();
    expect(obsView.mySubmission).toBeUndefined();
    expect(obsView.fieldTask).toBeUndefined();
    expect(obsView.fieldAssets).toBeUndefined();
    expect(obsView.participants.every((p) => p.displayName === p.anonAlias)).toBe(true);

    const studentView = projectStateForRole(state, state.participants.stu1!);
    expect(JSON.stringify(studentView.activeBlock)).not.toContain('correctIndex');
    expect(JSON.stringify(studentView.activeBlock)).not.toContain('correctIndexes');
    expect(JSON.stringify(studentView.activeBlock)).not.toContain('acceptedAnswers');

    const actor = new RoomActor(state);
    const res = actor.applyCommand(state.participants.obs1!, {
      type: 'control.set_lock',
      requestId: 'r1',
      payload: { locked: true },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errorCode).toBe('FORBIDDEN');
  });

  it('assigns a student to a group and projects only that student own group id', () => {
    const state = makeFixtureState();
    const actor = new RoomActor(state);
    const result = actor.applyCommand(state.participants.lead1!, {
      type: 'control.assign_group',
      requestId: 'r-group-1',
      payload: { participantId: 'stu1', groupId: 'group-a' },
    });
    expect(result.ok).toBe(true);
    const studentView = projectStateForRole(actor.getState(), actor.getState().participants.stu1!);
    expect(studentView.myGroupId).toBe('group-a');
    expect(studentView.participants[0]?.groupId).toBe('group-a');
    const observerResult = actor.applyCommand(state.participants.obs1!, {
      type: 'control.assign_group',
      requestId: 'r-group-2',
      payload: { participantId: 'stu1', groupId: 'group-b' },
    });
    expect(observerResult.ok).toBe(false);
  });

  it('deduplicates student.submit_quiz by clientMutationId and increments version monotonically', () => {
    const state = makeFixtureState();
    const actor = new RoomActor(state);
    const cmd = {
      type: 'student.submit_quiz' as const,
      requestId: 'r-sub-1',
      clientMutationId: 'mut-same-1',
      payload: { blockId: 'b1', answers: { q1: 0 } },
    };
    const first = actor.applyCommand(state.participants.stu1!, cmd);
    const second = actor.applyCommand(state.participants.stu1!, { ...cmd, requestId: 'r-sub-2' });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(actor.getState().version).toBe(2);
  });

  it('walks scheduled -> pre_class -> live and blocks post-class mutations', () => {
    const state = makeFixtureState();
    state.status = 'scheduled';
    state.activeBlockId = '';
    state.blocks = [
      {
        ...state.blocks[0]!,
        id: 'pre1',
        phase: 'pre_class',
        title: '課前預習',
      },
      ...state.blocks,
    ];
    const actor = new RoomActor(state);
    const lead = state.participants.lead1!;
    const student = state.participants.stu1!;

    const scheduledView = ProjectedRoomStateSchema.parse(
      projectStateForRole(actor.getState(), lead),
    );
    expect(scheduledView.status).toBe('scheduled');
    expect(scheduledView.activeBlockId).toBe('');
    expect(scheduledView.activeBlock).toBeNull();

    const preSubmit = actor.applyCommand(student, {
      type: 'student.submit_quiz',
      requestId: 'r-pre-submit',
      clientMutationId: 'mut-pre-1',
      payload: { blockId: 'pre1', answers: { q1: 1 } },
    });
    expect(preSubmit.ok).toBe(false);

    const opened = actor.applyCommand(lead, {
      type: 'control.open_pre_class',
      requestId: 'r-open',
      payload: {},
    });
    expect(opened.ok).toBe(true);
    expect(actor.getState().status).toBe('pre_class');
    expect(actor.getState().activeBlockId).toBe('pre1');

    const preSubmitAllowed = actor.applyCommand(student, {
      type: 'student.submit_quiz',
      requestId: 'r-pre-submit-2',
      clientMutationId: 'mut-pre-2',
      payload: { blockId: 'pre1', answers: { q1: 1 } },
    });
    expect(preSubmitAllowed.ok).toBe(true);
    const inClassBlockInPreClass = actor.applyCommand(student, {
      type: 'student.submit_quiz',
      requestId: 'r-pre-wrong-phase',
      clientMutationId: 'mut-pre-3',
      payload: { blockId: 'b1', answers: { q1: 0 } },
    });
    expect(inClassBlockInPreClass.ok).toBe(false);

    const started = actor.applyCommand(lead, {
      type: 'control.start_session',
      requestId: 'r-start',
      payload: {},
    });
    expect(started.ok).toBe(true);
    expect(actor.getState().status).toBe('live');
    expect(actor.getState().activeBlockId).toBe('b1');

    const ended = actor.applyCommand(lead, {
      type: 'control.end_session',
      requestId: 'r-end',
      payload: {},
    });
    expect(ended.ok).toBe(true);
    const replayGoto = actor.applyCommand(lead, {
      type: 'control.goto_block',
      requestId: 'r-post-goto',
      payload: { blockId: 'b2' },
    });
    expect(replayGoto.ok).toBe(true);
    expect(actor.getState().status).toBe('ended');
    expect(actor.getState().activeBlockId).toBe('b2');

    for (const command of [
      { type: 'student.submit_quiz' as const, requestId: 'r-post-submit', clientMutationId: 'mut-post', payload: { blockId: 'b1', answers: { q1: 0 } } },
      { type: 'student.toggle_hand' as const, requestId: 'r-post-hand', payload: { raised: true } },
      { type: 'control.goto_block' as const, requestId: 'r-post-student-goto', payload: { blockId: 'b1' } },
    ]) {
      const result = actor.applyCommand(student, command);
      expect(result.ok).toBe(false);
    }
  });

});

describe('M7A 發言權指令與投影', () => {
  function buildActor() {
    const state = makeFixtureState();
    state.participants.co1 = {
      ...state.participants.stu1!,
      participantId: 'co1',
      displayName: '協同教師',
      anonAlias: 'T-02',
      role: 'co_teacher',
    };
    state.participants.stu1!.speakingAllowed = false;
    state.participants.stu1!.speakingRequested = false;
    return { state, actor: new RoomActor(state) };
  }

  it('lead 與 co_teacher 可授權發言，學生不可', () => {
    const { state, actor } = buildActor();
    const lead = state.participants.lead1!;
    const co = state.participants.co1!;
    const student = state.participants.stu1!;

    const granted = actor.applyCommand(lead, {
      type: 'control.set_speaking',
      requestId: 'r-speak-1',
      payload: { participantId: 'stu1', allowed: true },
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) throw new Error('預期成功');
    expect(granted.event?.verb).toBe('set_speaking');
    expect(actor.getState().participants.stu1?.speakingAllowed).toBe(true);

    const deniedByStudent = actor.applyCommand(student, {
      type: 'control.set_speaking',
      requestId: 'r-speak-2',
      payload: { participantId: 'stu1', allowed: false },
    });
    expect(deniedByStudent.ok).toBe(false);

    const coRevoke = actor.applyCommand(co, {
      type: 'control.set_speaking',
      requestId: 'r-speak-3',
      payload: { participantId: 'stu1', allowed: false },
    });
    expect(coRevoke.ok).toBe(true);
    expect(actor.getState().participants.stu1?.speakingAllowed).toBe(false);
  });

  it('學生可提出發言請求、重複為 no-op、教師不可提出', () => {
    const { state, actor } = buildActor();
    const lead = state.participants.lead1!;
    const student = state.participants.stu1!;

    const requested = actor.applyCommand(student, {
      type: 'student.request_speaking',
      requestId: 'r-req-1',
      payload: {},
    });
    expect(requested.ok).toBe(true);
    if (!requested.ok) throw new Error('預期成功');
    expect(requested.event?.verb).toBe('request_speaking');
    expect(actor.getState().participants.stu1?.speakingRequested).toBe(true);
    const version = actor.getState().version;

    const repeated = actor.applyCommand(student, {
      type: 'student.request_speaking',
      requestId: 'r-req-2',
      payload: {},
    });
    expect(repeated.ok).toBe(true);
    expect(repeated.ok && repeated.version).toBe(version);

    const teacherRequest = actor.applyCommand(lead, {
      type: 'student.request_speaking',
      requestId: 'r-req-3',
      payload: {},
    });
    expect(teacherRequest.ok).toBe(false);

    const grant = actor.applyCommand(lead, {
      type: 'control.set_speaking',
      requestId: 'r-grant',
      payload: { participantId: 'stu1', allowed: true },
    });
    expect(grant.ok).toBe(true);
    expect(actor.getState().participants.stu1?.speakingRequested).toBe(false);
    expect(actor.getState().participants.stu1?.speakingAllowed).toBe(true);
  });

  it('投影把發言狀態帶給教師與本人', () => {
    const { state, actor } = buildActor();
    const lead = state.participants.lead1!;
    const student = state.participants.stu1!;
    actor.applyCommand(student, {
      type: 'student.request_speaking',
      requestId: 'r-req-proj',
      payload: {},
    });

    const teacherView = projectStateForRole(actor.getState(), lead);
    const teacherSees = teacherView.participants.find((row) => row.participantId === 'stu1');
    expect(teacherSees?.speakingRequested).toBe(true);
    expect(teacherSees?.speakingAllowed).toBe(false);

    const studentView = ProjectedRoomStateSchema.parse(
      projectStateForRole(actor.getState(), student),
    );
    expect(studentView.participants[0]?.speakingRequested).toBe(true);
    expect(studentView.participants[0]?.speakingAllowed).toBe(false);
  });

  it('教師可以停止投影（blank），切換積木後會恢復投影', () => {
    const { state, actor } = buildActor();
    const lead = state.participants.lead1!;

    const stop = actor.applyCommand(lead, {
      type: 'control.set_view',
      requestId: 'r-view-blank',
      payload: { view: 'blank' },
    });
    expect(stop.ok).toBe(true);
    if (!stop.ok) throw new Error('預期成功');
    expect(stop.event?.verb).toBe('set_view');
    expect(actor.getState().projectorView).toBe('blank');
    const projectorView = projectStateForRole(actor.getState(), state.participants.proj1!);
    expect(projectorView.projectorView).toBe('blank');
    expect(ProjectedRoomStateSchema.parse(projectorView).projectorView).toBe('blank');

    const resume = actor.applyCommand(lead, {
      type: 'control.goto_block',
      requestId: 'r-goto-after-blank',
      payload: { blockId: 'b2' },
    });
    expect(resume.ok).toBe(true);
    expect(actor.getState().projectorView).toBe('block');
    expect(actor.getState().activeBlockId).toBe('b2');
  });

  it('停止投影後可以直接用 block 恢復投影', () => {
    const { state, actor } = buildActor();
    const lead = state.participants.lead1!;
    actor.applyCommand(lead, {
      type: 'control.set_view',
      requestId: 'r-view-blank-2',
      payload: { view: 'blank' },
    });
    const resume = actor.applyCommand(lead, {
      type: 'control.set_view',
      requestId: 'r-view-block-2',
      payload: { view: 'block' },
    });
    expect(resume.ok).toBe(true);
    expect(actor.getState().projectorView).toBe('block');
  });

  it('套用 REST 發言權外部訊號會更新版本與學生投影', () => {
    const { state, actor } = buildActor();
    const student = state.participants.stu1!;
    const result = actor.applyExternalSpeaking(student.participantId, true);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.version).toBeGreaterThan(1);
      expect(result.event?.verb).toBe('set_speaking');
    }
    const studentView = ProjectedRoomStateSchema.parse(
      projectStateForRole(actor.getState(), student),
    );
    expect(studentView.participants[0]?.speakingAllowed).toBe(true);
  });
});
