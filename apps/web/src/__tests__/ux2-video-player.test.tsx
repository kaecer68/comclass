import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { MakeupAssignment, PlaybackSession } from '@comclass/contracts';
import { VideoPlayer } from '../components/VideoPlayer.js';
import type { MakeupProgress } from '../components/VideoPlayer.js';

vi.mock('hls.js', () => ({
  default: class {
    static isSupported() {
      return false;
    }
  },
}));

const playback: PlaybackSession = {
  url: '/api/v1/videos/v1/hls/index.m3u8?token=abc',
  captions: [],
  expiresAt: '2026-12-10T12:00:00.000Z',
};

const assignment: MakeupAssignment = {
  id: 'm1',
  recordingId: 'v1',
  studentId: 'u1',
  status: 'watched',
  requiredSeconds: 540,
  watchedSeconds: 300,
  completedAt: null,
  createdAt: '2026-12-10T00:10:00.000Z',
  recordingTitle: '牛頓第二定律',
};

vi.mock('../lib/api-client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api-client.js')>();
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      createPlaybackSession: vi.fn(async () => playback),
      updateVideoProgress: vi.fn(async () => assignment),
    },
  };
});

async function renderPlayer(makeup?: MakeupProgress) {
  render(<VideoPlayer recordingId="v1" title="牛頓第二定律" makeup={makeup} />);
  const video = (await screen.findByLabelText('牛頓第二定律')) as HTMLVideoElement;
  // 影片元素雖在 playback resolve 後就出現，但 src 設定與 timeupdate listener
  // 掛載都在同一個 passive effect 裡；等 src 真的寫入才代表播放器已就緒。
  await waitFor(() => expect(video.getAttribute('src')).toBe(playback.url));
  return video;
}

describe('UX-2 課後回放播放器', () => {
  beforeEach(() => {
    sessionStorage.setItem('comclass.token', 'test-token');
    Object.defineProperty(HTMLMediaElement.prototype, 'canPlayType', {
      configurable: true,
      value: () => 'maybe',
    });
  });

  it('提供 0.75 倍到 2 倍的倍速選項並顯示目前倍速', async () => {
    await renderPlayer();
    const select = screen.getByLabelText('倍速') as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      '0.75',
      '1',
      '1.25',
      '1.5',
      '2',
    ]);
    expect(screen.getByText('目前倍速 1x')).toBeInTheDocument();
  });

  it('切換倍速會套用 playbackRate 且保留播放進度', async () => {
    const video = await renderPlayer();
    video.currentTime = 120;
    fireEvent.change(screen.getByLabelText('倍速'), { target: { value: '1.25' } });
    await waitFor(() => expect(video.playbackRate).toBe(1.25));
    expect(video.currentTime).toBe(120);
    expect(screen.getByText('目前倍速 1.25x')).toBeInTheDocument();
  });

  it('後退與快轉 10 秒會夾在 0 與錄影長度之間', async () => {
    const video = await renderPlayer();
    Object.defineProperty(video, 'duration', { configurable: true, value: 600 });
    video.currentTime = 5;
    fireEvent.click(screen.getByRole('button', { name: '後退 10 秒' }));
    expect(video.currentTime).toBe(0);
    video.currentTime = 595;
    fireEvent.click(screen.getByRole('button', { name: '快轉 10 秒' }));
    expect(video.currentTime).toBe(600);
  });

  it('跳轉時維持原本的播放狀態', async () => {
    const video = await renderPlayer();
    Object.defineProperty(video, 'duration', { configurable: true, value: 600 });
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
    video.currentTime = 100;
    fireEvent.click(screen.getByRole('button', { name: '快轉 10 秒' }));
    expect(video.currentTime).toBe(110);
    expect(video.paused).toBe(false);
  });

  it('顯示補課完成百分比與達標門檻', async () => {
    await renderPlayer({ watchedSeconds: 270, requiredSeconds: 540, durationSeconds: 600 });
    expect(await screen.findByText('已完成 45%，達 90% 即完成補課')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '補課完成進度' })).toHaveAttribute(
      'aria-valuenow',
      '45',
    );
  });

  it('達到門檻後顯示補課已完成', async () => {
    await renderPlayer({ watchedSeconds: 540, requiredSeconds: 540, durationSeconds: 600 });
    expect(await screen.findByText('補課已完成')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '補課完成進度' })).toHaveAttribute(
      'aria-valuenow',
      '90',
    );
  });

  it('沒有補課資料時不顯示補課進度區塊', async () => {
    await renderPlayer();
    expect(screen.queryByRole('progressbar', { name: '補課完成進度' })).toBeNull();
  });

  it('回報觀看進度後會更新補課百分比', async () => {
    const video = await renderPlayer({ watchedSeconds: 120, requiredSeconds: 540, durationSeconds: 600 });
    video.currentTime = 300;
    fireEvent(video, new Event('timeupdate'));
    expect(await screen.findByText('已完成 50%，達 90% 即完成補課')).toBeInTheDocument();
  });
});
