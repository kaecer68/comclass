import { useEffect, useState } from 'react';
import type { RoomTimer } from '@comclass/contracts';

export function formatRemaining(endsAtMs: number, nowMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function useCountdown(timer: RoomTimer | null): string | null {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!timer?.running) return;
    const interval = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [timer?.running, timer?.endsAtMs]);

  return timer ? formatRemaining(timer.endsAtMs, Date.now()) : null;
}
