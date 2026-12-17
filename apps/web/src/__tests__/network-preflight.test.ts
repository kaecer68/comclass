import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PREFLIGHT_STATUS_CLASS,
  evaluateLatency,
  evaluateMicrophoneLevel,
  evaluateNetworkPreflight,
  evaluateRelay,
  measureRoundTrip,
  preflightStatusClass,
  startNetworkPreflight,
} from '../lib/media-transport/network-preflight.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('network-preflight 白話預檢指標', () => {
  it('麥克風音量、延遲與 TURN/TLS 都有三色狀態且不阻擋加入', () => {
    const good = evaluateNetworkPreflight({
      micLevel: 0.5,
      micAvailable: true,
      rttMs: 80,
      turnTlsEnabled: true,
    });
    expect(good.ready).toBe(true);
    expect(good.indicators.map((indicator) => indicator.status)).toEqual(['good', 'good', 'good']);
    expect(good.microphone.label).toBe('麥克風收音正常');
    expect(good.latency.label).toBe('連線速度良好');
    expect(good.relay.label).toBe('校園網路穿透已就緒');

    const warn = evaluateNetworkPreflight({
      micLevel: 0,
      micAvailable: true,
      rttMs: 350,
      turnTlsEnabled: false,
    });
    expect(warn.ready).toBe(true);
    expect(warn.microphone.status).toBe('warn');
    expect(warn.latency.status).toBe('warn');
    expect(warn.relay.status).toBe('warn');
    expect(warn.relay.label).toBe('目前為標準連線（部分受限校網可能需網管協助）');

    const bad = evaluateLatency(800);
    expect(bad.status).toBe('bad');
    expect(bad.label).toContain('仍可加入');
    expect(evaluateMicrophoneLevel(null, false).label).toContain('仍可加入');
    expect(evaluateRelay(true).status).toBe('good');
  });

  it('狀態 class 只使用設計 token，不用硬編碼色碼', () => {
    expect(preflightStatusClass('good')).toBe(PREFLIGHT_STATUS_CLASS.good);
    expect(PREFLIGHT_STATUS_CLASS.good).toContain('bg-accent-success');
    expect(PREFLIGHT_STATUS_CLASS.warn).toContain('bg-accent-warn');
    expect(PREFLIGHT_STATUS_CLASS.bad).toContain('bg-accent-danger');
    for (const value of Object.values(PREFLIGHT_STATUS_CLASS)) {
      expect(value).not.toMatch(/#[0-9a-f]{3,8}|rgb\(/i);
    }
  });

  it('延遲量測失敗時回傳 null，不拋出錯誤', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    expect(await measureRoundTrip('/healthz', 10)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await measureRoundTrip('/healthz', 10)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    const measured = await measureRoundTrip('/healthz', 10);
    expect(typeof measured).toBe('number');
    expect(measured).toBeGreaterThanOrEqual(0);
  });

  it('startNetworkPreflight 會非同步更新結果並可停止，不阻塞加入', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    const updates: boolean[] = [];
    const controller = startNetworkPreflight({
      stream: null,
      turnTlsEnabled: true,
      onUpdate: (result) => updates.push(result.ready),
    });
    await vi.waitFor(() => expect(updates.length).toBeGreaterThan(0));
    expect(controller.getResult().ready).toBe(true);
    expect(controller.getResult().relay.status).toBe('good');
    expect(controller.getResult().microphone.status).toBe('warn');
    controller.stop();
    controller.stop();
  });
});
