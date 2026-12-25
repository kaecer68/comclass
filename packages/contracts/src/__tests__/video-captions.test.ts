import { describe, expect, it } from 'vitest';
import {
  buildWebVtt,
  formatVttTimestamp,
  parseVttTimestamp,
  validateWebVtt,
  WebVttSchema,
} from '../video.js';

describe('WebVTT 字幕契約', () => {
  it('解析與格式化 VTT 時間碼', () => {
    expect(parseVttTimestamp('00:01:02.345')).toBeCloseTo(62.345, 3);
    expect(parseVttTimestamp('01:02.345')).toBeCloseTo(62.345, 3);
    expect(formatVttTimestamp(62.345)).toBe('00:01:02.345');
    expect(formatVttTimestamp(1.9996)).toBe('00:00:02.000');
  });

  it('由 STT 片段產生合法 VTT', () => {
    const vtt = buildWebVtt([
      { start: 0, end: 2.5, text: '你好 <世界>' },
      { start: 2.5, end: 5, text: '下一句' },
    ]);
    expect(vtt).toContain('00:00:00.000 --> 00:00:02.500');
    expect(vtt).toContain('你好 &lt;世界&gt;');
    expect(validateWebVtt(vtt)).toEqual([]);
    expect(WebVttSchema.safeParse(vtt).success).toBe(true);
  });

  it('拒絕倒序、空文字與錯誤時間碼', () => {
    expect(validateWebVtt('WEBVTT\n\n00:00:05.000 --> 00:00:02.000\n文字')).not.toEqual([]);
    expect(validateWebVtt('WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n')).not.toEqual([]);
    expect(validateWebVtt('WEBVTT\n\nbad --> 00:00:02.000\n文字')).not.toEqual([]);
    expect(validateWebVtt('WEBVTT\n')).not.toEqual([]);
  });

  it('拒絕未依序遞增的字幕', () => {
    const vtt = 'WEBVTT\n\n00:00:05.000 --> 00:00:06.000\n後\n\n00:00:01.000 --> 00:00:02.000\n前';
    expect(validateWebVtt(vtt).join('、')).toContain('未依序');
  });
});
