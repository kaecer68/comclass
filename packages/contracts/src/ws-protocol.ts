import { z } from 'zod';
import { ApiErrorBodySchema } from './errors.js';
import {
  LessonBlockSchema,
  LessonPhaseSchema,
  LessonBlockTypeSchema,
  ProjectedLessonBlockSchema,
} from './lesson-ast.js';
import {
  BridgeClassGroupSchema,
  ForwardedHandSchema,
  GroupWorkCardSchema,
  ProjectedWhisperSchema,
  type BridgeClassGroup,
  type ForwardedHand,
  type GroupWorkCard,
  type ProjectedWhisper,
} from './classroom-bridge.js';

export const FieldTaskSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  assignedAtMs: z.number().nonnegative(),
});
export type FieldTask = z.infer<typeof FieldTaskSchema>;

export const FieldAssetSchema = z.object({
  assetId: z.string().min(1),
  atMs: z.number().nonnegative(),
  caption: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
});
export type FieldAsset = z.infer<typeof FieldAssetSchema>;

export const FieldGuestStatusSchema = z.enum([
  'waiting_preview',
  'approved_on_stage',
  'disconnected',
]);
export type FieldGuestStatus = z.infer<typeof FieldGuestStatusSchema>;

/** 內部房間狀態使用的外景訪客資料（不直接下發）。 */
export const InternalFieldGuestSchema = z.object({
  guestId: z.string().min(1),
  guestLabel: z.string().min(1),
  livekitIdentity: z.string().min(1),
  status: FieldGuestStatusSchema,
  expiresAtMs: z.number().nonnegative(),
  approvedAtMs: z.number().nonnegative().nullable().optional(),
  createdAtMs: z.number().nonnegative().optional(),
});
export type InternalFieldGuest = z.infer<typeof InternalFieldGuestSchema>;

/** 僅主講教師可見的候診預覽清單項目。 */
export const FieldGuestPreviewSchema = z.object({
  guestId: z.string().min(1),
  guestLabel: z.string().min(1),
  livekitIdentity: z.string().min(1),
  status: FieldGuestStatusSchema,
  createdAtMs: z.number().nonnegative().optional(),
  expiresAtMs: z.number().nonnegative(),
});
export type FieldGuestPreview = z.infer<typeof FieldGuestPreviewSchema>;

/** 已核准上大屏的外景摘要；非主講角色僅見狀態與顯示標籤。 */
export const FieldGuestApprovedSchema = z.object({
  guestId: z.string().min(1).optional(),
  guestLabel: z.string().min(1),
  livekitIdentity: z.string().min(1).optional(),
  status: z.literal('approved_on_stage'),
  approvedAtMs: z.number().nonnegative().nullable().optional(),
});
export type FieldGuestApproved = z.infer<typeof FieldGuestApprovedSchema>;

export const ProjectedFieldGuestSchema = z.object({
  waiting: z.array(FieldGuestPreviewSchema).optional(),
  approved: FieldGuestApprovedSchema.nullable(),
  selfStatus: FieldGuestStatusSchema.optional(),
});
export type ProjectedFieldGuest = z.infer<typeof ProjectedFieldGuestSchema>;

export const NodeRoleSchema = z.enum([
  'lead',
  'co_teacher',
  'projector',
  'student',
  'field',
  'observer',
]);

export const SessionStatusSchema = z.enum([
  'scheduled',
  'pre_class',
  'live',
  'paused',
  'ended',
]);

export const SessionDeliveryModeSchema = z.enum(['general', 'online']);
export type SessionDeliveryMode = z.infer<typeof SessionDeliveryModeSchema>;

export const SessionAuditPolicySchema = z.enum([
  'enrolled_only',
  'public',
  'code_required',
]);
export type SessionAuditPolicy = z.infer<typeof SessionAuditPolicySchema>;

/**
 * REST PATCH /sessions/:id/status 成功後，API 透過 Redis 廣播給 realtime 的外部訊號。
 * 持有房間 lease 的 realtime 節點收到後套用相同狀態機並持久化 session.status_changed 事件。
 */
export const SESSION_EXTERNAL_CHANNEL_PREFIX = 'comclass:session-external:';

export const SessionExternalSignalSchema = z.object({
  sessionId: z.string().min(1),
  nonce: z.string().min(1),
  status: SessionStatusSchema.optional(),
  fieldAsset: FieldAssetSchema.optional(),
  speaking: z
    .object({
      participantId: z.string().min(1),
      allowed: z.boolean(),
    })
    .optional(),
  /** 班班相聯成員變動（加入／退出／撤碼）：持有房間的 realtime 重新載入班級群組。 */
  bridgeSync: z.boolean().optional(),
  /** 外景訪客候診／核准／切斷狀態變動。 */
  fieldGuest: z
    .object({
      guestId: z.string().min(1),
      guestLabel: z.string().min(1),
      livekitIdentity: z.string().min(1),
      status: FieldGuestStatusSchema,
      expiresAtMs: z.number().nonnegative().optional(),
    })
    .optional(),
});
export type SessionExternalSignal = z.infer<typeof SessionExternalSignalSchema>;

export const ProjectorViewSchema = z.enum([
  'block',
  'spotlight',
  'field_stream',
  'field_map',
  /** P0-1：已核准外景訪客的即時直播畫面 */
  'field_live',
  /** P1-5：跨地域翻轉雙視窗（左窗遠距客師／右窗學生上台投影） */
  'flipped_dual',
  /** 停止投影：投影畫面不顯示任何課堂內容 */
  'blank',
]);

export const RoomTimerSchema = z.object({
  endsAtMs: z.number().nonnegative(),
  running: z.boolean(),
});

export const InternalParticipantSchema = z.object({
  participantId: z.string().min(1),
  userId: z.string().nullable(),
  displayName: z.string().min(1),
  anonAlias: z.string().min(1),
  role: NodeRoleSchema,
  groupId: z.string().min(1).nullable().optional(),
  inPhysicalRoom: z.boolean(),
  connected: z.boolean(),
  handRaised: z.boolean(),
  /** 教師已授權發言；舊快照未帶此欄位時視為 false */
  speakingAllowed: z.boolean().default(false),
  /** 學生已提出發言請求，等待教師處理 */
  speakingRequested: z.boolean().default(false),
  /** 班班相聯：所屬班級群組與成員機構（舊單班可為空） */
  classGroupId: z.string().min(1).nullable().optional(),
  memberOrgId: z.string().min(1).nullable().optional(),
  lastSeenAtMs: z.number().nonnegative(),
});

export const InternalSubmissionSchema = z.object({
  submissionId: z.string().min(1),
  blockId: z.string().min(1),
  participantId: z.string().min(1),
  answers: z.record(z.string(), z.unknown()),
  submittedAtMs: z.number().nonnegative(),
});

export type NodeRole = z.infer<typeof NodeRoleSchema>;
export type SessionStatus = z.infer<typeof SessionStatusSchema>;
export type ProjectorView = z.infer<typeof ProjectorViewSchema>;
export type RoomTimer = z.infer<typeof RoomTimerSchema>;
export type InternalParticipant = z.infer<typeof InternalParticipantSchema>;
export type InternalSubmission = z.infer<typeof InternalSubmissionSchema>;

export const InternalFlippedPresenterSchema = z.object({
  participantId: z.string().min(1),
  grantedAtMs: z.number().nonnegative(),
});
export type InternalFlippedPresenter = z.infer<typeof InternalFlippedPresenterSchema>;

export const ProjectedFlippedPresenterSchema = z.object({
  participantId: z.string().min(1).optional(),
  displayLabel: z.string().min(1),
  grantedAtMs: z.number().nonnegative(),
  isSelf: z.boolean().optional(),
});
export type ProjectedFlippedPresenter = z.infer<typeof ProjectedFlippedPresenterSchema>;

export interface InternalRoomState {
  sessionId: string;
  orgId: string;
  status: SessionStatus;
  deliveryMode: SessionDeliveryMode;
  auditPolicy: SessionAuditPolicy;
  version: number;
  activeBlockId: string;
  blocks: z.infer<typeof LessonBlockSchema>[];
  screenLocked: boolean;
  projectorAnonymous: boolean;
  projectorView: ProjectorView;
  spotlightSubmissionId: string | null;
  timer: RoomTimer | null;
  pairingCode: string;
  joinCode: string;
  observerCount: number;
  participants: Record<string, InternalParticipant>;
  submissionsByBlock: Record<string, Record<string, InternalSubmission>>;
  seenMutationIds: Record<string, number>;
  lastCommandAtMs?: number;
  /** 教師指派給外景節點的當前任務卡 */
  fieldTask: FieldTask | null;
  /** 外景已送達的素材（REST finalize 後經外部訊號寫入） */
  fieldAssets: FieldAsset[];
  /** P0-1：外景訪客連線狀態（等候核准／已核准／已切斷） */
  fieldGuests?: InternalFieldGuest[];
  /** P1-5：目前獲授權上台投影主講的學生（內部狀態，不直接外送） */
  flippedPresenter?: InternalFlippedPresenter | null;
  /** M8.5-C 班班相聯：N=1 時為空或單一 origin_host，N=2..6 時為多班群組 */
  classGroups?: BridgeClassGroup[];
  leadClassGroupId?: string | null;
  activeSpeakerClassGroupId?: string | null;
  projectedGroupWork?: GroupWorkCard | null;
  groupProgressGrid?: GroupWorkCard[];
  whispers?: ProjectedWhisper[];
  forwardedHands?: ForwardedHand[];
}

export const BlocksSummaryItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  type: LessonBlockTypeSchema,
  phase: LessonPhaseSchema,
  order: z.number().int().nonnegative(),
});

export const ProjectedParticipantSchema = z.object({
  participantId: z.string().min(1),
  displayName: z.string().min(1),
  anonAlias: z.string().min(1),
  role: NodeRoleSchema,
  groupId: z.string().min(1).nullable().optional(),
  classGroupId: z.string().min(1).nullable().optional(),
  memberOrgId: z.string().min(1).nullable().optional(),
  inPhysicalRoom: z.boolean().optional(),
  connected: z.boolean(),
  handRaised: z.boolean(),
  speakingAllowed: z.boolean().default(false),
  speakingRequested: z.boolean().default(false),
  isSelf: z.boolean().optional(),
});

export const ProjectedSubmissionSchema = z.object({
  submissionId: z.string().min(1),
  blockId: z.string().min(1),
  participantId: z.string().min(1),
  authorLabel: z.string().min(1),
  answers: z.record(z.string(), z.unknown()),
});

export const SpotlightSchema = z.object({
  submissionId: z.string().min(1),
  authorLabel: z.string().min(1),
  answers: z.record(z.string(), z.unknown()),
});

export const ProjectedRoomStateSchema = z.object({
  sessionId: z.string().min(1),
  viewerRole: NodeRoleSchema,
  status: SessionStatusSchema,
  deliveryMode: SessionDeliveryModeSchema.default('general'),
  auditPolicy: SessionAuditPolicySchema.default('enrolled_only'),
  version: z.number().int().nonnegative(),
  activeBlockId: z.string(),
  activeBlock: ProjectedLessonBlockSchema.nullable().optional(),
  blocksSummary: z.array(BlocksSummaryItemSchema),
  screenLocked: z.boolean(),
  projectorAnonymous: z.boolean(),
  projectorView: ProjectorViewSchema,
  spotlight: SpotlightSchema.nullable(),
  timer: RoomTimerSchema.nullable(),
  observerCount: z.number().int().nonnegative(),
  participants: z.array(ProjectedParticipantSchema),
  submissions: z.array(ProjectedSubmissionSchema).optional(),
  mySubmission: ProjectedSubmissionSchema.optional(),
  myHandRaised: z.boolean().optional(),
  myGroupId: z.string().min(1).nullable().optional(),
  joinCode: z.string().optional(),
  pairingCode: z.string().optional(),
  lastCommandAtMs: z.number().nonnegative().optional(),
  /** 任務卡：lead / field / projector 可見 */
  fieldTask: FieldTaskSchema.nullable().optional(),
  /** 外景素材瀑布流：lead / projector 可見（學生端 0 曝光） */
  fieldAssets: z.array(FieldAssetSchema).optional(),
  /** P0-1 外景訪客投影：候診清單僅 lead 可見；核准後其他角色僅見摘要 */
  fieldGuest: ProjectedFieldGuestSchema.optional(),
  /** P1-5 上台投影主講：依角色投影匿名標籤，絕不洩漏學生 participantId 給非教師 */
  flippedPresenter: ProjectedFlippedPresenterSchema.nullable().optional(),
  /** M8.5-C 班班相聯投影欄位（向後相容，單班可省略） */
  bridgeActive: z.boolean().optional(),
  classGroups: z.array(BridgeClassGroupSchema).optional(),
  leadClassGroupId: z.string().min(1).nullable().optional(),
  activeSpeakerClassGroupId: z.string().min(1).nullable().optional(),
  projectedGroupWork: GroupWorkCardSchema.nullable().optional(),
  groupProgressGrid: z.array(GroupWorkCardSchema).optional(),
  /** 僅 lead / co_teacher 且 N>=2 可得；其他角色永遠省略 */
  whispers: z.array(ProjectedWhisperSchema).optional(),
  forwardedHands: z.array(ForwardedHandSchema).optional(),
});

export type ProjectedParticipant = z.infer<typeof ProjectedParticipantSchema>;
export type ProjectedSubmission = z.infer<typeof ProjectedSubmissionSchema>;
export type Spotlight = z.infer<typeof SpotlightSchema>;
export type ProjectedRoomState = z.infer<typeof ProjectedRoomStateSchema>;

const requestBase = {
  requestId: z.string().min(1),
  clientMutationId: z.string().min(1).optional(),
};

const HeartbeatCommandSchema = z.object({
  ...requestBase,
  type: z.literal('session.heartbeat'),
  payload: z.object({}).optional(),
});

const ResyncCommandSchema = z.object({
  ...requestBase,
  type: z.literal('state.resync'),
  payload: z.object({ lastVersion: z.number().int().nonnegative().optional() }).optional(),
});

const GotoBlockCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.goto_block'),
  payload: z.object({ blockId: z.string().min(1), sentAtMs: z.number().nonnegative().optional() }),
});

const SetLockCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.set_lock'),
  payload: z.object({ locked: z.boolean() }),
});

const SetAnonymousCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.set_anonymous'),
  payload: z.object({ anonymous: z.boolean() }),
});

const SetTimerCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.set_timer'),
  payload: z.object({
    endsAtMs: z.number().nonnegative().nullable().optional(),
    durationSeconds: z.number().positive().optional(),
    running: z.boolean().default(true),
  }),
});

const SpotlightCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.spotlight'),
  payload: z.object({ submissionId: z.string().min(1).nullable() }),
});

const OpenPreClassCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.open_pre_class'),
  payload: z.object({}).optional(),
});

const StartSessionCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.start_session'),
  payload: z.object({}).optional(),
});

const EndSessionCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.end_session'),
  payload: z.object({}).optional(),
});

const AssignGroupCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.assign_group'),
  payload: z.object({
    participantId: z.string().min(1),
    groupId: z.string().min(1).nullable(),
  }),
});

const SubmitQuizCommandSchema = z.object({
  requestId: z.string().min(1),
  type: z.literal('student.submit_quiz'),
  clientMutationId: z.string().min(1),
  payload: z.object({
    blockId: z.string().min(1),
    answers: z.record(z.string(), z.unknown()),
  }),
});

const ToggleHandCommandSchema = z.object({
  ...requestBase,
  type: z.literal('student.toggle_hand'),
  payload: z.object({ raised: z.boolean().optional() }).optional(),
});

const SetViewCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.set_view'),
  payload: z.object({ view: ProjectorViewSchema }),
});

const SetFlippedPresenterCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.set_flipped_presenter'),
  payload: z.object({
    participantId: z.string().min(1).nullable(),
    enableDualView: z.boolean().optional(),
  }),
});

const AssignTaskCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.assign_task'),
  payload: z.object({ text: z.string().trim().min(1) }),
});

const ClearTaskCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.clear_task'),
});

const SetSpeakingCommandSchema = z.object({
  ...requestBase,
  type: z.literal('control.set_speaking'),
  payload: z.object({
    participantId: z.string().min(1),
    allowed: z.boolean(),
  }),
});

const RequestSpeakingCommandSchema = z.object({
  ...requestBase,
  type: z.literal('student.request_speaking'),
  payload: z.object({}).optional(),
});

const HandoffLeadCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.handoff_lead'),
  payload: z.object({ classGroupId: z.string().min(1) }),
});

const ReclaimLeadCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.reclaim_lead'),
  payload: z.object({}).optional(),
});

const GrantSpeakCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.grant_speak'),
  payload: z.object({
    classGroupId: z.string().min(1).optional(),
    participantId: z.string().min(1).optional(),
    granted: z.boolean().optional(),
    allowed: z.boolean().optional(),
    speaking: z.boolean().optional(),
  }),
});

const RequestSpeakCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.request_speak'),
  payload: z
    .object({
      classGroupId: z.string().min(1).optional(),
      participantId: z.string().min(1).optional(),
      note: z.string().max(500).optional(),
    })
    .optional(),
});

const CancelSpeakCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.cancel_speak'),
  payload: z
    .object({
      classGroupId: z.string().min(1).optional(),
      participantId: z.string().min(1).optional(),
    })
    .optional(),
});

const EmergencyInterruptCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.emergency_interrupt'),
  payload: z.object({
    classGroupId: z.string().min(1).optional(),
    participantId: z.string().min(1).optional(),
    confirmed: z.boolean().optional(),
    reason: z.string().max(500).optional(),
  }),
});

const ToggleLocalPracticeCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.toggle_local_practice'),
  payload: z.object({
    classGroupId: z.string().min(1).optional(),
    paused: z.boolean().optional(),
    enabled: z.boolean().optional(),
  }),
});

const SetClassLockCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.set_class_lock'),
  payload: z.object({
    classGroupId: z.string().min(1).optional(),
    locked: z.boolean().optional(),
    lockedAll: z.boolean().optional(),
  }),
});

const ProjectGroupWorkCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.project_group_work'),
  payload: z.object({
    groupId: z.string().min(1).optional(),
    classGroupId: z.string().min(1).optional(),
    displayLabel: z.string().min(1).optional(),
    progressPct: z.number().min(0).max(100).optional(),
    stuck: z.boolean().optional(),
    summary: z.string().optional(),
    updatedAtMs: z.number().nonnegative().optional(),
    card: GroupWorkCardSchema.optional(),
  }),
});

const ClearGroupProjectionCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.clear_group_projection'),
  payload: z.object({}).optional(),
});

const SendWhisperCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.send_whisper'),
  payload: z.object({
    message: z.string().trim().min(1).max(1000),
    isQuickAlert: z.boolean().optional(),
    senderClassGroupId: z.string().min(1).optional(),
  }),
});

const ForwardHandCommandSchema = z.object({
  ...requestBase,
  type: z.literal('bridge.forward_hand'),
  payload: z.object({
    participantId: z.string().min(1).optional(),
    classGroupId: z.string().min(1).optional(),
    action: z.enum(['forward', 'private', 'resolve']).optional(),
    question: z.string().max(500).optional(),
  }),
});

export const WsClientCommandSchema = z.discriminatedUnion('type', [
  HeartbeatCommandSchema,
  ResyncCommandSchema,
  GotoBlockCommandSchema,
  SetLockCommandSchema,
  SetAnonymousCommandSchema,
  SetTimerCommandSchema,
  SpotlightCommandSchema,
  OpenPreClassCommandSchema,
  StartSessionCommandSchema,
  EndSessionCommandSchema,
  AssignGroupCommandSchema,
  SubmitQuizCommandSchema,
  ToggleHandCommandSchema,
  AssignTaskCommandSchema,
  ClearTaskCommandSchema,
  SetViewCommandSchema,
  SetFlippedPresenterCommandSchema,
  SetSpeakingCommandSchema,
  RequestSpeakingCommandSchema,
  HandoffLeadCommandSchema,
  ReclaimLeadCommandSchema,
  GrantSpeakCommandSchema,
  RequestSpeakCommandSchema,
  CancelSpeakCommandSchema,
  EmergencyInterruptCommandSchema,
  ToggleLocalPracticeCommandSchema,
  SetClassLockCommandSchema,
  ProjectGroupWorkCommandSchema,
  ClearGroupProjectionCommandSchema,
  SendWhisperCommandSchema,
  ForwardHandCommandSchema,
]);

export type WsClientCommand = z.infer<typeof WsClientCommandSchema>;

export const WsAckEventSchema = z.discriminatedUnion('ok', [
  z.object({
    type: z.literal('ack'),
    requestId: z.string().min(1),
    ok: z.literal(true),
    version: z.number().int().nonnegative(),
    deduplicated: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('ack'),
    requestId: z.string().min(1),
    ok: z.literal(false),
    error: ApiErrorBodySchema,
  }),
]);

export const WsServerEventSchema = z.union([
  z.object({
    type: z.literal('state.snapshot'),
    state: ProjectedRoomStateSchema,
  }),
  WsAckEventSchema,
]);

export type WsServerEvent = z.infer<typeof WsServerEventSchema>;
