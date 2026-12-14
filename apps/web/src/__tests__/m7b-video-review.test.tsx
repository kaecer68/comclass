import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../lib/auth-context.js';
import type { AuthContextValue } from '../lib/auth-context.js';
import { ToastProvider } from '@comclass/ui';
import type { MakeupAssignment, PlaybackSession, VideoRecording } from '@comclass/contracts';

vi.mock('hls.js', () => ({
  default: class {
    static isSupported() {
      return false;
    }
  },
}));

const recordings: VideoRecording[] = [
  {
    id: 'v1',
    sessionId: 's1',
    courseId: 'c1',
    title: '牛頓第二定律',
    status: 'ready',
    source: 'livekit_egress',
    durationSeconds: 600,
    sizeBytes: 0,
    captionsStatus: 'ready',
    publishedSchool: true,
    error: null,
    createdAt: '2026-12-10T00:00:00.000Z',
    readyAt: '2026-12-10T00:10:00.000Z',
    expiresAt: null,
  },
];
const assignments: MakeupAssignment[] = [
  {
    id: 'm1',
    recordingId: 'v1',
    studentId: 'u1',
    status: 'assigned',
    requiredSeconds: 540,
    watchedSeconds: 120,
    completedAt: null,
    createdAt: '2026-12-10T00:10:00.000Z',
    recordingTitle: '牛頓第二定律',
  },
];
const playback: PlaybackSession = {
  url: '/api/v1/videos/v1/hls/index.m3u8?token=abc',
  captions: [
    {
      language: 'zh-TW',
      status: 'ready',
      url: '/api/v1/videos/v1/captions/zh-TW.vtt?token=abc',
    },
  ],
  expiresAt: '2026-12-10T12:00:00.000Z',
};

vi.mock('../lib/api-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api-client.js')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      listMyRecordings: vi.fn(async () => ({ recordings })),
      listMyMakeup: vi.fn(async () => ({ assignments })),
      createPlaybackSession: vi.fn(async () => playback),
      updateVideoProgress: vi.fn(async () => assignments[0]),
    },
  };
});

describe('M7B 課後回放介面', () => {
  beforeEach(() => {
    sessionStorage.setItem('comclass.token', 'test-token');
    Object.defineProperty(HTMLMediaElement.prototype, 'canPlayType', {
      configurable: true,
      value: () => 'maybe',
    });
  });

  it('列表顯示已發布錄影與補課進度', async () => {
    const { StudentReviewPage } = await import('../pages/student/StudentReviewPage.js');
    const auth: AuthContextValue = {
      user: {
        id: 'u1',
        orgId: 'org-1',
        email: 'student@example.tw',
        displayName: '學生',
        role: 'student',
      },
      org: null,
      loading: false,
      error: null,
      refresh: async () => {},
      logout: vi.fn(),
    };
    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider value={auth}>
            <StudentReviewPage />
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>,
    );
    expect((await screen.findAllByText('牛頓第二定律')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/補課 待補課/)).toBeInTheDocument();
    // 徽章與播放器都用錄影長度為基準：已看 120 秒／600 秒 = 20%
    expect(screen.getByText('已看 20%')).toBeInTheDocument();
    await waitFor(() => {
      const video = document.querySelector('video');
      expect(video?.getAttribute('src')).toContain('/hls/index.m3u8?token=abc');
    });
    expect(document.querySelector('track')?.getAttribute('src')).toContain('zh-TW.vtt');
    // 播放器會把既有的補課指派資料轉成完成百分比與達標門檻
    expect(screen.getByText('已完成 20%，達 90% 即完成補課')).toBeInTheDocument();
  });
});
