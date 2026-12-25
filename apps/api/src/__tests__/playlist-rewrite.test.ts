import { describe, expect, it } from 'vitest';
import { rewritePlaylist } from '../modules/video/routes.js';

describe('HLS manifest 改寫', () => {
  it('處理 fMP4/金鑰 URI，絕對 URL 不附加 token', () => {
    const output = rewritePlaylist(
      '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\nseg.ts\nhttps://cdn.example/x.ts\n',
      'abc',
    );
    expect(output).toContain('URI="init.mp4?token=abc"');
    expect(output).toContain('URI="key.bin?token=abc"');
    expect(output).toContain('seg.ts?token=abc');
    expect(output).toContain('https://cdn.example/x.ts');
    expect(output).not.toContain('https://cdn.example/x.ts?token=');
  });
});
