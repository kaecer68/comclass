import { describe, expect, it } from 'vitest';
import { RoomActor } from '../room-actor.js';
import { projectStateForRole } from '../projection.js';
import type { FieldAsset, InternalParticipant, InternalRoomState } from '@comclass/contracts';

function makeState(status: InternalRoomState['status'] = 'live'): InternalRoomState {
  return {
    sessionId: '0193f000-0000-7000-8000-000000000010',
    orgId: '0193f000-0000-7000-8000-000000000101',
    status,
    deliveryMode: 'online',
    auditPolicy: 'code_required',
    version: 1,
    activeBlockId: 'b1',
    blocks: [
      {
        id: 'b1',
        type: 'presentation',
        phase: 'in_class',
        order: 0,
        title: '講述',
        curriculumCodes: [],
        payload: { slides: [], speakerNotes: '' },
      },
    ],
    screenLocked: false,
    projectorAnonymous: true,
    projectorView: 'block',
    spotlightSubmissionId: null,
    timer: null,
    pairingCode: '123456',
    joinCode: 'ABC234',
    observerCount: 0,
    participants: {},
    submissionsByBlock: {},
    seenMutationIds: {},
    fieldTask: null,
    fieldAssets: [],
  };
}

function viewer(role: InternalParticipant['role'], id = 'v1'): InternalParticipant {
  return {
    participantId: id,
    userId: null,
    displayName: '節點',
    anonAlias: 'S-01',
    role,
    inPhysicalRoom: true,
    connected: true,
    handRaised: false,
    speakingAllowed: false,
    speakingRequested: false,
    lastSeenAtMs: 0,
  };
}

const leadViewer = (): InternalParticipant => ({ ...viewer('lead'), participantId: 'lead1' });

function cmd(text: string) {
  return {
    requestId: 'r1',
    type: 'control.assign_task' as const,
    payload: { text },
  };
}

describe('M4 field task and waterfall projection', () => {
  it('lead assigns and clears field task; non-lead is rejected', () => {
    const actor = new RoomActor(makeState());
    const result = actor.planCommand(leadViewer(), cmd('拍下水生植物'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event?.verb).toBe('assign_task');
    const state = result.state!;
    expect(state.fieldTask?.text).toBe('拍下水生植物');
    expect(state.fieldTask?.id).toBeTruthy();

    const denied = actor.planCommand(viewer('student'), cmd('hack'));
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.errorCode).toBe('FORBIDDEN');

    const cleared = actor.planCommand(leadViewer(), { requestId: 'r2', type: 'control.clear_task' });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) expect(cleared.state!.fieldTask).toBeNull();
  });

  it('external field asset appends to waterfall; ended room rejects', () => {
    const asset: FieldAsset = {
      assetId: 'a1',
      atMs: 100,
      caption: '溪流',
      lat: 25.033,
      lng: 121.565,
    };
    const actor = new RoomActor(makeState());
    const ok = actor.applyExternalFieldAsset(asset);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.state!.fieldAssets[0]?.assetId).toBe('a1');

    const endedActor = new RoomActor(makeState('ended'));
    const rejected = endedActor.applyExternalFieldAsset(asset);
    expect(rejected.ok).toBe(false);
  });

  it('projection exposes task to lead/field/projector and assets to lead/projector only', () => {
    const actor = new RoomActor(makeState());
    const withTask = actor.planCommand(leadViewer(), cmd('觀察雲層'));
    const state = withTask.ok ? withTask.state! : makeState();
    state.fieldAssets = [
      { assetId: 'a1', atMs: 1, caption: null, lat: null, lng: null },
    ];

    const leadView = projectStateForRole(state, viewer('lead'));
    expect(leadView.fieldTask?.text).toBe('觀察雲層');
    expect(leadView.fieldAssets).toHaveLength(1);

    const fieldView = projectStateForRole(state, viewer('field'));
    expect(fieldView.fieldTask?.text).toBe('觀察雲層');
    expect(fieldView.fieldAssets).toBeUndefined();

    const projectorView = projectStateForRole(state, viewer('projector'));
    expect(projectorView.fieldTask?.text).toBe('觀察雲層');
    expect(projectorView.fieldAssets).toHaveLength(1);

    // 學生端 0 任務卡 0 素材曝光
    const studentView = projectStateForRole(state, viewer('student'));
    expect(studentView.fieldTask).toBeUndefined();
    expect(studentView.fieldAssets).toBeUndefined();

    const observerView = projectStateForRole(state, viewer('observer'));
    expect(observerView.fieldTask).toBeUndefined();
    expect(observerView.fieldAssets).toBeUndefined();
  });
});
