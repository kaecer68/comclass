import { describe, expect, it } from 'vitest';
import type { InternalRoomState, WsClientCommand } from '@comclass/contracts';
import { projectStateForRole } from '../projection.js';
import { RoomActor } from '../room-actor.js';

const ORG_A = '0193f000-0000-7000-8000-0000000000a1';
const ORG_B = '0193f000-0000-7000-8000-0000000000b1';
const G1 = '0193f000-0000-7000-8000-0000000000c1';
const G2 = '0193f000-0000-7000-8000-0000000000c2';

function makeBridgeState(): InternalRoomState {
  return {
    sessionId: '0193f000-0000-7000-8000-000000000010',
    orgId: ORG_A,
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
        title: '翻轉共學',
        curriculumCodes: [],
        payload: { slides: [{ title: '開場', markdown: '一起觀察水循環' }] },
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
        participantId: 'lead1',
        userId: 'u-lead',
        displayName: '林怡君老師',
        anonAlias: 'T-01',
        role: 'lead',
        classGroupId: G1,
        memberOrgId: ORG_A,
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
      co1: {
        participantId: 'co1',
        userId: 'u-co',
        displayName: '陳志明老師',
        anonAlias: 'T-02',
        role: 'co_teacher',
        classGroupId: G2,
        memberOrgId: ORG_B,
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
      stuA: {
        participantId: 'stuA',
        userId: null,
        displayName: '李小花',
        anonAlias: 'S-02',
        role: 'student',
        classGroupId: G1,
        memberOrgId: ORG_A,
        inPhysicalRoom: true,
        connected: true,
        handRaised: true,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: 0,
      },
      stuB: {
        participantId: 'stuB',
        userId: null,
        displayName: '王小明',
        anonAlias: '#H08',
        role: 'student',
        classGroupId: G2,
        memberOrgId: ORG_B,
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
        displayName: '教室大屏',
        anonAlias: 'P-01',
        role: 'projector',
        classGroupId: G1,
        memberOrgId: ORG_A,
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
    submissionsByBlock: {},
    seenMutationIds: {},
    fieldTask: null,
    fieldAssets: [],
    classGroups: [
      {
        classGroupId: G1,
        memberOrgId: ORG_A,
        classLabel: '台北本校 高一甲',
        scope: 'same_school',
        isCurrentLead: true,
        isOriginHost: true,
        micActive: false,
        speakRequested: false,
        localPracticePaused: false,
        studentsLocked: false,
        connectedCount: 2,
      },
      {
        classGroupId: G2,
        memberOrgId: ORG_B,
        classLabel: '花蓮鳳林高中 一年忠班',
        scope: 'cross_school',
        isCurrentLead: false,
        isOriginHost: false,
        micActive: false,
        speakRequested: false,
        localPracticePaused: false,
        studentsLocked: false,
        connectedCount: 2,
      },
    ],
    leadClassGroupId: G1,
    activeSpeakerClassGroupId: null,
    projectedGroupWork: null,
    groupProgressGrid: [],
    whispers: [
      {
        whisperId: 'w-1',
        senderLabel: '陳志明老師',
        senderClassGroupId: G2,
        message: '第 4 組電極校正有疑問，我先處理。',
        isQuickAlert: false,
        createdAtMs: 1000,
      },
    ],
    forwardedHands: [],
  };
}

function cmd(type: string, payload?: unknown): WsClientCommand {
  return { type, requestId: `r-${type}`, payload } as WsClientCommand;
}

describe('M8.5-C projection：role × memberOrgId 雙維匿名與耳語零外洩', () => {
  it('teachers see same-school real names and cross-school anonymous labels', () => {
    const state = makeBridgeState();
    const lead = projectStateForRole(state, state.participants.lead1!);
    const leadJson = JSON.stringify(lead);
    expect(leadJson).toContain('李小花');
    expect(leadJson).not.toContain('王小明');
    expect(lead.participants.find((p) => p.participantId === 'stuB')?.displayName).toContain('#H08');
    expect(lead.whispers?.length).toBe(1);
    expect(lead.bridgeActive).toBe(true);

    const co = projectStateForRole(state, state.participants.co1!);
    const coJson = JSON.stringify(co);
    expect(coJson).toContain('王小明');
    expect(coJson).not.toContain('李小花');
    expect(co.participants.find((p) => p.participantId === 'stuA')?.displayName).toContain('S-02');
  });

  it('omits whispers and real names from projector, student, observer and field views', () => {
    const state = makeBridgeState();
    for (const viewerId of ['proj1', 'stuA', 'obs1'] as const) {
      const view = projectStateForRole(state, state.participants[viewerId]!);
      const json = JSON.stringify(view);
      expect(json).not.toContain('私密');
      expect(view.whispers).toBeUndefined();
      expect(json).not.toContain('王小明');
      expect(json).not.toContain('李小花');
    }
    const projector = projectStateForRole(state, state.participants.proj1!);
    expect(projector.participants.every((p) => p.displayName === p.anonAlias)).toBe(true);
  });
});

describe('M8.5-C RoomActor：班班相聯指令與防嘯叫排他鎖', () => {
  it('handoff/reclaim maintains exactly one current lead', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const lead = state.participants.lead1!;
    const handoff = actor.applyCommand(lead, cmd('bridge.handoff_lead', { classGroupId: G2 }));
    expect(handoff.ok).toBe(true);
    expect(actor.getState().leadClassGroupId).toBe(G2);
    expect(actor.getState().classGroups?.filter((g) => g.isCurrentLead).map((g) => g.classGroupId)).toEqual([G2]);
    const reclaim = actor.applyCommand(lead, cmd('bridge.reclaim_lead', {}));
    expect(reclaim.ok).toBe(true);
    expect(actor.getState().leadClassGroupId).toBe(G1);
    expect(actor.getState().classGroups?.filter((g) => g.isCurrentLead).map((g) => g.classGroupId)).toEqual([G1]);
    const denied = actor.applyCommand(state.participants.co1!, cmd('bridge.handoff_lead', { classGroupId: G1 }));
    expect(denied.ok).toBe(false);
  });

  it('grant_speak enforces exclusive mic lock across classes and keeps mic/screen fields', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const lead = state.participants.lead1!;
    const grantB = actor.applyCommand(
      lead,
      cmd('bridge.grant_speak', { classGroupId: G2, allowed: true }),
    );
    expect(grantB.ok).toBe(true);
    expect(actor.getState().activeSpeakerClassGroupId).toBe(G2);
    expect(actor.getState().classGroups?.map((g) => [g.classGroupId, g.micActive])).toEqual([
      [G1, false],
      [G2, true],
    ]);
    const grantA = actor.applyCommand(
      lead,
      cmd('bridge.grant_speak', { classGroupId: G1, allowed: true }),
    );
    expect(grantA.ok).toBe(true);
    expect(actor.getState().activeSpeakerClassGroupId).toBe(G1);
    expect(actor.getState().classGroups?.map((g) => [g.classGroupId, g.micActive])).toEqual([
      [G1, true],
      [G2, false],
    ]);
  });

  it('co-teacher two-stage request/cancel and confirmed emergency interrupt audit marker', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const co = state.participants.co1!;
    expect(actor.applyCommand(co, cmd('bridge.request_speak', {})).ok).toBe(true);
    expect(actor.getState().classGroups?.find((g) => g.classGroupId === G2)?.speakRequested).toBe(true);
    expect(actor.applyCommand(co, cmd('bridge.cancel_speak', {})).ok).toBe(true);
    expect(actor.getState().classGroups?.find((g) => g.classGroupId === G2)?.speakRequested).toBe(false);

    const unconfirmed = actor.applyCommand(co, cmd('bridge.emergency_interrupt', { classGroupId: G2 }));
    expect(unconfirmed.ok).toBe(false);
    const confirmed = actor.applyCommand(
      co,
      cmd('bridge.emergency_interrupt', { classGroupId: G2, confirmed: true, reason: '緊急確認' }),
    );
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) {
      expect(confirmed.event?.verb).toBe('bridge.emergency_interrupt');
      expect(confirmed.event?.payload.emergency).toBe(true);
    }
    expect(actor.getState().activeSpeakerClassGroupId).toBe(G2);
  });

  it('local practice and class lock are scoped to own class for co-teacher', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const co = state.participants.co1!;
    expect(actor.applyCommand(co, cmd('bridge.toggle_local_practice', { paused: true })).ok).toBe(true);
    expect(actor.getState().classGroups?.find((g) => g.classGroupId === G2)?.localPracticePaused).toBe(true);
    expect(actor.getState().classGroups?.find((g) => g.classGroupId === G1)?.localPracticePaused).toBe(false);
    const forbidden = actor.applyCommand(
      co,
      cmd('bridge.toggle_local_practice', { classGroupId: G1, paused: true }),
    );
    expect(forbidden.ok).toBe(false);
    expect(actor.applyCommand(co, cmd('bridge.set_class_lock', { locked: true })).ok).toBe(true);
    expect(actor.getState().classGroups?.find((g) => g.classGroupId === G2)?.studentsLocked).toBe(true);
    expect(actor.getState().classGroups?.find((g) => g.classGroupId === G1)?.studentsLocked).toBe(false);
  });

  it('projects cross-school group work anonymously and clears projection', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const lead = state.participants.lead1!;
    const result = actor.applyCommand(
      lead,
      cmd('bridge.project_group_work', {
        groupId: 'grp-wang',
        classGroupId: G2,
        displayLabel: '花蓮鳳林 王小明組',
        progressPct: 88,
        summary: '溪流礫石跌水溶氧變化',
      }),
    );
    expect(result.ok).toBe(true);
    const card = actor.getState().projectedGroupWork;
    expect(card?.displayLabel).toContain('匿名小組');
    expect(card?.displayLabel).not.toContain('王小明');
    const projector = projectStateForRole(actor.getState(), state.participants.proj1!);
    expect(projector.projectedGroupWork?.displayLabel).not.toContain('王小明');
    expect(actor.applyCommand(lead, cmd('bridge.clear_group_projection', {})).ok).toBe(true);
    expect(actor.getState().projectedGroupWork).toBeNull();
  });

  it('whispers reach teachers only and forwarded hands are anonymized', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const co = state.participants.co1!;
    const whisper = actor.applyCommand(
      co,
      cmd('bridge.send_whisper', { message: '第 2 組可待會分享', isQuickAlert: true }),
    );
    expect(whisper.ok).toBe(true);
    expect(actor.getState().whispers?.length).toBe(2);
    expect(projectStateForRole(actor.getState(), state.participants.lead1!).whispers?.length).toBe(2);
    expect(projectStateForRole(actor.getState(), state.participants.stuB!).whispers).toBeUndefined();
    const forward = actor.applyCommand(
      co,
      cmd('bridge.forward_hand', { participantId: 'stuB', action: 'forward', question: '電極歸零？' }),
    );
    expect(forward.ok).toBe(true);
    const hand = actor.getState().forwardedHands?.[0];
    expect(hand?.anonAlias).toBe('#H08');
    expect(hand?.displayLabel).not.toContain('王小明');
    const denied = actor.applyCommand(
      state.participants.stuB!,
      cmd('bridge.send_whisper', { message: '不該送出' }),
    );
    expect(denied.ok).toBe(false);
  });

  it('handoff transfers classroom controls to new lead and origin host can reclaim', () => {
    const state = makeBridgeState();
    const actor = new RoomActor(state);
    const lead = state.participants.lead1!;
    const co = state.participants.co1!;
    expect(actor.applyCommand(lead, cmd('bridge.handoff_lead', { classGroupId: G2 })).ok).toBe(true);
    expect(actor.applyCommand(lead, cmd('control.goto_block', { blockId: 'b1' })).ok).toBe(false);
    expect(actor.applyCommand(co, cmd('control.goto_block', { blockId: 'b1' })).ok).toBe(true);
    expect(
      actor.applyCommand(co, cmd('bridge.grant_speak', { classGroupId: G1, allowed: true })).ok,
    ).toBe(true);
    expect(
      actor.applyCommand(
        co,
        cmd('bridge.project_group_work', {
          groupId: 'grp-1',
          classGroupId: G1,
          displayLabel: '匿名小組',
          progressPct: 80,
          summary: '已投射',
        }),
      ).ok,
    ).toBe(true);
    expect(actor.applyCommand(co, cmd('bridge.clear_group_projection', {})).ok).toBe(true);
    expect(actor.applyCommand(lead, cmd('bridge.reclaim_lead', {})).ok).toBe(true);
    expect(actor.applyCommand(lead, cmd('control.goto_block', { blockId: 'b1' })).ok).toBe(true);
    expect(actor.applyCommand(co, cmd('control.goto_block', { blockId: 'b1' })).ok).toBe(false);
  });
});
