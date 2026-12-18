import { describe, expect, it } from 'vitest';
import { HUB_API_LISTEN_BACKLOG, buildHubListenOptions } from '../listen-options.js';

describe('Hub API 連線突發聆聽設定', () => {
  it('使用 2048 backlog 吸收 500 並發連線突發', () => {
    expect(HUB_API_LISTEN_BACKLOG).toBeGreaterThanOrEqual(2048);
    expect(buildHubListenOptions(3005)).toEqual({
      port: 3005,
      host: '0.0.0.0',
      backlog: HUB_API_LISTEN_BACKLOG,
    });
  });
});
