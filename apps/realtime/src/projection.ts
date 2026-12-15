import type {
  InternalParticipant,
  InternalRoomState,
  LessonBlock,
  ProjectedParticipant,
  ProjectedRoomState,
  ProjectedSubmission,
  Spotlight,
} from '@comclass/contracts';

function stripQuizAnswers(block: LessonBlock): LessonBlock {
  if (block.type !== 'quiz') return block;
  const questions = block.payload.questions.map((question) => {
    if (question.kind === 'single_choice') {
      const { correctIndex: _correctIndex, ...rest } = question;
      return rest;
    }
    if (question.kind === 'multi_choice') {
      const { correctIndexes: _correctIndexes, ...rest } = question;
      return rest;
    }
    const { acceptedAnswers: _acceptedAnswers, ...rest } = question;
    return rest;
  });
  return { ...block, payload: { ...block.payload, questions } } as unknown as LessonBlock;
}

function sanitizeBlock(block: LessonBlock, stripTeacherNotes: boolean): LessonBlock {
  const copy = structuredClone(block) as LessonBlock & {
    teacherOnlyNotes?: string;
    payload?: Record<string, unknown>;
  };
  if (stripTeacherNotes) {
    delete copy.teacherOnlyNotes;
    if (copy.type === 'presentation' && copy.payload) {
      delete copy.payload.speakerNotes;
    }
    return stripQuizAnswers(copy);
  }
  return copy;
}

function toProjectedParticipant(
  participant: InternalParticipant,
  displayName: string,
  isSelf: boolean,
  hideHand: boolean,
): ProjectedParticipant {
  return {
    participantId: participant.participantId,
    displayName,
    anonAlias: participant.anonAlias,
    role: participant.role,
    groupId: participant.groupId ?? null,
    connected: participant.connected,
    handRaised: hideHand ? false : participant.handRaised,
    speakingAllowed: hideHand ? false : (participant.speakingAllowed ?? false),
    speakingRequested: hideHand ? false : (participant.speakingRequested ?? false),
    isSelf,
  };
}

function allParticipants(state: InternalRoomState): InternalParticipant[] {
  return Object.values(state.participants);
}

function findSpotlight(state: InternalRoomState): Spotlight | null {
  if (!state.spotlightSubmissionId) return null;
  for (const block of Object.values(state.submissionsByBlock)) {
    for (const submission of Object.values(block)) {
      if (submission.submissionId !== state.spotlightSubmissionId) continue;
      const author = state.participants[submission.participantId];
      return {
        submissionId: submission.submissionId,
        authorLabel: author?.anonAlias ?? 'S-??',
        answers: submission.answers,
      };
    }
  }
  return null;
}

function projectSubmission(
  submission: { submissionId: string; blockId: string; participantId: string; answers: Record<string, unknown> },
  label: string,
): ProjectedSubmission {
  return {
    submissionId: submission.submissionId,
    blockId: submission.blockId,
    participantId: submission.participantId,
    authorLabel: label,
    answers: submission.answers,
  };
}

export function projectStateForRole(
  state: InternalRoomState,
  viewer: InternalParticipant,
): ProjectedRoomState {
  const role = viewer.role;
  const isTeacher = role === 'lead' || role === 'co_teacher';
  const stripNotes =
    role === 'projector' || role === 'observer' || role === 'student' || role === 'field';
  const activeBlock = state.blocks.find((block) => block.id === state.activeBlockId);
  const safeActiveBlock = activeBlock ? sanitizeBlock(activeBlock, stripNotes) : null;

  let participants: ProjectedParticipant[];
  if (isTeacher) {
    participants = allParticipants(state).map((participant) =>
      toProjectedParticipant(
        participant,
        participant.displayName,
        participant.participantId === viewer.participantId,
        false,
      ),
    );
  } else if (role === 'student' || role === 'field') {
    participants = [
      toProjectedParticipant(viewer, viewer.anonAlias, true, false),
    ];
  } else {
    participants = allParticipants(state).map((participant) =>
      toProjectedParticipant(
        participant,
        participant.anonAlias,
        participant.participantId === viewer.participantId,
        true,
      ),
    );
  }

  let submissions: ProjectedSubmission[] | undefined;
  let mySubmission: ProjectedSubmission | undefined;
  if (isTeacher) {
    submissions = Object.values(state.submissionsByBlock).flatMap((block) =>
      Object.values(block).map((submission) =>
        projectSubmission(
          submission,
          state.participants[submission.participantId]?.displayName ?? '學生',
        ),
      ),
    );
  } else if (role === 'student' || role === 'field') {
    const mine = state.submissionsByBlock[state.activeBlockId]?.[viewer.participantId];
    if (mine) {
      mySubmission = projectSubmission(mine, viewer.anonAlias);
    }
  }

  // 任務卡：lead / field / projector 可見；素材瀑布流：lead / projector（學生 0 曝光）
  const showFieldTask = role === 'lead' || role === 'field' || role === 'projector';
  const showFieldAssets = role === 'lead' || role === 'projector';

  return {
    sessionId: state.sessionId,
    viewerRole: role,
    status: state.status,
    deliveryMode: state.deliveryMode,
    auditPolicy: state.auditPolicy,
    version: state.version,
    activeBlockId: state.activeBlockId,
    activeBlock: safeActiveBlock,
    ...(showFieldTask ? { fieldTask: state.fieldTask } : {}),
    ...(showFieldAssets ? { fieldAssets: state.fieldAssets } : {}),
    blocksSummary: state.blocks.map((block) => ({
      id: block.id,
      title: block.title,
      type: block.type,
      phase: block.phase,
      order: block.order,
    })),
    screenLocked: state.screenLocked,
    projectorAnonymous: state.projectorAnonymous,
    projectorView: state.projectorView,
    spotlight: findSpotlight(state),
    timer: state.timer,
    observerCount: role === 'student' || role === 'field' ? 0 : state.observerCount,
    participants,
    ...(submissions === undefined ? {} : { submissions }),
    ...(mySubmission === undefined ? {} : { mySubmission }),
    myHandRaised: viewer.handRaised,
    myGroupId: viewer.groupId ?? null,
    lastCommandAtMs: state.lastCommandAtMs,
    ...(role === 'lead' || role === 'co_teacher' || role === 'projector'
      ? { joinCode: state.joinCode, pairingCode: state.pairingCode }
      : {}),
  };
}
