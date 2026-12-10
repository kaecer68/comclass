import { describe, expect, it } from 'vitest';
import { contentTypeForSegment, playlistDurationSeconds } from '../video-ingest.js';

describe('video ingest helpers', () => {
  it('加總 HLS 播放清單長度', () => {
    const playlist = '#EXTM3U\n#EXTINF:4.0,\nindex_0.ts\n#EXTINF:3.5,\nindex_1.ts\n#EXT-X-ENDLIST\n';
    expect(playlistDurationSeconds(playlist)).toBe(8);
  });

  it('依副檔名回傳內容類型', () => {
    expect(contentTypeForSegment('index.m3u8')).toContain('mpegurl');
    expect(contentTypeForSegment('index_0.ts')).toBe('video/mp2t');
    expect(contentTypeForSegment('caption.vtt')).toContain('text/vtt');
  });
});
