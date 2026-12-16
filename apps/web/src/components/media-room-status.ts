export type TeacherMediaPresence = 'absent' | 'joined' | 'publishing';

type TeacherParticipant = {
  metadata?: string;
  isCameraEnabled?: boolean;
  isMicrophoneEnabled?: boolean;
};

export function isTeacherParticipant(
  participant: { metadata?: string },
): boolean {
  if (!participant.metadata) return false;
  try {
    const metadata = JSON.parse(participant.metadata) as { role?: unknown };
    return metadata.role === 'lead' || metadata.role === 'co_teacher';
  } catch {
    return false;
  }
}

export function teacherMediaPresence(
  participants: Iterable<TeacherParticipant>,
): TeacherMediaPresence {
  let present = false;
  for (const participant of participants) {
    if (!isTeacherParticipant(participant)) continue;
    present = true;
    if (participant.isCameraEnabled || participant.isMicrophoneEnabled) {
      return 'publishing';
    }
  }
  return present ? 'joined' : 'absent';
}

export function viewerMediaStatusText(presence: TeacherMediaPresence): string {
  if (presence === 'absent') {
    return '等待老師加入視訊；老師上線後會自動顯示。';
  }
  if (presence === 'joined') {
    return '老師已加入視訊，正在等待老師開啟攝影機／麥克風。';
  }
  return '老師已在視訊中；你目前是旁聽，若要發言請按「申請開麥發言」。';
}

export function mediaRoomStatusText(input: {
  stage: 'idle' | 'joined';
  canPublish: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  teacherPresence: TeacherMediaPresence;
}): string {
  if (input.stage !== 'joined') {
    return '加入後會等待老師上線；老師發布攝影機／麥克風時會自動顯示。';
  }
  if (!input.canPublish) return viewerMediaStatusText(input.teacherPresence);
  if (input.micEnabled && input.cameraEnabled) {
    return '已發布攝影機與麥克風；錄影會錄下這個房間。';
  }
  if (input.cameraEnabled) return '已發布攝影機；麥克風關閉。';
  if (input.micEnabled) return '已發布麥克風；攝影機關閉。';
  return '你已取得開麥權限，可以自己開啟麥克風或攝影機。';
}
