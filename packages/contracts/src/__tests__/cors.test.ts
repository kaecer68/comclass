import { describe, expect, it } from 'vitest';
import { parseCorsOrigin } from '../cors.js';

describe('parseCorsOrigin', () => {
  it('單一來源維持字串', () => {
    expect(parseCorsOrigin('https://comclass.org')).toBe('https://comclass.org');
    expect(parseCorsOrigin('  https://comclass.org  ')).toBe('https://comclass.org');
  });

  it('逗號分隔來源轉為 trim 後的非空陣列', () => {
    expect(
      parseCorsOrigin('https://comclass.org, https://learn.comclass.org, ,https://comclass.goluck.uk'),
    ).toEqual(['https://comclass.org', 'https://learn.comclass.org', 'https://comclass.goluck.uk']);
  });

  it('向下相容 *、boolean、未設定與空字串', () => {
    expect(parseCorsOrigin('*')).toBe('*');
    expect(parseCorsOrigin(true)).toBe(true);
    expect(parseCorsOrigin(false)).toBe(false);
    expect(parseCorsOrigin(undefined)).toBe(true);
    expect(parseCorsOrigin('   ')).toBe(true);
    expect(parseCorsOrigin(' , , ')).toBe(true);
  });
});
