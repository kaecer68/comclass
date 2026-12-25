import { useEffect, useRef, useState } from 'react';

/** 匯出狀態輪詢間隔（毫秒） */
export const EXPORT_POLL_INTERVAL_MS = 3000;

/** 匯出狀態輪詢上限（20 次 × 3 秒 = 60 秒） */
export const EXPORT_POLL_MAX_ATTEMPTS = 20;

export type PollableExportStatus = 'pending' | 'processing' | 'ready' | 'failed';

export type ExportPollingPhase = 'idle' | 'polling' | 'ready' | 'failed';

export interface UseExportPollingOptions<T> {
  /** 匯出紀錄編號；null 時不輪詢 */
  exportId: string | null;
  /** 查詢單一匯出紀錄狀態 */
  fetchStatus: (exportId: string) => Promise<T>;
  /** 從回應取出狀態 */
  statusOf: (data: T) => PollableExportStatus;
  /** 每次取得新資料時回呼 */
  onData?: (data: T) => void;
  intervalMs?: number;
  maxAttempts?: number;
}

export interface ExportPollingResult<T> {
  data: T | null;
  phase: ExportPollingPhase;
  timedOut: boolean;
}

/**
 * 匯出狀態輪詢 hook（成果報告與紙本複習卷共用）。
 *
 * - 使用單一 setTimeout 遞迴排程，不使用 setInterval 堆疊。
 * - 卸載、exportId 改變或狀態結束時清除計時器。
 * - 上限 60 秒後停止並回報 timedOut。
 */
export function useExportPolling<T>({
  exportId,
  fetchStatus,
  statusOf,
  onData,
  intervalMs = EXPORT_POLL_INTERVAL_MS,
  maxAttempts = EXPORT_POLL_MAX_ATTEMPTS,
}: UseExportPollingOptions<T>): ExportPollingResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [phase, setPhase] = useState<ExportPollingPhase>('idle');
  const [timedOut, setTimedOut] = useState(false);
  const [tick, setTick] = useState(0);
  const fetchRef = useRef(fetchStatus);
  const statusRef = useRef(statusOf);
  const onDataRef = useRef(onData);

  useEffect(() => {
    fetchRef.current = fetchStatus;
    statusRef.current = statusOf;
    onDataRef.current = onData;
  }, [fetchStatus, statusOf, onData]);

  useEffect(() => {
    setData(null);
    setTimedOut(false);
    setTick(0);
    setPhase(exportId ? 'polling' : 'idle');
  }, [exportId]);

  useEffect(() => {
    if (!exportId || phase !== 'polling') return;
    if (tick >= maxAttempts) {
      setTimedOut(true);
      setPhase('failed');
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const next = await fetchRef.current(exportId);
        if (cancelled) return;
        setData(next);
        onDataRef.current?.(next);
        const nextStatus = statusRef.current(next);
        if (nextStatus === 'ready') {
          setPhase('ready');
          return;
        }
        if (nextStatus === 'failed') {
          setPhase('failed');
          return;
        }
        setTick((value) => value + 1);
      } catch {
        if (!cancelled) setTick((value) => value + 1);
      }
    }, intervalMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [exportId, phase, tick, intervalMs, maxAttempts]);

  return { data, phase, timedOut };
}
