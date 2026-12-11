export interface Sample {
  ms: number;
  status: number | null;
  ok: boolean;
  error?: string;
}

export interface Summary {
  samples: number;
  succeeded: number;
  failed: number;
  failureRate: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
  statuses: Record<string, number>;
  failureReasons: Record<string, number>;
}

/** nearest-rank percentile（只用成功樣本算延遲；失敗率另有欄位）。 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export function summarize(samples: Sample[]): Summary {
  const successful = samples.filter((sample) => sample.ok).map((sample) => sample.ms);
  const statuses: Record<string, number> = {};
  const failureReasons: Record<string, number> = {};
  for (const sample of samples) {
    const key = sample.status === null ? 'network-error' : String(sample.status);
    statuses[key] = (statuses[key] ?? 0) + 1;
    if (!sample.ok) {
      const reason = sample.error ?? `HTTP ${key}`;
      failureReasons[reason] = (failureReasons[reason] ?? 0) + 1;
    }
  }
  const failed = samples.length - successful.length;
  return {
    samples: samples.length,
    succeeded: successful.length,
    failed,
    failureRate: samples.length === 0 ? 0 : failed / samples.length,
    p50: percentile(successful, 50),
    p95: percentile(successful, 95),
    max: successful.length === 0 ? null : Math.max(...successful),
    statuses,
    failureReasons,
  };
}
