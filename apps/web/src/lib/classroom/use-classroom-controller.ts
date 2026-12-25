import { useMemo, useState } from 'react';
import type {
  BridgeClassGroup,
  BridgeInvite,
  BridgeStateResponse,
  CreateBridgeInviteInput,
  ForwardedHand,
  GroupWorkCard,
  JoinBridgeInput,
  JoinBridgeResponse,
  LeaveBridgeResponse,
  ProjectedLessonBlock,
  ProjectedParticipant,
  ProjectedRoomState,
  ProjectedWhisper,
} from '@comclass/contracts';
import { useSessionWs, type SessionWsConnection } from '../use-session-ws.js';
import { useClassroomMedia, type UseClassroomMediaResult } from '../media-transport/use-classroom-media.js';
import { apiClient, getToken } from '../api-client.js';

export type ClassroomStageMode = 'lesson' | 'grid';

export interface ClassroomControllerSession {
  status: ProjectedRoomState['status'] | 'scheduled';
  deliveryMode: ProjectedRoomState['deliveryMode'];
  activeBlock: ProjectedLessonBlock | null;
  blocksSummary: ProjectedRoomState['blocksSummary'];
  linkedClassCount: number;
  isLinked: boolean;
  isCurrentLead: boolean;
  canReclaimLead: boolean;
  localPracticePaused: boolean;
  screenLocked: boolean;
  ownClassGroupId: string | null;
  leadClassGroupId: string | null;
  activeSpeakerClassGroupId: string | null;
}

export interface ClassroomControllerStage {
  mode: ClassroomStageMode;
  projectedGroup: GroupWorkCard | null;
  groupProgressGrid: GroupWorkCard[];
}

export interface ClassroomControllerMedia extends UseClassroomMediaResult {
  receiveVideo: boolean;
}

export interface ClassroomControllerActions {
  gotoBlock: (blockId: string) => string | undefined;
  setStageMode: (mode: ClassroomStageMode) => void;
  linkClass: (
    input?: Partial<CreateBridgeInviteInput> | JoinBridgeInput,
  ) => Promise<CreateBridgeInviteInput extends never ? never : BridgeStateResponse | JoinBridgeResponse | { invite?: BridgeInvite }>;
  leaveBridge: (classGroupId?: string) => Promise<LeaveBridgeResponse>;
  handoffLead: (classGroupId: string) => string | undefined;
  reclaimLead: () => string | undefined;
  grantSpeak: (classGroupId?: string, allowed?: boolean, participantId?: string) => string | undefined;
  requestSpeak: (classGroupId?: string, participantId?: string, note?: string) => string | undefined;
  cancelSpeak: (classGroupId?: string) => string | undefined;
  emergencyInterrupt: (classGroupId?: string, reason?: string) => string | undefined;
  toggleClassLock: (classGroupId?: string, locked?: boolean, lockedAll?: boolean) => string | undefined;
  toggleLocalPractice: (classGroupId?: string, paused?: boolean) => string | undefined;
  projectGroup: (card: GroupWorkCard | Partial<GroupWorkCard> & { groupId?: string }) => string | undefined;
  clearGroupProjection: () => string | undefined;
  sendWhisper: (message: string, isQuickAlert?: boolean) => string | undefined;
  forwardHand: (
    participantId?: string,
    action?: 'forward' | 'private' | 'resolve',
    question?: string,
  ) => string | undefined;
  refreshBridge: () => Promise<BridgeStateResponse>;
}

export interface UseClassroomControllerInput {
  sessionId: string;
  token?: string | null;
  wsToken?: string | null;
  sessionToken?: string;
  enabled?: boolean;
  initialConnected?: boolean;
  /** 由既有課堂頁面傳入的投影狀態；提供時不另開 WebSocket。 */
  state?: ProjectedRoomState | null;
  /** 由既有頁面傳入的指令送出函式；提供時 actions 直接使用它。 */
  send?: (type: string, payload: unknown) => unknown;
  connected?: boolean;
  /** 教室內學生（inPhysicalRoom=true）自動 receiveVideo=false 省頻寬。 */
  inPhysicalRoom?: boolean;
  /** 需要時可覆寫自動判斷的 receiveVideo。 */
  receiveVideo?: boolean;
  onConnectionChange?: (connected: boolean) => void;
}

export interface UseClassroomControllerResult {
  state: ProjectedRoomState | null;
  connection: SessionWsConnection;
  connected: boolean;
  session: ClassroomControllerSession;
  classGroups: BridgeClassGroup[];
  ownGroup: BridgeClassGroup | null;
  groupCards: GroupWorkCard[];
  localGroupCards: GroupWorkCard[];
  stage: ClassroomControllerStage;
  students: ProjectedParticipant[];
  handRaises: ProjectedParticipant[];
  whispers: ProjectedWhisper[];
  forwardedHands: ForwardedHand[];
  submissions: NonNullable<ProjectedRoomState['submissions']>;
  media: ClassroomControllerMedia;
  actions: ClassroomControllerActions;
}

function deriveGroupCards(
  state: ProjectedRoomState | null,
  classGroups: BridgeClassGroup[],
): GroupWorkCard[] {
  if (!state) return [];
  if (state.groupProgressGrid && state.groupProgressGrid.length > 0) {
    return state.groupProgressGrid;
  }
  const cards: GroupWorkCard[] = [];
  const seen = new Set<string>();
  for (const participant of state.participants) {
    if (participant.role !== 'student') continue;
    const classGroupId = participant.classGroupId ?? classGroups[0]?.classGroupId ?? 'origin';
    const groupId = participant.groupId ?? `${classGroupId}:class`;
    const key = `${classGroupId}:${groupId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const classGroup = classGroups.find((group) => group.classGroupId === classGroupId);
    const cross = classGroup?.scope === 'cross_school';
    cards.push({
      groupId,
      classGroupId,
      displayLabel: cross
        ? `匿名小組 #${String(cards.length + 1).padStart(2, '0')}`
        : `${classGroup?.classLabel ?? '本班'} 第 ${cards.length + 1} 組`,
      progressPct: state.submissions?.some((item) => item.participantId === participant.participantId)
        ? 100
        : 50,
      stuck: participant.handRaised,
      summary: participant.handRaised ? '學生舉手求助中' : '共筆進行中',
      updatedAtMs: 0,
    });
  }
  const coveredGroups = new Set(cards.map((card) => card.classGroupId));
  for (const group of classGroups) {
    if (coveredGroups.has(group.classGroupId)) continue;
    cards.push({
      groupId: `group-${group.classGroupId}`,
      classGroupId: group.classGroupId,
      displayLabel:
        group.scope === 'cross_school'
          ? `匿名小組 #${String(cards.length + 1).padStart(2, '0')}`
          : `${group.classLabel} 第 1 組`,
      progressPct: 0,
      stuck: false,
      summary: '等待小組共筆',
      updatedAtMs: 0,
    });
  }
  if (cards.length === 0) {
    const classGroup = classGroups[0];
    cards.push({
      groupId: `group-${classGroup?.classGroupId ?? 'origin'}`,
      classGroupId: classGroup?.classGroupId ?? 'origin',
      displayLabel:
        classGroup?.scope === 'cross_school'
          ? '匿名小組 #01'
          : `${classGroup?.classLabel ?? '本班'} 第 1 組`,
      progressPct: 0,
      stuck: false,
      summary: '等待小組共筆',
      updatedAtMs: 0,
    });
  }
  return cards;
}

/**
 * 課堂無頭控制器（零 JSX）：統一收斂 WS 狀態、班班相聯狀態與媒體控制，
 * 讓四角色五載具頁面只負責呈現。
 */
export function useClassroomController(
  input: UseClassroomControllerInput,
): UseClassroomControllerResult {
  const { sessionId, sessionToken, enabled = true, initialConnected = false } = input;
  const wsToken = input.token ?? input.wsToken ?? null;
  const hasExternalState = input.state !== undefined;
  const ws = useSessionWs({
    sessionId,
    token: wsToken,
    enabled: enabled && !hasExternalState,
    initialConnected,
    onConnectionChange: input.onConnectionChange,
  });
  const state = hasExternalState ? input.state ?? null : ws.state;
  const self = state?.participants.find((participant) => participant.isSelf);
  const inPhysicalRoom = input.inPhysicalRoom ?? self?.inPhysicalRoom ?? false;
  const viewerRole = state?.viewerRole;
  const receiveVideo =
    input.receiveVideo ?? !(viewerRole === 'student' && inPhysicalRoom);
  const mediaBase = useClassroomMedia({
    sessionId,
    sessionToken,
    sessionStatus: state?.status,
    receiveVideo,
  });
  const media = useMemo<ClassroomControllerMedia>(
    () => ({ ...mediaBase, receiveVideo }),
    [mediaBase, receiveVideo],
  );
  const [stageMode, setStageMode] = useState<ClassroomStageMode>('lesson');

  const classGroups = useMemo<BridgeClassGroup[]>(
    () => state?.classGroups ?? [],
    [state?.classGroups],
  );
  const ownClassGroupId = useMemo(() => {
    const fromParticipant = self?.classGroupId ?? null;
    if (fromParticipant) return fromParticipant;
    if (viewerRole === 'co_teacher') {
      return (
        classGroups.find((group) => !group.isOriginHost)?.classGroupId ?? null
      );
    }
    return (
      classGroups.find((group) => group.isOriginHost)?.classGroupId ??
      classGroups.find((group) => group.isCurrentLead)?.classGroupId ??
      classGroups[0]?.classGroupId ??
      null
    );
  }, [self?.classGroupId, viewerRole, classGroups]);
  const ownGroup = useMemo(
    () => classGroups.find((group) => group.classGroupId === ownClassGroupId),
    [classGroups, ownClassGroupId],
  );
  const leadClassGroupId =
    state?.leadClassGroupId ??
    classGroups.find((group) => group.isCurrentLead)?.classGroupId ??
    null;
  const activeSpeakerClassGroupId = state?.activeSpeakerClassGroupId ?? null;
  const isCurrentLead =
    leadClassGroupId && ownClassGroupId
      ? leadClassGroupId === ownClassGroupId
      : viewerRole === 'lead';
  const session = useMemo<ClassroomControllerSession>(
    () => ({
      status: state?.status ?? 'scheduled',
      deliveryMode: state?.deliveryMode ?? 'general',
      activeBlock: state?.activeBlock ?? null,
      blocksSummary: state?.blocksSummary ?? [],
      linkedClassCount: Math.max(1, classGroups.length),
      isLinked: Boolean(state?.bridgeActive) || classGroups.length > 1,
      isCurrentLead,
      canReclaimLead: viewerRole === 'lead' && !isCurrentLead,
      localPracticePaused: Boolean(ownGroup?.localPracticePaused),
      screenLocked: Boolean(state?.screenLocked || ownGroup?.studentsLocked),
      ownClassGroupId,
      leadClassGroupId,
      activeSpeakerClassGroupId,
    }),
    [
      state?.status,
      state?.deliveryMode,
      state?.activeBlock,
      state?.blocksSummary,
      state?.screenLocked,
      classGroups.length,
      state?.bridgeActive,
      isCurrentLead,
      viewerRole,
      ownGroup?.localPracticePaused,
      ownGroup?.studentsLocked,
      ownClassGroupId,
      leadClassGroupId,
      activeSpeakerClassGroupId,
    ],
  );

  const students = useMemo(
    () => (state?.participants ?? []).filter((participant) => participant.role === 'student'),
    [state?.participants],
  );
  const handRaises = useMemo(
    () => students.filter((participant) => participant.handRaised),
    [students],
  );
  const whispers = useMemo(() => state?.whispers ?? [], [state?.whispers]);
  const forwardedHands = useMemo(
    () => state?.forwardedHands ?? [],
    [state?.forwardedHands],
  );
  const groupCards = useMemo(
    () => deriveGroupCards(state, classGroups),
    [state, classGroups],
  );
  const localGroupCards = useMemo(
    () =>
      ownClassGroupId
        ? groupCards.filter((card) => card.classGroupId === ownClassGroupId)
        : groupCards,
    [groupCards, ownClassGroupId],
  );
  const stage = useMemo<ClassroomControllerStage>(
    () => ({
      mode: stageMode,
      projectedGroup: state?.projectedGroupWork ?? null,
      groupProgressGrid: groupCards,
    }),
    [stageMode, state?.projectedGroupWork, groupCards],
  );

  const send = (input.send ?? ws.send) as (
    type: string,
    payload: unknown,
    clientMutationId?: string,
  ) => string | undefined;
  const actions = useMemo<ClassroomControllerActions>(() => {
    const authToken = () => sessionToken ?? getToken();
    return {
      gotoBlock: (blockId) => send('control.goto_block', { blockId }),
      setStageMode,
      linkClass: async (inputArg) => {
        if (inputArg && 'inviteCode' in inputArg && typeof inputArg.inviteCode === 'string') {
          return apiClient.joinBridge(inputArg as JoinBridgeInput, authToken());
        }
        return apiClient.createBridgeInvite(
          sessionId,
          (inputArg ?? {}) as CreateBridgeInviteInput,
          authToken(),
        );
      },
      leaveBridge: (classGroupId) =>
        apiClient.leaveBridge(sessionId, classGroupId ?? ownClassGroupId ?? undefined, authToken()),
      handoffLead: (classGroupId) =>
        send('bridge.handoff_lead', { classGroupId }),
      reclaimLead: () => send('bridge.reclaim_lead', {}),
      grantSpeak: (classGroupId, allowed = true, participantId) =>
        send('bridge.grant_speak', {
          ...(classGroupId ? { classGroupId } : {}),
          ...(participantId ? { participantId } : {}),
          allowed,
        }),
      requestSpeak: (classGroupId, participantId, note) =>
        send('bridge.request_speak', {
          ...(classGroupId ? { classGroupId } : {}),
          ...(participantId ? { participantId } : {}),
          ...(note ? { note } : {}),
        }),
      cancelSpeak: (classGroupId) =>
        send('bridge.cancel_speak', classGroupId ? { classGroupId } : {}),
      emergencyInterrupt: (classGroupId, reason) =>
        send('bridge.emergency_interrupt', {
          ...(classGroupId ? { classGroupId } : {}),
          confirmed: true,
          ...(reason ? { reason } : {}),
        }),
      toggleClassLock: (classGroupId, locked, lockedAll) =>
        send('bridge.set_class_lock', {
          ...(classGroupId ? { classGroupId } : {}),
          ...(locked !== undefined ? { locked } : {}),
          ...(lockedAll !== undefined ? { lockedAll } : {}),
        }),
      toggleLocalPractice: (classGroupId, paused) =>
        send('bridge.toggle_local_practice', {
          ...(classGroupId ? { classGroupId } : {}),
          ...(paused !== undefined ? { paused } : {}),
        }),
      projectGroup: (card) =>
        send('bridge.project_group_work', {
          ...(card as Record<string, unknown>),
          ...('groupId' in card && card.groupId ? { groupId: card.groupId } : {}),
        }),
      clearGroupProjection: () => send('bridge.clear_group_projection', {}),
      sendWhisper: (message, isQuickAlert) =>
        send('bridge.send_whisper', {
          message,
          ...(isQuickAlert !== undefined ? { isQuickAlert } : {}),
        }),
      forwardHand: (participantId, action, question) =>
        send('bridge.forward_hand', {
          ...(participantId ? { participantId } : {}),
          ...(action ? { action } : {}),
          ...(question ? { question } : {}),
        }),
      refreshBridge: () => apiClient.getBridgeState(sessionId, authToken()),
    };
  }, [send, sessionId, sessionToken, ownClassGroupId]);

  return {
    state,
    connection: ws.connection,
    connected: input.connected ?? ws.connected,
    session,
    classGroups,
    ownGroup: ownGroup ?? null,
    groupCards,
    localGroupCards,
    stage,
    students,
    handRaises,
    whispers,
    forwardedHands,
    submissions: state?.submissions ?? [],
    media,
    actions,
  };
}
