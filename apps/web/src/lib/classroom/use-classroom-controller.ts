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
  stage: ClassroomControllerStage;
  students: ProjectedParticipant[];
  handRaises: ProjectedParticipant[];
  whispers: ProjectedWhisper[];
  forwardedHands: ForwardedHand[];
  submissions: NonNullable<ProjectedRoomState['submissions']>;
  media: ClassroomControllerMedia;
  actions: ClassroomControllerActions;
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
  const ws = useSessionWs({
    sessionId,
    token: wsToken,
    enabled,
    initialConnected,
    onConnectionChange: input.onConnectionChange,
  });
  const state = ws.state;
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
      screenLocked: Boolean(ownGroup?.studentsLocked ?? state?.screenLocked),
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
  const stage = useMemo<ClassroomControllerStage>(
    () => ({
      mode: stageMode,
      projectedGroup: state?.projectedGroupWork ?? null,
      groupProgressGrid: state?.groupProgressGrid ?? [],
    }),
    [stageMode, state?.projectedGroupWork, state?.groupProgressGrid],
  );

  const send = ws.send;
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
    connected: ws.connected,
    session,
    classGroups,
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
