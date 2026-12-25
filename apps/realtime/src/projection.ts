import type {
  BridgeClassGroup,
  GroupWorkCard,
  InternalParticipant,
  InternalRoomState,
  LessonBlock,
  ProjectedFieldGuest,
  ProjectedFlippedPresenter,
  ProjectedParticipant,
  ProjectedRoomState,
  ProjectedSubmission,
  ProjectedWhisper,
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
    classGroupId: participant.classGroupId ?? null,
    memberOrgId: participant.memberOrgId ?? null,
    inPhysicalRoom: participant.inPhysicalRoom,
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

function classGroupOf(
  state: InternalRoomState,
  classGroupId: string | null | undefined,
): BridgeClassGroup | undefined {
  if (!classGroupId) return undefined;
  return state.classGroups?.find((group) => group.classGroupId === classGroupId);
}

function orgIdOf(state: InternalRoomState, participant: InternalParticipant): string {
  return (
    participant.memberOrgId ??
    classGroupOf(state, participant.classGroupId)?.memberOrgId ??
    state.orgId
  );
}

function isCrossSchool(
  state: InternalRoomState,
  participant: InternalParticipant,
  viewer: InternalParticipant,
): boolean {
  if (participant.participantId === viewer.participantId) return false;
  const participantOrg = orgIdOf(state, participant);
  const viewerOrg = orgIdOf(state, viewer);
  return participantOrg !== viewerOrg;
}

function schoolPrefix(state: InternalRoomState, participant: InternalParticipant): string {
  const group = classGroupOf(state, participant.classGroupId);
  if (!group) return '跨校';
  const first = group.classLabel.trim().split(/\s+/)[0];
  return first || group.classLabel;
}

function anonymousParticipantLabel(
  state: InternalRoomState,
  participant: InternalParticipant,
): string {
  const roleLabel = participant.role === 'student' ? '學生' : '參與者';
  return `${schoolPrefix(state, participant)}・${roleLabel} ${participant.anonAlias}`;
}

function projectedClassGroups(state: InternalRoomState): BridgeClassGroup[] {
  const groups = state.classGroups ?? [];
  return groups.map((group) => {
    const connectedCount = allParticipants(state).filter(
      (participant) => participant.classGroupId === group.classGroupId && participant.connected,
    ).length;
    return {
      ...group,
      connectedCount: connectedCount || group.connectedCount,
    };
  });
}

function sanitizeGroupCard(
  state: InternalRoomState,
  card: GroupWorkCard,
  viewer: InternalParticipant,
): GroupWorkCard {
  const group = classGroupOf(state, card.classGroupId);
  const cross = group ? orgIdOf(state, viewer) !== group.memberOrgId : false;
  if (!cross) return card;
  if (card.displayLabel.includes('匿名小組')) return card;
  return {
    ...card,
    displayLabel: `匿名小組 #${card.groupId.slice(-2).toUpperCase()}`,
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
  const groups = projectedClassGroups(state);
  const bridgeActive = groups.length > 1;
  // P0-1：外景訪客（含候診中）不得混入一般參與者清單，僅透過 fieldGuest 投影曝露。
  const fieldGuests = state.fieldGuests ?? [];
  const fieldGuestIds = new Set(fieldGuests.map((guest) => guest.guestId));
  const visibleParticipants = allParticipants(state).filter(
    (participant) =>
      !fieldGuestIds.has(participant.participantId) ||
      participant.participantId === viewer.participantId,
  );

  let participants: ProjectedParticipant[];
  if (isTeacher) {
    participants = visibleParticipants.map((participant) => {
      const cross = isCrossSchool(state, participant, viewer);
      const label = cross ? anonymousParticipantLabel(state, participant) : participant.displayName;
      const ownClass =
        role === 'lead' ||
        !viewer.classGroupId ||
        participant.classGroupId === viewer.classGroupId ||
        !participant.classGroupId;
      const hideHand = role === 'co_teacher' && !ownClass;
      return toProjectedParticipant(
        participant,
        label,
        participant.participantId === viewer.participantId,
        hideHand,
      );
    });
  } else if (role === 'student' || role === 'field') {
    participants = [
      toProjectedParticipant(viewer, viewer.anonAlias, true, false),
    ];
  } else {
    participants = visibleParticipants.map((participant) =>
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
      Object.values(block).map((submission) => {
        const author = state.participants[submission.participantId];
        const label = author
          ? isCrossSchool(state, author, viewer)
            ? anonymousParticipantLabel(state, author)
            : author.displayName
          : '學生';
        return projectSubmission(submission, label);
      }),
    );
  } else if (role === 'student' || role === 'field') {
    const mine = state.submissionsByBlock[state.activeBlockId]?.[viewer.participantId];
    if (mine) {
      mySubmission = projectSubmission(mine, viewer.anonAlias);
    }
  }

  const showFieldTask = role === 'lead' || role === 'field' || role === 'projector';
  const showFieldAssets = role === 'lead' || role === 'projector';
  const viewerGroup = classGroupOf(state, viewer.classGroupId);
  const effectiveScreenLocked =
    role === 'student' || role === 'field'
      ? Boolean(state.screenLocked || viewerGroup?.studentsLocked)
      : state.screenLocked;
  const showWhispers = isTeacher && bridgeActive;
  const projectedGroupWork =
    state.projectedGroupWork === undefined
      ? undefined
      : state.projectedGroupWork === null
        ? null
        : sanitizeGroupCard(state, state.projectedGroupWork, viewer);
  const groupProgressGrid = isTeacher
    ? state.groupProgressGrid?.map((card) => sanitizeGroupCard(state, card, viewer))
    : undefined;
  const whispers: ProjectedWhisper[] | undefined = showWhispers
    ? (state.whispers ?? [])
    : undefined;
  const nowMs = Date.now();
  const activeFieldGuests = fieldGuests.filter(
    (guest) => guest.status !== 'disconnected' && guest.expiresAtMs > nowMs,
  );
  const waitingFieldGuests = activeFieldGuests.filter(
    (guest) => guest.status === 'waiting_preview',
  );
  const approvedFieldGuest =
    activeFieldGuests.find((guest) => guest.status === 'approved_on_stage') ?? null;
  const selfFieldGuest =
    role === 'field'
      ? fieldGuests.find((guest) => guest.guestId === viewer.participantId)
      : undefined;
  let fieldGuestProjection: ProjectedFieldGuest | undefined;
  if (role === 'lead') {
    fieldGuestProjection = {
      waiting: waitingFieldGuests.map((guest) => ({
        guestId: guest.guestId,
        guestLabel: guest.guestLabel,
        livekitIdentity: guest.livekitIdentity,
        status: guest.status,
        createdAtMs: guest.createdAtMs,
        expiresAtMs: guest.expiresAtMs,
      })),
      approved: approvedFieldGuest
        ? {
            guestId: approvedFieldGuest.guestId,
            guestLabel: approvedFieldGuest.guestLabel,
            livekitIdentity: approvedFieldGuest.livekitIdentity,
            status: 'approved_on_stage',
            approvedAtMs: approvedFieldGuest.approvedAtMs ?? null,
          }
        : null,
    };
  } else if (role === 'projector') {
    if (approvedFieldGuest) {
      fieldGuestProjection = {
        approved: {
          guestLabel: approvedFieldGuest.guestLabel,
          livekitIdentity: approvedFieldGuest.livekitIdentity,
          status: 'approved_on_stage',
        },
      };
    }
  } else if (selfFieldGuest) {
    fieldGuestProjection = {
      selfStatus: selfFieldGuest.status,
      approved:
        approvedFieldGuest && approvedFieldGuest.guestId === selfFieldGuest.guestId
          ? { guestLabel: selfFieldGuest.guestLabel, status: 'approved_on_stage' }
          : null,
    };
  } else if (approvedFieldGuest) {
    // student / observer / co_teacher：僅見匿名核准狀態與顯示標籤，絕不含 guestId 或推流識別碼。
    fieldGuestProjection = {
      approved: {
        guestLabel: approvedFieldGuest.guestLabel,
        status: 'approved_on_stage',
      },
    };
  }

  let flippedPresenterProjection: ProjectedFlippedPresenter | null = null;
  if (state.flippedPresenter) {
    const presenter = state.participants[state.flippedPresenter.participantId];
    if (presenter) {
      if (isTeacher) {
        flippedPresenterProjection = {
          participantId: presenter.participantId,
          displayLabel: presenter.displayName,
          grantedAtMs: state.flippedPresenter.grantedAtMs,
        };
      } else if (role === 'student') {
        flippedPresenterProjection = {
          displayLabel: presenter.anonAlias,
          grantedAtMs: state.flippedPresenter.grantedAtMs,
          isSelf: presenter.participantId === viewer.participantId,
        };
      } else {
        flippedPresenterProjection = {
          displayLabel: presenter.anonAlias,
          grantedAtMs: state.flippedPresenter.grantedAtMs,
        };
      }
    }
  }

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
    ...(fieldGuestProjection ? { fieldGuest: fieldGuestProjection } : {}),
    flippedPresenter: flippedPresenterProjection,
    blocksSummary: state.blocks.map((block) => ({
      id: block.id,
      title: block.title,
      type: block.type,
      phase: block.phase,
      order: block.order,
    })),
    screenLocked: effectiveScreenLocked,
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
    bridgeActive,
    ...(groups.length > 0 ? { classGroups: groups } : {}),
    ...(state.leadClassGroupId !== undefined
      ? { leadClassGroupId: state.leadClassGroupId }
      : groups.find((group) => group.isCurrentLead)
        ? { leadClassGroupId: groups.find((group) => group.isCurrentLead)!.classGroupId }
        : {}),
    ...(state.activeSpeakerClassGroupId !== undefined
      ? { activeSpeakerClassGroupId: state.activeSpeakerClassGroupId }
      : {}),
    ...(projectedGroupWork !== undefined ? { projectedGroupWork } : {}),
    ...(groupProgressGrid !== undefined ? { groupProgressGrid } : {}),
    ...(whispers !== undefined ? { whispers } : {}),
    ...(isTeacher && state.forwardedHands ? { forwardedHands: state.forwardedHands } : {}),
  };
}
