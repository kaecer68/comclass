import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { SignJWT } from 'jose';
import { ProjectedRoomStateSchema, type InternalRoomState } from '@comclass/contracts';
import { projectStateForRole } from '../projection.js';
import { RoomActor } from '../room-actor.js';
import { buildRealtimeApp, InMemoryEventBus } from '../ws-gateway.js';

function makeState(): InternalRoomState {
  const now = Date.now();
  return {
    sessionId: '0193f000-0000-7000-8000-000000000099',
    orgId: '0193f000-0000-7000-8000-000000000101',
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
        title: '博物館化石觀察',
        curriculumCodes: [],
        payload: { slides: [{ title: '暴龍化石', markdown: '觀察' }] },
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
        displayName: '林老師',
        anonAlias: 'T-01',
        role: 'lead',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: now,
      },
      co1: {
        participantId: 'co1',
        userId: 'u-co',
        displayName: '協同老師',
        anonAlias: 'T-02',
        role: 'co_teacher',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: now,
      },
      stu1: {
        participantId: 'stu1',
        userId: null,
        displayName: '王小明',
        anonAlias: 'S-01',
        role: 'student',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: now,
      },
      proj1: {
        participantId: 'proj1',
        userId: null,
        displayName: '教室大屏',
        anonAlias: 'P-01',
        role: 'projector',
        inPhysicalRoom: true,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: now,
      },
      obs1: {
        participantId: 'obs1',
        userId: 'u-obs',
        displayName: '觀課主任',
        anonAlias: 'O-01',
        role: 'observer',
        inPhysicalRoom: false,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: now,
      },
      guest1: {
        participantId: 'guest1',
        userId: null,
        displayName: '科博館解說員',
        anonAlias: 'F-01',
        role: 'field',
        inPhysicalRoom: false,
        connected: true,
        handRaised: false,
        speakingAllowed: false,
        speakingRequested: false,
        lastSeenAtMs: now,
      },
    },
    submissionsByBlock: {},
    seenMutationIds: {},
    fieldTask: null,
    fieldAssets: [],
    fieldGuests: [
      {
        guestId: 'guest1',
        guestLabel: '科博館解說員',
        livekitIdentity: 'field-guest-guest1',
        status: 'waiting_preview',
        expiresAtMs: now + 30 * 60 * 1000,
        approvedAtMs: null,
        createdAtMs: now,
      },
    ],
  };
}

describe('P0-1 外景訪客投影（候診審核制）', () => {
  it('waiting_preview 僅 lead 可見，projector／student／observer／co_teacher 0 洩漏', () => {
    const state = makeState();
    const leadView = projectStateForRole(state, state.participants.lead1!);
    expect(leadView.fieldGuest?.waiting).toHaveLength(1);
    expect(leadView.fieldGuest?.waiting?.[0]?.guestLabel).toBe('科博館解說員');
    expect(leadView.fieldGuest?.approved).toBeNull();
    expect(ProjectedRoomStateSchema.parse(leadView).fieldGuest?.waiting?.[0]?.guestId).toBe('guest1');

    for (const viewerId of ['proj1', 'stu1', 'obs1', 'co1']) {
      const view = projectStateForRole(state, state.participants[viewerId]!);
      const serialized = JSON.stringify(view);
      expect(serialized, viewerId).not.toContain('科博館解說員');
      expect(serialized, viewerId).not.toContain('guest1');
      expect(serialized, viewerId).not.toContain('field-guest-guest1');
      expect(view.fieldGuest, viewerId).toBeUndefined();
      expect(view.participants.some((p) => p.participantId === 'guest1')).toBe(false);
      expect(() => ProjectedRoomStateSchema.parse(view)).not.toThrow();
    }
  });

  it('approved_on_stage 時 projector 取得推流識別，其他角色僅見匿名核准摘要', () => {
    const state = makeState();
    state.fieldGuests![0]!.status = 'approved_on_stage';
    state.fieldGuests![0]!.approvedAtMs = Date.now();
    state.projectorView = 'field_live';

    const projector = projectStateForRole(state, state.participants.proj1!);
    expect(projector.projectorView).toBe('field_live');
    expect(projector.fieldGuest?.approved?.status).toBe('approved_on_stage');
    expect(projector.fieldGuest?.approved?.guestLabel).toBe('科博館解說員');
    expect(projector.fieldGuest?.approved?.livekitIdentity).toBe('field-guest-guest1');
    expect(projector.fieldGuest?.waiting).toBeUndefined();

    for (const viewerId of ['stu1', 'obs1', 'co1']) {
      const view = projectStateForRole(state, state.participants[viewerId]!);
      expect(view.fieldGuest?.approved?.guestLabel).toBe('科博館解說員');
      expect(view.fieldGuest?.approved?.status).toBe('approved_on_stage');
      expect(view.fieldGuest?.approved?.livekitIdentity).toBeUndefined();
      expect(view.fieldGuest?.approved?.guestId).toBeUndefined();
      expect(view.fieldGuest?.waiting).toBeUndefined();
      expect(JSON.stringify(view)).not.toContain('field-guest-guest1');
    }

    const lead = projectStateForRole(state, state.participants.lead1!);
    expect(lead.fieldGuest?.approved?.guestId).toBe('guest1');
    expect(lead.fieldGuest?.approved?.livekitIdentity).toBe('field-guest-guest1');
    expect(() => ProjectedRoomStateSchema.parse(projector)).not.toThrow();
  });

  it('外景訪客本人可見自己的候診／核准狀態，但看不到其他候診清單', () => {
    const state = makeState();
    const waitingSelf = projectStateForRole(state, state.participants.guest1!);
    expect(waitingSelf.fieldGuest?.selfStatus).toBe('waiting_preview');
    expect(waitingSelf.fieldGuest?.waiting).toBeUndefined();
    expect(waitingSelf.fieldTask).toBeNull();

    state.fieldGuests![0]!.status = 'approved_on_stage';
    const approvedSelf = projectStateForRole(state, state.participants.guest1!);
    expect(approvedSelf.fieldGuest?.selfStatus).toBe('approved_on_stage');
    expect(approvedSelf.fieldGuest?.approved?.guestLabel).toBe('科博館解說員');
  });
});

describe('P0-1 RoomActor 外部訊號：核准切大屏、切斷立即回 block', () => {
  it('核准進入 approved_on_stage 並切到 field_live，切斷後移除並回到 block', () => {
    const state = makeState();
    const actor = new RoomActor(state);
    const approved = actor.applyExternalFieldGuest({
      guestId: 'guest1',
      guestLabel: '科博館解說員',
      livekitIdentity: 'field-guest-guest1',
      status: 'approved_on_stage',
      expiresAtMs: Date.now() + 30 * 60 * 1000,
    });
    expect(approved.ok).toBe(true);
    if (approved.ok && approved.state) actor.replaceState(approved.state);
    expect(actor.getState().projectorView).toBe('field_live');
    expect(actor.getState().fieldGuests?.[0]?.status).toBe('approved_on_stage');
    const projectorView = projectStateForRole(actor.getState(), state.participants.proj1!);
    expect(projectorView.projectorView).toBe('field_live');
    expect(projectorView.fieldGuest?.approved?.livekitIdentity).toBe('field-guest-guest1');

    const disconnected = actor.applyExternalFieldGuest({
      guestId: 'guest1',
      guestLabel: '科博館解說員',
      livekitIdentity: 'field-guest-guest1',
      status: 'disconnected',
    });
    expect(disconnected.ok).toBe(true);
    if (disconnected.ok && disconnected.state) actor.replaceState(disconnected.state);
    expect(actor.getState().projectorView).toBe('block');
    expect(actor.getState().fieldGuests?.[0]?.status).toBe('disconnected');
    const afterCut = projectStateForRole(actor.getState(), state.participants.proj1!);
    expect(afterCut.projectorView).toBe('block');
    expect(afterCut.fieldGuest).toBeUndefined();
  });

  it('移除等候中的其他訪客不會讓大屏切回簡報；僅移除目前直播者才切回 block', () => {
    const state = makeState();
    state.fieldGuests![0]!.status = 'approved_on_stage';
    state.fieldGuests!.push({
      guestId: 'guest2',
      guestLabel: '戶外講師',
      livekitIdentity: 'field-guest-guest2',
      status: 'waiting_preview',
      expiresAtMs: Date.now() + 30 * 60 * 1000,
      approvedAtMs: null,
      createdAtMs: Date.now(),
    });
    state.projectorView = 'field_live';
    const actor = new RoomActor(state);
    const removeWaiting = actor.applyExternalFieldGuest({
      guestId: 'guest2',
      guestLabel: '戶外講師',
      livekitIdentity: 'field-guest-guest2',
      status: 'disconnected',
    });
    expect(removeWaiting.ok).toBe(true);
    if (removeWaiting.ok && removeWaiting.state) actor.replaceState(removeWaiting.state);
    expect(actor.getState().projectorView).toBe('field_live');
    expect(actor.getState().fieldGuests?.find((g) => g.guestId === 'guest1')?.status).toBe(
      'approved_on_stage',
    );
    expect(actor.getState().fieldGuests?.find((g) => g.guestId === 'guest2')?.status).toBe(
      'disconnected',
    );

    const removeApproved = actor.applyExternalFieldGuest({
      guestId: 'guest1',
      guestLabel: '科博館解說員',
      livekitIdentity: 'field-guest-guest1',
      status: 'disconnected',
    });
    expect(removeApproved.ok).toBe(true);
    if (removeApproved.ok && removeApproved.state) actor.replaceState(removeApproved.state);
    expect(actor.getState().projectorView).toBe('block');
  });

  it('下課不強制中斷已連線外景訪客狀態（讓其自然收尾）', () => {
    const state = makeState();
    state.fieldGuests![0]!.status = 'approved_on_stage';
    state.projectorView = 'field_live';
    const actor = new RoomActor(state);
    const ended = actor.applyExternalStatus('ended');
    expect(ended.ok).toBe(true);
    if (ended.ok && ended.state) actor.replaceState(ended.state);
    expect(actor.getState().status).toBe('ended');
    expect(actor.getState().fieldGuests?.[0]?.status).toBe('approved_on_stage');
    expect(actor.getState().projectorView).toBe('field_live');
  });
});


describe('P0-1 WebSocket：已切斷或逾時的外景訪客不得再連入或發送事件', () => {
  const SECRET = 'test-secret-must-be-at-least-32-chars!!';

  async function signFieldToken(participantId: string) {
    return new SignJWT({
      sub: `field-guest-${participantId}`,
      orgId: 'org-1',
      sessionId: 's1',
      participantId,
      nodeRole: 'field',
      displayName: '外景訪客',
      anonAlias: 'F-01',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('30m')
      .sign(new TextEncoder().encode(SECRET));
  }

  it('連線時即拒絕已切斷與已逾時的外景訪客（4403）', async () => {
    const now = Date.now();
    const base = makeState();
    const state: InternalRoomState = {
      ...base,
      sessionId: 's1',
      orgId: 'org-1',
      participants: {
        guestDisconnected: {
          participantId: 'guestDisconnected',
          userId: null,
          displayName: '已切斷訪客',
          anonAlias: 'F-01',
          role: 'field',
          inPhysicalRoom: false,
          connected: false,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          lastSeenAtMs: now,
        },
        guestExpired: {
          participantId: 'guestExpired',
          userId: null,
          displayName: '逾時訪客',
          anonAlias: 'F-02',
          role: 'field',
          inPhysicalRoom: false,
          connected: false,
          handRaised: false,
          speakingAllowed: false,
          speakingRequested: false,
          lastSeenAtMs: now,
        },
      },
      fieldGuests: [
        {
          guestId: 'guestDisconnected',
          guestLabel: '已切斷訪客',
          livekitIdentity: 'field-guest-guestDisconnected',
          status: 'disconnected',
          expiresAtMs: now + 60_000,
          approvedAtMs: null,
          createdAtMs: now,
        },
        {
          guestId: 'guestExpired',
          guestLabel: '逾時訪客',
          livekitIdentity: 'field-guest-guestExpired',
          status: 'waiting_preview',
          expiresAtMs: now - 1_000,
          approvedAtMs: null,
          createdAtMs: now,
        },
      ],
    };
    const app = buildRealtimeApp({
      jwtSecret: SECRET,
      eventBus: new InMemoryEventBus(),
      loadInitialSession: async () => state,
      persistEvent: async () => {},
      authorizeWhiteboardDocument: async () => null,
    });
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    try {
      const wsBase = address.replace('http://', 'ws://');
      for (const participantId of ['guestDisconnected', 'guestExpired']) {
        const token = await signFieldToken(participantId);
        const socket = new WebSocket(`${wsBase}/ws/sessions/s1?token=${token}`);
        const closeCode = await new Promise<number>((resolve, reject) => {
          socket.once('close', (code) => resolve(code));
          socket.once('error', reject);
        });
        expect(closeCode, participantId).toBe(4403);
      }
    } finally {
      await app.close();
    }
  });
});
