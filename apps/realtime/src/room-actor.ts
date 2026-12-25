import { randomUUID } from 'node:crypto';
import type {
  ApiErrorCode,
  BridgeClassGroup,
  FieldAsset,
  ForwardedHand,
  GroupWorkCard,
  InternalParticipant,
  InternalRoomState,
  ProjectedWhisper,
  SessionStatus,
  WsClientCommand,
} from '@comclass/contracts';

export interface RoomEvent {
  verb: string;
  objectType: string;
  objectId: string;
  payload: Record<string, unknown>;
}

export type CommandResult =
  | {
      ok: true;
      version: number;
      deduplicated?: boolean;
      event?: RoomEvent;
      state?: InternalRoomState;
    }
  | {
      ok: false;
      errorCode: ApiErrorCode;
      message: string;
    };

const TEACHER_ONLY: ReadonlySet<WsClientCommand['type']> = new Set([
  'control.goto_block',
  'control.set_lock',
  'control.set_anonymous',
  'control.set_timer',
  'control.open_pre_class',
  'control.start_session',
  'control.end_session',
  'control.assign_group',
  'control.assign_task',
  'control.clear_task',
  'control.set_view',
]);

export class RoomActor {
  private state: InternalRoomState;

  constructor(state: InternalRoomState) {
    this.state = state;
  }

  getState(): InternalRoomState {
    return this.state;
  }

  replaceState(state: InternalRoomState): void {
    this.state = state;
  }

  /**
   * 外景素材經 REST finalize 後由外部訊號送達；append 至瀑布流（上限 50 筆）。
   * 已結束的課堂不接受新素材。
   */
  applyExternalFieldAsset(asset: FieldAsset): CommandResult {
    const previous = this.state;
    const draft = structuredClone(previous);
    this.state = draft;
    try {
      if (draft.status === 'ended') {
        return { ok: false, errorCode: 'CONFLICT', message: '課堂已結束' };
      }
      draft.fieldAssets = [asset, ...draft.fieldAssets].slice(0, 50);
      draft.version += 1;
      return {
        ok: true,
        version: draft.version,
        state: draft,
        event: {
          verb: 'field.asset_sent',
          objectType: 'media_asset',
          objectId: asset.assetId,
          payload: { ...asset },
        },
      };
    } finally {
      this.state = previous;
    }
  }

  /**
   * P0-1：套用外景訪客候診／核准／切斷的外部訊號。
   * 核准時才切換大屏為 field_live；切斷時立即切回 block。
   */
  applyExternalFieldGuest(input: {
    guestId: string;
    guestLabel: string;
    livekitIdentity: string;
    status: 'waiting_preview' | 'approved_on_stage' | 'disconnected';
    expiresAtMs?: number;
  }): CommandResult {
    const previous = this.state;
    const draft = structuredClone(previous);
    this.state = draft;
    try {
      if (draft.status === 'ended' && input.status === 'approved_on_stage') {
        return { ok: false, errorCode: 'CONFLICT', message: '課堂已結束' };
      }
      if (!draft.fieldGuests) draft.fieldGuests = [];
      const existing = draft.fieldGuests.find((guest) => guest.guestId === input.guestId);
      const expiresAtMs =
        input.expiresAtMs ?? existing?.expiresAtMs ?? Date.now() + 30 * 60 * 1000;
      if (input.status === 'approved_on_stage') {
        for (const guest of draft.fieldGuests) {
          if (guest.guestId !== input.guestId && guest.status === 'approved_on_stage') {
            guest.status = 'disconnected';
          }
        }
        const next = {
          guestId: input.guestId,
          guestLabel: input.guestLabel,
          livekitIdentity: input.livekitIdentity,
          status: 'approved_on_stage' as const,
          expiresAtMs,
          approvedAtMs: Date.now(),
          createdAtMs: existing?.createdAtMs ?? Date.now(),
        };
        if (existing) Object.assign(existing, next);
        else draft.fieldGuests.push(next);
        draft.projectorView = 'field_live';
      } else if (input.status === 'waiting_preview') {
        const next = {
          guestId: input.guestId,
          guestLabel: input.guestLabel,
          livekitIdentity: input.livekitIdentity,
          status: 'waiting_preview' as const,
          expiresAtMs,
          approvedAtMs: null,
          createdAtMs: existing?.createdAtMs ?? Date.now(),
        };
        if (existing) Object.assign(existing, next);
        else draft.fieldGuests.push(next);
      } else {
        const wasApproved = existing?.status === 'approved_on_stage';
        if (existing) {
          existing.status = 'disconnected';
        } else {
          draft.fieldGuests.push({
            guestId: input.guestId,
            guestLabel: input.guestLabel,
            livekitIdentity: input.livekitIdentity,
            status: 'disconnected',
            expiresAtMs,
            approvedAtMs: null,
            createdAtMs: Date.now(),
          });
        }
        // 僅當被移除者正是大屏當前直播者時，才讓大屏切回簡報。
        if (wasApproved && draft.projectorView === 'field_live') {
          draft.projectorView = 'block';
        }
      }
      draft.version += 1;
      return {
        ok: true,
        version: draft.version,
        state: draft,
        event: {
          verb: 'field_guest_status_changed',
          objectType: 'field_guest',
          objectId: input.guestId,
          payload: { ...input, expiresAtMs },
        },
      };
    } finally {
      this.state = previous;
    }
  }

  /** 套用 REST 發言權變更的外部訊號。 */
  applyExternalSpeaking(participantId: string, allowed: boolean): CommandResult {
    const target = this.state.participants[participantId];
    if (!target || (target.role !== 'student' && target.role !== 'field')) {
      return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到可授權發言的學生' };
    }
    if (target.speakingAllowed === allowed && !(allowed && target.speakingRequested)) {
      return { ok: true, version: this.state.version, state: this.state };
    }
    target.speakingAllowed = allowed;
    if (allowed) target.speakingRequested = false;
    this.state.participants[target.participantId] = target;
    this.state.version += 1;
    return {
      ok: true,
      version: this.state.version,
      state: this.state,
      event: {
        verb: 'set_speaking',
        objectType: 'participant',
        objectId: target.participantId,
        payload: { participantId: target.participantId, allowed },
      },
    };
  }

  /**
   * 套用 REST PATCH /sessions/:id/status 的外部訊號。
   * 狀態機規則與 API 端點一致：ended 不可復活；live/pre_class 時校正 activeBlockId。
   * 目標狀態與現狀相同時為 no-op（不重複遞增 version）。
   */
  applyExternalStatus(status: SessionStatus): CommandResult {
    const previous = this.state;
    const draft = structuredClone(previous);
    this.state = draft;
    try {
      if (draft.status === 'ended' && status !== 'ended') {
        return { ok: false, errorCode: 'CONFLICT', message: '課堂已結束，不可重新開始' };
      }
      if (draft.status === status) {
        return { ok: true, version: draft.version, state: draft };
      }
      let blockId: string | undefined;
      if (status === 'live') {
        const current = draft.blocks.find((block) => block.id === draft.activeBlockId);
        if (!current || current.phase !== 'in_class') {
          blockId = this.firstBlockOfPhase('in_class');
          draft.activeBlockId = blockId ?? '';
        }
      } else if (status === 'pre_class') {
        const current = draft.blocks.find((block) => block.id === draft.activeBlockId);
        if (!current || current.phase !== 'pre_class') {
          blockId = this.firstBlockOfPhase('pre_class');
          draft.activeBlockId = blockId ?? '';
        }
      }
      draft.status = status;
      if (status === 'ended') {
        draft.flippedPresenter = null;
        if (draft.projectorView === 'flipped_dual') draft.projectorView = 'block';
      }
      draft.version += 1;
      return {
        ok: true,
        version: draft.version,
        state: draft,
        event: {
          verb: 'session_status_changed',
          objectType: 'session',
          objectId: draft.sessionId,
          payload: { status, ...(blockId !== undefined ? { blockId } : {}) },
        },
      };
    } finally {
      this.state = previous;
    }
  }

  private bridgeGroups(): BridgeClassGroup[] {
    if (!this.state.classGroups) this.state.classGroups = [];
    return this.state.classGroups;
  }

  private bridgeGroupById(classGroupId: string | null | undefined): BridgeClassGroup | undefined {
    if (!classGroupId) return undefined;
    return this.bridgeGroups().find((group) => group.classGroupId === classGroupId);
  }

  private viewerClassGroup(viewer: InternalParticipant): BridgeClassGroup | undefined {
    if (viewer.classGroupId) {
      const own = this.bridgeGroupById(viewer.classGroupId);
      if (own) return own;
    }
    const groups = this.bridgeGroups();
    return (
      groups.find((group) => group.isOriginHost) ??
      groups.find((group) => group.isCurrentLead) ??
      groups[0]
    );
  }

  private isOriginHostTeacher(viewer: InternalParticipant): boolean {
    if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') return false;
    if (viewer.role === 'lead') return true;
    return Boolean(this.viewerClassGroup(viewer)?.isOriginHost);
  }

  /**
   * 有效主講：原 lead 且目前仍是主講班級，或目前 leadClassGroupId 所屬班級的主責教師。
   * 移交主講後控制權跟著 leadClassGroupId 走，不再只看 JWT 的 lead 角色。
   */
  private isEffectiveLead(viewer: InternalParticipant): boolean {
    if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') return false;
    if (viewer.role === 'co_teacher' && !viewer.classGroupId) return false;
    const groups = this.bridgeGroups();
    const leadGroupId =
      this.state.leadClassGroupId ??
      groups.find((group) => group.isCurrentLead)?.classGroupId ??
      null;
    if (!leadGroupId) return viewer.role === 'lead';
    const viewerGroup = this.viewerClassGroup(viewer);
    if (!viewerGroup) return viewer.role === 'lead';
    return viewerGroup.classGroupId === leadGroupId;
  }

  private resolveClassGroup(
    viewer: InternalParticipant,
    requestedId?: string | null,
    participantId?: string | null,
  ): BridgeClassGroup | undefined {
    if (participantId) {
      const participant = this.state.participants[participantId];
      if (participant?.classGroupId) {
        const byParticipant = this.bridgeGroupById(participant.classGroupId);
        if (byParticipant) return byParticipant;
      }
    }
    if (requestedId) return this.bridgeGroupById(requestedId);
    return this.viewerClassGroup(viewer);
  }

  private setExclusiveSpeaker(classGroupId: string | null, participantId?: string | null): void {
    const groups = this.bridgeGroups();
    for (const group of groups) {
      group.micActive = classGroupId !== null && group.classGroupId === classGroupId;
      if (group.classGroupId === classGroupId) group.speakRequested = false;
    }
    this.state.activeSpeakerClassGroupId = classGroupId;
    if (groups.length > 0) {
      for (const participant of Object.values(this.state.participants)) {
        if (participant.role !== 'student' && participant.role !== 'field') continue;
        participant.speakingAllowed =
          Boolean(classGroupId) && participant.participantId === participantId;
      }
    }
  }

  private isAnonymousBridgeLabelNeeded(classGroup: BridgeClassGroup | undefined): boolean {
    return classGroup?.scope === 'cross_school';
  }

  private sanitizeGroupCard(card: GroupWorkCard): GroupWorkCard {
    const group = this.bridgeGroupById(card.classGroupId);
    if (!this.isAnonymousBridgeLabelNeeded(group)) return card;
    if (card.displayLabel.includes('匿名小組')) return card;
    return {
      ...card,
      displayLabel: `匿名小組 #${card.groupId.slice(-2).toUpperCase()}`,
    };
  }

  planCommand(viewer: InternalParticipant, command: WsClientCommand): CommandResult {
    const previous = this.state;
    const draft = structuredClone(previous);
    this.state = draft;
    try {
      const result = this.applyCommand(viewer, command);
      return result.ok ? { ...result, state: draft } : result;
    } finally {
      this.state = previous;
    }
  }

  applyCommand(viewer: InternalParticipant, command: WsClientCommand): CommandResult {
    if (command.type === 'session.heartbeat' || command.type === 'state.resync') {
      return { ok: true, version: this.state.version };
    }

    if (this.state.status === 'ended') {
      const replayNavigation =
        command.type === 'control.goto_block' && this.isEffectiveLead(viewer);
      if (!replayNavigation) {
        return {
          ok: false,
          errorCode: 'FORBIDDEN',
          message: '課堂已結束，僅供唯讀回放',
        };
      }
    }

    const isFlippedPresenterStudent =
      command.type === 'control.goto_block' &&
      viewer.role === 'student' &&
      this.state.status === 'live' &&
      this.state.flippedPresenter?.participantId === viewer.participantId;
    if (TEACHER_ONLY.has(command.type) && !this.isEffectiveLead(viewer) && !isFlippedPresenterStudent) {
      return { ok: false, errorCode: 'FORBIDDEN', message: '僅主控教師可執行此操作' };
    }

    if (command.type === 'control.spotlight' && !['lead', 'co_teacher'].includes(viewer.role)) {
      return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可廣播作品' };
    }

    if (
      command.type === 'control.set_speaking' &&
      !['lead', 'co_teacher'].includes(viewer.role)
    ) {
      return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可授權發言' };
    }

    if (
      command.type === 'control.set_flipped_presenter' &&
      !['lead', 'co_teacher'].includes(viewer.role)
    ) {
      return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可交接投影主控權' };
    }

    if (
      (command.type === 'student.submit_quiz' ||
        command.type === 'student.toggle_hand' ||
        command.type === 'student.request_speaking') &&
      !['student', 'field'].includes(viewer.role)
    ) {
      return { ok: false, errorCode: 'FORBIDDEN', message: '僅學生節點可執行此操作' };
    }

    switch (command.type) {
      case 'control.goto_block': {
        const block = this.state.blocks.find((candidate) => candidate.id === command.payload.blockId);
        if (!block) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到指定教學活動' };
        }
        this.state.activeBlockId = block.id;
        // 停止投影（blank）之後，教師切換教學活動即恢復投影，避免投影畫面停在空白而教師以為故障。
        if (this.state.projectorView === 'blank') this.state.projectorView = 'block';
        this.state.lastCommandAtMs = command.payload.sentAtMs ?? Date.now();
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'goto_block',
            objectType: 'block',
            objectId: block.id,
            payload: { blockId: block.id },
          },
        };
      }
      case 'control.set_lock':
        this.state.screenLocked = command.payload.locked;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'set_lock',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: { locked: command.payload.locked },
          },
        };
      case 'control.set_anonymous':
        this.state.projectorAnonymous = command.payload.anonymous;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'set_anonymous',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: { anonymous: command.payload.anonymous },
          },
        };
      case 'control.set_timer': {
        const endsAtMs =
          command.payload.endsAtMs ??
          (command.payload.durationSeconds
            ? Date.now() + command.payload.durationSeconds * 1000
            : null);
        this.state.timer =
          endsAtMs === null ? null : { endsAtMs, running: command.payload.running };
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'set_timer',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: { endsAtMs, running: command.payload.running },
          },
        };
      }
      case 'control.spotlight':
        this.state.spotlightSubmissionId = command.payload.submissionId;
        this.state.projectorView =
          command.payload.submissionId === null ? 'block' : 'spotlight';
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'spotlight',
            objectType: 'submission',
            objectId: command.payload.submissionId ?? '',
            payload: { submissionId: command.payload.submissionId },
          },
        };
      case 'control.assign_group': {
        const target = this.state.participants[command.payload.participantId];
        if (!target || (target.role !== 'student' && target.role !== 'field')) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到可分配的學生' };
        }
        target.groupId = command.payload.groupId;
        this.state.participants[target.participantId] = target;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'assign_group',
            objectType: 'participant',
            objectId: target.participantId,
            payload: { participantId: target.participantId, groupId: command.payload.groupId },
          },
        };
      }
      case 'control.set_view':
        this.state.projectorView = command.payload.view;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'set_view',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: { view: command.payload.view },
          },
        };
      case 'control.set_flipped_presenter': {
        const participantId = command.payload.participantId;
        if (participantId === null) {
          this.state.flippedPresenter = null;
          if (this.state.projectorView === 'flipped_dual') this.state.projectorView = 'block';
        } else {
          const target = this.state.participants[participantId];
          if (!target) {
            return { ok: false, errorCode: 'NOT_FOUND', message: '找不到指定學生' };
          }
          if (target.role !== 'student') {
            return {
              ok: false,
              errorCode: 'VALIDATION_ERROR',
              message: '只能將投影主控權交接給學生',
            };
          }
          this.state.flippedPresenter = {
            participantId: target.participantId,
            grantedAtMs: Date.now(),
          };
          if (command.payload.enableDualView !== false) {
            this.state.projectorView = 'flipped_dual';
          }
        }
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'set_flipped_presenter',
            objectType: 'participant',
            objectId: participantId ?? '',
            payload: {
              participantId,
              ...(participantId !== null
                ? { enableDualView: command.payload.enableDualView !== false }
                : {}),
            },
          },
        };
      }
      case 'control.assign_task': {
        const task = {
          id: randomUUID(),
          text: command.payload.text,
          assignedAtMs: Date.now(),
        };
        this.state.fieldTask = task;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'assign_task',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: task,
          },
        };
      }
      case 'control.clear_task':
        this.state.fieldTask = null;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'clear_task',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: {},
          },
        };
      case 'control.open_pre_class':
        if (this.state.status !== 'scheduled') {
          return {
            ok: false,
            errorCode: 'VALIDATION_ERROR',
            message: '只有排定中的課堂可以開放課前預習',
          };
        }
        this.state.status = 'pre_class';
        this.state.activeBlockId = this.firstBlockOfPhase('pre_class') ?? '';
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'open_pre_class',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: { blockId: this.state.activeBlockId },
          },
        };
      case 'control.start_session':
        if (this.state.status !== 'scheduled' && this.state.status !== 'pre_class') {
          return {
            ok: false,
            errorCode: 'VALIDATION_ERROR',
            message: '課堂已經開始或已結束',
          };
        }
        this.state.status = 'live';
        this.state.activeBlockId = this.firstBlockOfPhase('in_class') ?? '';
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'start_session',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: { blockId: this.state.activeBlockId },
          },
        };
      case 'control.end_session':
        this.state.status = 'ended';
        this.state.flippedPresenter = null;
        if (this.state.projectorView === 'flipped_dual') this.state.projectorView = 'block';
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'end_session',
            objectType: 'session',
            objectId: this.state.sessionId,
            payload: {},
          },
        };
      case 'student.submit_quiz': {
        const quizBlock = this.state.blocks.find(
          (block) => block.id === command.payload.blockId,
        );
        const allowedPhase =
          this.state.status === 'pre_class' ? 'pre_class' : 'in_class';
        if (
          !quizBlock ||
          quizBlock.phase !== allowedPhase ||
          (this.state.status !== 'pre_class' &&
            this.state.status !== 'live' &&
            this.state.status !== 'paused')
        ) {
          return {
            ok: false,
            errorCode: 'VALIDATION_ERROR',
            message: '目前階段不可提交這個教學活動的作答',
          };
        }
        const seen = this.state.seenMutationIds[command.clientMutationId];
        if (seen !== undefined) {
          return {
            ok: true,
            version: this.state.version,
            deduplicated: true,
          };
        }
        const target = this.state.participants[viewer.participantId] ?? viewer;
        this.state.version += 1;
        const submissionId = randomUUID();
        const blockSubmissions =
          this.state.submissionsByBlock[command.payload.blockId] ?? {};
        blockSubmissions[target.participantId] = {
          submissionId,
          blockId: command.payload.blockId,
          participantId: target.participantId,
          answers: command.payload.answers,
          submittedAtMs: Date.now(),
        };
        this.state.submissionsByBlock[command.payload.blockId] = blockSubmissions;
        this.state.seenMutationIds[command.clientMutationId] = this.state.version;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'submit_quiz',
            objectType: 'quiz_submission',
            objectId: submissionId,
            payload: {
              blockId: command.payload.blockId,
              participantId: target.participantId,
              answers: command.payload.answers,
              clientMutationId: command.clientMutationId,
            },
          },
        };
      }
      case 'student.toggle_hand': {
        const target = this.state.participants[viewer.participantId] ?? viewer;
        const next = command.payload?.raised ?? !target.handRaised;
        target.handRaised = next;
        this.state.participants[target.participantId] = target;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'toggle_hand',
            objectType: 'participant',
            objectId: target.participantId,
            payload: { raised: next },
          },
        };
      }
      case 'control.set_speaking': {
        const target = this.state.participants[command.payload.participantId];
        if (!target || (target.role !== 'student' && target.role !== 'field')) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到可授權發言的學生' };
        }
        target.speakingAllowed = command.payload.allowed;
        if (command.payload.allowed) target.speakingRequested = false;
        this.state.participants[target.participantId] = target;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'set_speaking',
            objectType: 'participant',
            objectId: target.participantId,
            payload: {
              participantId: target.participantId,
              allowed: command.payload.allowed,
            },
          },
        };
      }
      case 'student.request_speaking': {
        const target = this.state.participants[viewer.participantId] ?? viewer;
        if (target.speakingRequested) {
          return { ok: true, version: this.state.version };
        }
        target.speakingRequested = true;
        this.state.participants[target.participantId] = target;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'request_speaking',
            objectType: 'participant',
            objectId: target.participantId,
            payload: { participantId: target.participantId, requested: true },
          },
        };
      }
      case 'bridge.handoff_lead': {
        if (!this.isEffectiveLead(viewer)) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅主講教師可移交主講權' };
        }
        const target = this.bridgeGroupById(command.payload.classGroupId);
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到要移交的班級' };
        }
        for (const group of this.bridgeGroups()) {
          group.isCurrentLead = group.classGroupId === target.classGroupId;
        }
        this.state.leadClassGroupId = target.classGroupId;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.handoff_lead',
            objectType: 'class_group',
            objectId: target.classGroupId,
            payload: { classGroupId: target.classGroupId },
          },
        };
      }
      case 'bridge.reclaim_lead': {
        if (!this.isOriginHostTeacher(viewer)) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅原主講教師可收回主講權' };
        }
        const groups = this.bridgeGroups();
        const origin =
          groups.find((group) => group.isOriginHost) ??
          groups.find((group) => group.classGroupId === viewer.classGroupId) ??
          groups[0];
        if (!origin) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到原主講班級' };
        }
        for (const group of groups) {
          group.isCurrentLead = group.classGroupId === origin.classGroupId;
        }
        this.state.leadClassGroupId = origin.classGroupId;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.reclaim_lead',
            objectType: 'class_group',
            objectId: origin.classGroupId,
            payload: { classGroupId: origin.classGroupId },
          },
        };
      }
      case 'bridge.grant_speak': {
        const allowed =
          command.payload.granted ?? command.payload.allowed ?? command.payload.speaking ?? true;
        const effectiveLead = this.isEffectiveLead(viewer);
        if (!effectiveLead && !(viewer.role === 'co_teacher' && allowed === false)) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅主講教師可授權班級發言' };
        }
        const target = this.resolveClassGroup(
          viewer,
          command.payload.classGroupId,
          command.payload.participantId,
        );
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到要授權發言的班級' };
        }
        if (
          !effectiveLead &&
          viewer.role === 'co_teacher' &&
          viewer.classGroupId &&
          target.classGroupId !== viewer.classGroupId
        ) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能結束本班發言' };
        }
        if (allowed) {
          this.setExclusiveSpeaker(target.classGroupId, command.payload.participantId ?? null);
        } else {
          target.micActive = false;
          target.speakRequested = false;
          if (this.state.activeSpeakerClassGroupId === target.classGroupId) {
            this.state.activeSpeakerClassGroupId = null;
          }
          if (command.payload.participantId) {
            const targetParticipant = this.state.participants[command.payload.participantId];
            if (targetParticipant) targetParticipant.speakingAllowed = false;
          }
        }
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.grant_speak',
            objectType: 'class_group',
            objectId: target.classGroupId,
            payload: {
              classGroupId: target.classGroupId,
              participantId: command.payload.participantId ?? null,
              allowed,
            },
          },
        };
      }
      case 'bridge.request_speak': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可申請班級發言' };
        }
        const target = this.resolveClassGroup(
          viewer,
          command.payload?.classGroupId,
          command.payload?.participantId,
        );
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到申請發言的班級' };
        }
        if (
          !this.isEffectiveLead(viewer) &&
          viewer.role === 'co_teacher' &&
          viewer.classGroupId &&
          target.classGroupId !== viewer.classGroupId
        ) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能操作本班' };
        }
        if (target.micActive) {
          return { ok: true, version: this.state.version };
        }
        target.speakRequested = true;
        if (command.payload?.participantId) {
          const targetParticipant = this.state.participants[command.payload.participantId];
          if (targetParticipant) targetParticipant.speakingRequested = true;
        }
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.request_speak',
            objectType: 'class_group',
            objectId: target.classGroupId,
            payload: { classGroupId: target.classGroupId, note: command.payload?.note },
          },
        };
      }
      case 'bridge.cancel_speak': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可取消班級發言申請' };
        }
        const target = this.resolveClassGroup(
          viewer,
          command.payload?.classGroupId,
          command.payload?.participantId,
        );
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到要取消申請的班級' };
        }
        if (
          !this.isEffectiveLead(viewer) &&
          viewer.role === 'co_teacher' &&
          viewer.classGroupId &&
          target.classGroupId !== viewer.classGroupId
        ) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能操作本班' };
        }
        target.speakRequested = false;
        if (command.payload?.participantId) {
          const targetParticipant = this.state.participants[command.payload.participantId];
          if (targetParticipant) targetParticipant.speakingRequested = false;
        }
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.cancel_speak',
            objectType: 'class_group',
            objectId: target.classGroupId,
            payload: { classGroupId: target.classGroupId },
          },
        };
      }
      case 'bridge.emergency_interrupt': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可緊急插話' };
        }
        if (command.payload.confirmed !== true) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '緊急插話需要二次確認' };
        }
        const target = this.resolveClassGroup(
          viewer,
          command.payload.classGroupId,
          command.payload.participantId,
        );
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到緊急插話的班級' };
        }
        if (
          !this.isEffectiveLead(viewer) &&
          viewer.role === 'co_teacher' &&
          viewer.classGroupId &&
          target.classGroupId !== viewer.classGroupId
        ) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能操作本班' };
        }
        this.setExclusiveSpeaker(target.classGroupId, command.payload.participantId ?? null);
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.emergency_interrupt',
            objectType: 'class_group',
            objectId: target.classGroupId,
            payload: {
              classGroupId: target.classGroupId,
              participantId: command.payload.participantId ?? null,
              emergency: true,
              confirmed: true,
              reason: command.payload.reason ?? '',
              actorUserId: viewer.userId ?? null,
            },
          },
        };
      }
      case 'bridge.toggle_local_practice': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可切換本班練習' };
        }
        const target = this.resolveClassGroup(viewer, command.payload.classGroupId);
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到要切換的班級' };
        }
        if (
          !this.isEffectiveLead(viewer) &&
          viewer.role === 'co_teacher' &&
          viewer.classGroupId &&
          target.classGroupId !== viewer.classGroupId
        ) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能操作本班' };
        }
        const paused =
          command.payload.paused ??
          (command.payload.enabled !== undefined ? !command.payload.enabled : !target.localPracticePaused);
        target.localPracticePaused = paused;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.toggle_local_practice',
            objectType: 'class_group',
            objectId: target.classGroupId,
            payload: { classGroupId: target.classGroupId, paused },
          },
        };
      }
      case 'bridge.set_class_lock': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可鎖定學生平板' };
        }
        const locked = command.payload.locked ?? command.payload.lockedAll ?? true;
        const groups = this.bridgeGroups();
        const target = this.resolveClassGroup(viewer, command.payload.classGroupId);
        const effectiveLead = this.isEffectiveLead(viewer);
        if (effectiveLead) {
          if (command.payload.lockedAll === true || !command.payload.classGroupId) {
            for (const group of groups) group.studentsLocked = locked;
            this.state.screenLocked = locked;
          } else {
            if (!target) {
              return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到要鎖定的班級' };
            }
            target.studentsLocked = locked;
          }
        } else if (viewer.role === 'co_teacher') {
          if (!target) {
            return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到本班群組' };
          }
          if (viewer.classGroupId && target.classGroupId !== viewer.classGroupId) {
            return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能操作本班' };
          }
          target.studentsLocked = locked;
        } else {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅目前主講教師可鎖定全部班級' };
        }
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.set_class_lock',
            objectType: 'class_group',
            objectId: target?.classGroupId ?? 'all',
            payload: {
              classGroupId: target?.classGroupId ?? null,
              locked,
              all: command.payload.lockedAll === true || !command.payload.classGroupId,
            },
          },
        };
      }
      case 'bridge.project_group_work': {
        if (!this.isEffectiveLead(viewer)) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅主講教師可投射小組作品' };
        }
        const baseCard: GroupWorkCard = command.payload.card ?? {
          groupId: command.payload.groupId ?? randomUUID(),
          classGroupId:
            command.payload.classGroupId ??
            this.viewerClassGroup(viewer)?.classGroupId ??
            'unknown',
          displayLabel: command.payload.displayLabel ?? '匿名小組',
          progressPct: command.payload.progressPct ?? 0,
          stuck: command.payload.stuck ?? false,
          summary: command.payload.summary ?? '',
          updatedAtMs: command.payload.updatedAtMs ?? Date.now(),
        };
        const card = this.sanitizeGroupCard(baseCard);
        this.state.projectedGroupWork = card;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.project_group_work',
            objectType: 'group_work',
            objectId: card.groupId,
            payload: { ...card },
          },
        };
      }
      case 'bridge.clear_group_projection': {
        if (!this.isEffectiveLead(viewer)) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅主講教師可清除小組投射' };
        }
        this.state.projectedGroupWork = null;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.clear_group_projection',
            objectType: 'group_work',
            objectId: '',
            payload: {},
          },
        };
      }
      case 'bridge.send_whisper': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可發送耳語' };
        }
        const whisper: ProjectedWhisper = {
          whisperId: randomUUID(),
          senderLabel: viewer.displayName,
          senderClassGroupId: viewer.classGroupId ?? command.payload.senderClassGroupId ?? null,
          message: command.payload.message,
          isQuickAlert: command.payload.isQuickAlert ?? false,
          createdAtMs: Date.now(),
        };
        this.state.whispers = [...(this.state.whispers ?? []), whisper].slice(-100);
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.send_whisper',
            objectType: 'whisper',
            objectId: whisper.whisperId,
            payload: { ...whisper, senderUserId: viewer.userId ?? null },
          },
        };
      }
      case 'bridge.forward_hand': {
        if (viewer.role !== 'lead' && viewer.role !== 'co_teacher') {
          return { ok: false, errorCode: 'FORBIDDEN', message: '僅教師可轉送舉手' };
        }
        const targetGroup = this.resolveClassGroup(
          viewer,
          command.payload.classGroupId,
          command.payload.participantId,
        );
        if (!targetGroup) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到轉送舉手的班級' };
        }
        if (
          !this.isEffectiveLead(viewer) &&
          viewer.role === 'co_teacher' &&
          viewer.classGroupId &&
          targetGroup.classGroupId !== viewer.classGroupId
        ) {
          return { ok: false, errorCode: 'FORBIDDEN', message: '協同教師僅能操作本班' };
        }
        let target = command.payload.participantId
          ? this.state.participants[command.payload.participantId]
          : undefined;
        if (!target) {
          target = Object.values(this.state.participants).find(
            (participant) =>
              participant.handRaised && participant.classGroupId === targetGroup.classGroupId,
          );
        }
        if (!target) {
          return { ok: false, errorCode: 'VALIDATION_ERROR', message: '找不到可轉送的舉手學生' };
        }
        const action = command.payload.action ?? 'forward';
        const hands = this.state.forwardedHands ?? [];
        const nextHands = hands.filter((hand) => hand.participantId !== target!.participantId);
        if (action === 'forward') {
          const hand: ForwardedHand = {
            participantId: target.participantId,
            classGroupId: target.classGroupId ?? targetGroup.classGroupId,
            anonAlias: target.anonAlias,
            displayLabel: `匿名學生 ${target.anonAlias}`,
            ...(command.payload.question ? { question: command.payload.question } : {}),
            forwardedAtMs: Date.now(),
          };
          nextHands.push(hand);
        }
        this.state.forwardedHands = nextHands;
        this.state.version += 1;
        return {
          ok: true,
          version: this.state.version,
          event: {
            verb: 'bridge.forward_hand',
            objectType: 'participant',
            objectId: target.participantId,
            payload: {
              participantId: target.participantId,
              classGroupId: target.classGroupId ?? targetGroup.classGroupId,
              action,
              anonAlias: target.anonAlias,
            },
          },
        };
      }
    }
  }

  private firstBlockOfPhase(phase: 'pre_class' | 'in_class' | 'post_class'): string | undefined {
    return this.state.blocks.find((block) => block.phase === phase)?.id;
  }
}
