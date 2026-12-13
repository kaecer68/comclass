import { describe, expect, it } from 'vitest';
import {
  isTeacherParticipant,
  teacherMediaPresence,
  viewerMediaStatusText,
} from '../components/media-room-status.js';

function participant(role: string, camera = false, microphone = false) {
  return {
    metadata: JSON.stringify({ role }),
    isCameraEnabled: camera,
    isMicrophoneEnabled: microphone,
  };
}

describe('課堂音視訊教師狀態', () => {
  it('只把 lead 與 co_teacher 視為教師', () => {
    expect(isTeacherParticipant(participant('lead'))).toBe(true);
    expect(isTeacherParticipant(participant('co_teacher'))).toBe(true);
    expect(isTeacherParticipant(participant('student'))).toBe(false);
  });

  it('沒有教師在房間時回傳 absent', () => {
    expect(teacherMediaPresence([participant('student', true, true)])).toBe('absent');
  });

  it('教師已加入但未發布時回傳 joined', () => {
    expect(teacherMediaPresence([participant('lead')])).toBe('joined');
  });

  it('教師發布攝影機或麥克風時回傳 publishing', () => {
    expect(teacherMediaPresence([participant('co_teacher', false, true)])).toBe(
      'publishing',
    );
    expect(teacherMediaPresence([participant('lead', true, false)])).toBe('publishing');
  });

  it('等待、已加入、已發布有不同提示', () => {
    expect(viewerMediaStatusText('absent')).toContain('等待老師加入');
    expect(viewerMediaStatusText('joined')).toContain('等待老師開啟');
    expect(viewerMediaStatusText('publishing')).toContain('老師已在音視訊中');
  });
});
