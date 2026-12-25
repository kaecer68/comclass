import { describe, expect, it } from 'vitest';
import {
  captionKeys,
  contentTypeForSegment,
  playlistDurationSeconds,
  transcriptToVtt,
} from '../video-ingest.js';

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


describe('字幕產生', () => {
  it('將 STT 片段轉為 VTT 並保留時間碼', () => {
    const vtt = transcriptToVtt(
      {
        segments: [
          { start: 0, end: 2.5, text: '第一句' },
          { start: 2.5, end: 4.2, text: '第二句' },
        ],
      },
      60,
      'zh-TW',
    );
    expect(vtt).toContain('WEBVTT');
    expect(vtt).toContain('00:00:00.000 --> 00:00:02.500');
    expect(vtt).toContain('00:00:02.500 --> 00:00:04.200');
  });

  it('沒有片段時用全文產生單一字幕', () => {
    const vtt = transcriptToVtt({ text: '整段文字' }, 12, 'zh-TW');
    expect(vtt).toContain('00:00:00.000 --> 00:00:12.000');
    expect(vtt).toContain('整段文字');
  });

  it('字幕物件 key 不跨錄影', () => {
    expect(captionKeys('org-1', 'rec-1', 'zh-TW')).toEqual({
      vttKey: 'recordings/org-1/rec-1/captions/zh-TW.vtt',
      transcriptKey: 'recordings/org-1/rec-1/captions/zh-TW.json',
    });
  });
});
