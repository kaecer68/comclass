import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORG_VIDEO_POLICY,
  OrgVideoPolicySchema,
  VideoItemPublicationSchema,
  resolveVideoPublication,
} from '../video-policy.js';

const basePolicy = OrgVideoPolicySchema.parse({ ...DEFAULT_ORG_VIDEO_POLICY });

describe('M6/M7 影音發佈政策', () => {
  it('校內預設全開，老師可逐件關閉', () => {
    expect(resolveVideoPublication(basePolicy, VideoItemPublicationSchema.parse({})).schoolVisible).toBe(true);
    expect(
      resolveVideoPublication(basePolicy, VideoItemPublicationSchema.parse({ school: false })).schoolVisible,
    ).toBe(false);
  });

  it('Hub 全開時未指定即預設發佈，老師可關閉', () => {
    const policy = { ...basePolicy, hubPublishMode: 'all_open' as const };
    expect(resolveVideoPublication(policy, VideoItemPublicationSchema.parse({})).hubVisible).toBe(true);
    expect(
      resolveVideoPublication(policy, VideoItemPublicationSchema.parse({ hub: false })).hubVisible,
    ).toBe(false);
  });

  it('Hub 全關時不可發佈；老師自主決定時預設不發佈', () => {
    const closed = { ...basePolicy, hubPublishMode: 'all_closed' as const };
    expect(
      resolveVideoPublication(closed, VideoItemPublicationSchema.parse({ hub: true })).hubVisible,
    ).toBe(false);
    expect(resolveVideoPublication(basePolicy, VideoItemPublicationSchema.parse({})).hubVisible).toBe(false);
    expect(
      resolveVideoPublication(basePolicy, VideoItemPublicationSchema.parse({ hub: true })).hubVisible,
    ).toBe(true);
  });

  it('含學生影像未取得 release 時，Hub 與旁聽都被阻擋', () => {
    const policy = { ...basePolicy, hubPublishMode: 'all_open' as const };
    const resolved = resolveVideoPublication(
      policy,
      VideoItemPublicationSchema.parse({
        containsStudentMedia: true,
        allowAudience: true,
        releaseGranted: false,
      }),
    );
    expect(resolved.hubVisible).toBe(false);
    expect(resolved.audienceAllowed).toBe(false);
    expect(resolved.blockedReasons.length).toBeGreaterThanOrEqual(2);
    expect(
      resolveVideoPublication(
        policy,
        VideoItemPublicationSchema.parse({
          containsStudentMedia: true,
          allowAudience: true,
          releaseGranted: true,
        }),
      ).hubVisible,
    ).toBe(true);
  });

  it('自定義規則依科目、學段與 CC 授權過濾', () => {
    const policy = {
      ...basePolicy,
      hubPublishMode: 'custom' as const,
      customHubRule: { subjects: ['自然'], stages: ['國中'], requireCcLicense: true },
    };
    const ok = resolveVideoPublication(
      policy,
      VideoItemPublicationSchema.parse({
        hub: true,
        subject: '自然',
        stage: '國中',
        contentLicense: 'cc_by_sa',
      }),
    );
    expect(ok.hubVisible).toBe(true);
    const mismatch = resolveVideoPublication(
      policy,
      VideoItemPublicationSchema.parse({
        hub: true,
        subject: '數學',
        stage: '國中',
        contentLicense: 'cc_by_sa',
      }),
    );
    expect(mismatch.hubVisible).toBe(false);
  });
});
