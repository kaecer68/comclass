/**
 * 加入課堂前的非阻擋式網路預檢。
 *
 * 麥克風音量、延遲與 TURN/TLS 狀態只用來顯示白話提示，永遠不會阻止加入；
 * 量測失敗時也會保留「仍可加入」的說明。
 */

export const PREFLIGHT_DURATION_MS = 10_000;
export const PREFLIGHT_SAMPLE_INTERVAL_MS = 200;
export const PREFLIGHT_RTT_TIMEOUT_MS = 3_000;

export type PreflightStatus = 'good' | 'warn' | 'bad';

export interface PreflightIndicator {
  key: 'microphone' | 'latency' | 'relay';
  status: PreflightStatus;
  label: string;
}

export interface NetworkPreflightResult {
  microphone: PreflightIndicator & { level: number; available: boolean };
  latency: PreflightIndicator & { rttMs: number | null };
  relay: PreflightIndicator & { turnTlsEnabled: boolean };
  indicators: PreflightIndicator[];
  /** 預檢永遠不阻擋加入；保留欄位讓 UI 明確表達。 */
  ready: boolean;
}

export interface NetworkPreflightInput {
  micLevel?: number | null;
  micAvailable?: boolean;
  rttMs?: number | null;
  turnTlsEnabled?: boolean;
}

export const PREFLIGHT_STATUS_CLASS: Record<PreflightStatus, string> = {
  good: 'bg-accent-success',
  warn: 'bg-accent-warn',
  bad: 'bg-accent-danger',
};

export function preflightStatusClass(status: PreflightStatus): string {
  return PREFLIGHT_STATUS_CLASS[status];
}

export function evaluateMicrophoneLevel(
  level: number | null | undefined,
  available = level !== null && level !== undefined,
): PreflightIndicator & { level: number; available: boolean } {
  const normalized = Math.min(1, Math.max(0, Number(level ?? 0)));
  if (!available) {
    return {
      key: 'microphone',
      status: 'warn',
      label: '無法取得麥克風音量，仍可加入',
      level: 0,
      available: false,
    };
  }
  if (normalized < 0.02) {
    return {
      key: 'microphone',
      status: 'warn',
      label: '麥克風音量偏小，可再靠近一點',
      level: normalized,
      available: true,
    };
  }
  return {
    key: 'microphone',
    status: 'good',
    label: '麥克風收音正常',
    level: normalized,
    available: true,
  };
}

export function evaluateLatency(
  rttMs: number | null | undefined,
): PreflightIndicator & { rttMs: number | null } {
  if (rttMs === null || rttMs === undefined || Number.isNaN(rttMs)) {
    return {
      key: 'latency',
      status: 'warn',
      label: '無法測得網路延遲，仍可加入',
      rttMs: null,
    };
  }
  if (rttMs <= 200) {
    return { key: 'latency', status: 'good', label: '連線速度良好', rttMs };
  }
  if (rttMs <= 500) {
    return { key: 'latency', status: 'warn', label: '連線稍慢，仍可加入', rttMs };
  }
  return { key: 'latency', status: 'bad', label: '連線較慢，仍可加入', rttMs };
}

export function evaluateRelay(
  turnTlsEnabled: boolean,
): PreflightIndicator & { turnTlsEnabled: boolean } {
  if (turnTlsEnabled) {
    return {
      key: 'relay',
      status: 'good',
      label: '已啟用加密中繼，校園網路較穩定',
      turnTlsEnabled: true,
    };
  }
  return {
    key: 'relay',
    status: 'warn',
    label: '未啟用加密中繼，部分校園網路可能連不上',
    turnTlsEnabled: false,
  };
}

export function evaluateNetworkPreflight(input: NetworkPreflightInput = {}): NetworkPreflightResult {
  const turnTlsEnabled = Boolean(input.turnTlsEnabled);
  const microphone = evaluateMicrophoneLevel(input.micLevel, input.micAvailable);
  const latency = evaluateLatency(input.rttMs);
  const relay = evaluateRelay(turnTlsEnabled);
  return {
    microphone,
    latency,
    relay,
    indicators: [microphone, latency, relay],
    ready: true,
  };
}

export interface MicrophoneLevelMeter {
  read(): number;
  stop(): void;
}

/** 用 Web Audio 分析器讀取麥克風音量；環境不支援時回 null，不影響加入。 */
export function createMicrophoneLevelMeter(
  stream: MediaStream | null | undefined,
): MicrophoneLevelMeter | null {
  if (!stream || typeof stream.getAudioTracks !== 'function') return null;
  if (stream.getAudioTracks().length === 0) return null;
  const globalWindow = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioContextCtor = globalWindow.AudioContext ?? globalWindow.webkitAudioContext;
  if (!AudioContextCtor) return null;
  try {
    const context = new AudioContextCtor();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const buffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    let stopped = false;
    return {
      read() {
        if (stopped) return 0;
        analyser.getByteTimeDomainData(buffer);
        let sum = 0;
        for (let index = 0; index < buffer.length; index += 1) {
          const normalized = ((buffer[index] ?? 128) - 128) / 128;
          sum += normalized * normalized;
        }
        const rms = Math.sqrt(sum / Math.max(1, buffer.length));
        return Math.min(1, Math.max(0, rms * 4));
      },
      stop() {
        if (stopped) return;
        stopped = true;
        try {
          source.disconnect();
        } catch {
          // 已中斷的節點再中斷一次不影響結果。
        }
        try {
          void context.close();
        } catch {
          // 關閉失敗時仍保留已停止狀態。
        }
      },
    };
  } catch {
    return null;
  }
}

export async function measureRoundTrip(
  url = '/healthz',
  timeoutMs = PREFLIGHT_RTT_TIMEOUT_MS,
): Promise<number | null> {
  if (typeof fetch !== 'function') return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  const now = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const startedAt = now();
  try {
    const response = await fetch(url, {
      method: 'HEAD',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) return null;
    return Math.max(0, Math.round(now() - startedAt));
  } catch {
    return null;
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

export interface NetworkPreflightOptions {
  stream?: MediaStream | null;
  turnTlsEnabled?: boolean;
  rttUrl?: string;
  rttTimeoutMs?: number;
  sampleIntervalMs?: number;
  durationMs?: number;
  onUpdate?: (result: NetworkPreflightResult) => void;
}

export interface NetworkPreflightController {
  getResult(): NetworkPreflightResult;
  refreshLatency(): Promise<void>;
  stop(): void;
}

/**
 * 啟動 10 秒預檢：麥克風音量持續取樣，延遲非同步量測；
 * 時間到或元件卸載時自動停止，不阻塞「立即加入」。
 */
export function startNetworkPreflight(
  options: NetworkPreflightOptions = {},
): NetworkPreflightController {
  const turnTlsEnabled = Boolean(options.turnTlsEnabled);
  let micLevel: number | null = null;
  let micAvailable = false;
  let rttMs: number | null = null;
  let stopped = false;
  const meter = createMicrophoneLevelMeter(options.stream);
  micAvailable = Boolean(meter);
  let result = evaluateNetworkPreflight({ micLevel, micAvailable, rttMs, turnTlsEnabled });
  const update = () => {
    result = evaluateNetworkPreflight({ micLevel, micAvailable, rttMs, turnTlsEnabled });
    if (!stopped) options.onUpdate?.(result);
  };
  const sample = () => {
    if (stopped) return;
    if (meter) {
      micLevel = meter.read();
      micAvailable = true;
    }
    update();
  };
  const interval = setInterval(sample, options.sampleIntervalMs ?? PREFLIGHT_SAMPLE_INTERVAL_MS);
  const durationTimer = setTimeout(() => {
    clearInterval(interval);
    meter?.stop();
  }, options.durationMs ?? PREFLIGHT_DURATION_MS);

  const refreshLatency = async () => {
    const measured = await measureRoundTrip(
      options.rttUrl ?? '/healthz',
      options.rttTimeoutMs ?? PREFLIGHT_RTT_TIMEOUT_MS,
    );
    if (stopped) return;
    rttMs = measured;
    update();
  };
  void refreshLatency();
  update();

  return {
    getResult: () => result,
    refreshLatency,
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(interval);
      clearTimeout(durationTimer);
      meter?.stop();
    },
  };
}
