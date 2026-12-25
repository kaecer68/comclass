import { describe, expect, it } from 'vitest';
import { RoomActor } from '../room-actor.js';
import type { InternalRoomState } from '@comclass/contracts';

function makeState(status: InternalRoomState['status']): InternalRoomState {
  return {
    sessionId: '0193f000-0000-7000-8000-000000000010',
    orgId: '0193f000-0000-7000-8000-000000000101',
    status,
    deliveryMode: 'online',
    auditPolicy: 'code_required',
    version: 3,
    activeBlockId: '',
    blocks: [
      {
        id: 'pre1',
        type: 'quiz',
        phase: 'pre_class',
        order: 0,
        title: '課前診斷',
        curriculumCodes: [],
        payload: { showResultAfterSubmit: true, questions: [] },
      },
      {
        id: 'in1',
        type: 'presentation',
        phase: 'in_class',
        order: 1,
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

describe('RoomActor.applyExternalStatus', () => {
  it('applies REST status change with phase-correct activeBlockId', () => {
    const actor = new RoomActor(makeState('scheduled'));
    const result = actor.applyExternalStatus('pre_class');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event?.verb).toBe('session_status_changed');
    expect(result.event?.payload).toEqual({ status: 'pre_class', blockId: 'pre1' });
    expect(result.state?.status).toBe('pre_class');
    expect(result.state?.activeBlockId).toBe('pre1');
    expect(result.state?.version).toBe(4);
  });

  it('moves to live with the first in_class block', () => {
    const actor = new RoomActor(makeState('pre_class'));
    const result = actor.applyExternalStatus('live');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state?.status).toBe('live');
    expect(result.state?.activeBlockId).toBe('in1');
    expect(result.event?.payload).toEqual({ status: 'live', blockId: 'in1' });
  });

  it('keeps the in_class active block when resuming from paused', () => {
    const state = makeState('paused');
    state.activeBlockId = 'in1';
    const actor = new RoomActor(state);
    const result = actor.applyExternalStatus('live');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state?.activeBlockId).toBe('in1');
    // blockId 未變更時不寫入 payload
    expect(result.event?.payload).toEqual({ status: 'live' });
  });

  it('is a no-op when the target status equals current status', () => {
    const actor = new RoomActor(makeState('live'));
    const result = actor.applyExternalStatus('live');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event).toBeUndefined();
    expect(result.state?.version).toBe(3);
  });

  it('refuses to resurrect an ended session', () => {
    const actor = new RoomActor(makeState('ended'));
    const result = actor.applyExternalStatus('live');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errorCode).toBe('CONFLICT');
    // 狀態不可被外部訊號污染
    expect(actor.getState().status).toBe('ended');
    expect(actor.getState().version).toBe(3);
  });
});
