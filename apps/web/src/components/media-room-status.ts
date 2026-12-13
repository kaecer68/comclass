import type { RemoteParticipant } from 'livekit-client';

export type TeacherMediaPresence = 'absent' | 'joined' | 'publishing';

type TeacherParticipant = Pick<
  RemoteParticipant,
  'metadata' | 'isCameraEnabled' | 'isMicrophoneEnabled'
>;

export function isTeacherParticipant(
  participant: Pick<RemoteParticipant, 'metadata'>,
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
    return '等待老師加入音視訊；老師上線後會自動顯示。';
  }
  if (presence === 'joined') {
    return '老師已加入音視訊，正在等待老師開啟攝影機／麥克風。';
  }
  return '老師已在音視訊中；你目前是旁聽，若要發言請按「請求發言」。';
}
