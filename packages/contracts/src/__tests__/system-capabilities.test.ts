import { describe, expect, it } from 'vitest';
import { SystemCapabilitiesSchema } from '../index.js';

const VALID = {
  edition: 'ce',
  learnHub: false,
  aiTutor: true,
  crossSchoolBridge: true,
  fieldGuestStream: true,
} as const;

describe('SystemCapabilitiesSchema（ADR-026 P1b）', () => {
  it('接受合法 payload（ce 與 platform）', () => {
    expect(SystemCapabilitiesSchema.parse(VALID).learnHub).toBe(false);
    expect(
      SystemCapabilitiesSchema.parse({ ...VALID, edition: 'platform', learnHub: true }).edition,
    ).toBe('platform');
  });

  it('拒絕非法 edition', () => {
    expect(SystemCapabilitiesSchema.safeParse({ ...VALID, edition: 'enterprise' }).success).toBe(
      false,
    );
  });

  it('拒絕缺鍵與非布林值', () => {
    expect(SystemCapabilitiesSchema.safeParse({ ...VALID, aiTutor: undefined }).success).toBe(false);
    expect(SystemCapabilitiesSchema.safeParse({ ...VALID, learnHub: 'yes' }).success).toBe(false);
    const { aiTutor: _aiTutor, ...rest } = VALID;
    expect(SystemCapabilitiesSchema.safeParse(rest).success).toBe(false);
  });

  it('拒絕額外欄位以外的型別錯誤（布林四鍵）', () => {
    expect(SystemCapabilitiesSchema.safeParse({ ...VALID, crossSchoolBridge: 1 }).success).toBe(
      false,
    );
  });
});
