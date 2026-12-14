import { randomUUID } from 'node:crypto';
import type {
  ApiErrorCode,
  FieldAsset,
  InternalParticipant,
  InternalRoomState,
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
        command.type === 'control.goto_block' && viewer.role === 'lead';
      if (!replayNavigation) {
        return {
          ok: false,
          errorCode: 'FORBIDDEN',
          message: '課堂已結束，僅供唯讀回放',
        };
      }
    }

    if (TEACHER_ONLY.has(command.type) && viewer.role !== 'lead') {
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
    }
  }

  private firstBlockOfPhase(phase: 'pre_class' | 'in_class' | 'post_class'): string | undefined {
    return this.state.blocks.find((block) => block.phase === phase)?.id;
  }
}
