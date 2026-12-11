import { describe, expect, it } from 'vitest';
import { accumulateWatchProgress, requiredMakeupSeconds } from '../video.js';

describe('補課進度', () => {
  it('跳播不會一次累積全部位置', () => {
    const result = accumulateWatchProgress({
      durationSeconds: 600,
      watchedSeconds: 0,
      lastPositionSeconds: 0,
      positionSeconds: 600,
      elapsedSeconds: 1,
    });
    expect(result.watchedSeconds).toBe(3);
    expect(result.lastPositionSeconds).toBe(600);
  });

  it('按時間前進會累積且不超過影片長度', () => {
    const result = accumulateWatchProgress({
      durationSeconds: 600,
      watchedSeconds: 30,
      lastPositionSeconds: 30,
      positionSeconds: 60,
      elapsedSeconds: 31,
    });
    expect(result.watchedSeconds).toBe(60);
    const capped = accumulateWatchProgress({
      durationSeconds: 600,
      watchedSeconds: 590,
      lastPositionSeconds: 590,
      positionSeconds: 600,
      elapsedSeconds: 31,
    });
    expect(capped.watchedSeconds).toBe(600);
  });

  it('短片完成門檻不超過影片長度', () => {
    expect(requiredMakeupSeconds(58)).toBe(58);
    expect(requiredMakeupSeconds(600)).toBe(540);
  });
});
