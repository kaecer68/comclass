import { describe, expect, it } from 'vitest';
import { stageFromGradeBand } from '../modules/ai/tutor.js';

describe('stageFromGradeBand 學段映射', () => {
  it.each([
    ['國小', 'elementary'],
    ['小學', 'elementary'],
    ['小一', 'elementary'],
    ['一年級', 'elementary'],
    ['五年級', 'elementary'],
    ['Grade 5', 'elementary'],
    ['國小一年級', 'elementary'],
    ['國中一年級', 'junior'],
    ['高中一年級', 'high'],
    ['elementary', 'elementary'],
    ['國中', 'junior'],
    ['七年級', 'junior'],
    ['Grade 8', 'junior'],
    ['Junior High', 'junior'],
    ['高中', 'high'],
    ['高職', 'high'],
    ['高一', 'high'],
    ['十年級', 'high'],
    ['Grade 12', 'high'],
  ])('%s → %s', (input, expected) => {
    expect(stageFromGradeBand(input)).toBe(expected);
  });

  it.each(['', '   ', '未知學段', '資優班'])('未知或空白 %s → null（fail closed）', (input) => {
    expect(stageFromGradeBand(input)).toBeNull();
  });
});
