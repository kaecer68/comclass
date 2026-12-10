import { z } from 'zod';

/** 機構層級影音政策（業主 2026-12-10 定案）。 */
export const RecordingDefaultSchema = z.enum(['off', 'on']);
export type RecordingDefault = z.infer<typeof RecordingDefaultSchema>;

export const HubPublishModeSchema = z.enum([
  'all_open', // 預設全開：新內容預設發佈到 Hub，老師可逐件關閉
  'all_closed', // 全關：機構不得發佈到 Hub（老師不可覆寫）
  'custom', // 自定義：依機構規則（科目／學段／授權）決定誰可發佈
  'teacher_decides', // 老師自主決定（平台初始預設）
]);
export type HubPublishMode = z.infer<typeof HubPublishModeSchema>;

export const VideoStorageTargetSchema = z.enum(['platform', 'byos']);
export type VideoStorageTarget = z.infer<typeof VideoStorageTargetSchema>;

export const CustomHubRuleSchema = z.object({
  subjects: z.array(z.string().trim().min(1)).default([]),
  stages: z.array(z.string().trim().min(1)).default([]),
  requireCcLicense: z.boolean().default(false),
});
export type CustomHubRule = z.infer<typeof CustomHubRuleSchema>;

export const OrgVideoPolicySchema = z.object({
  recordingDefault: RecordingDefaultSchema,
  recordingRetentionDays: z.number().int().min(1).max(3650),
  storageTarget: VideoStorageTargetSchema,
  /** 校內發佈預設全開；老師可逐件設為不公開（語意：校內公開＝機構內可見）。 */
  schoolPublishDefault: z.literal('all_open').default('all_open'),
  hubPublishMode: HubPublishModeSchema.default('teacher_decides'),
  customHubRule: CustomHubRuleSchema.nullable().default(null),
});
export type OrgVideoPolicy = z.infer<typeof OrgVideoPolicySchema>;

export const DEFAULT_ORG_VIDEO_POLICY: OrgVideoPolicy = {
  recordingDefault: 'off',
  recordingRetentionDays: 90,
  storageTarget: 'platform',
  schoolPublishDefault: 'all_open',
  hubPublishMode: 'teacher_decides',
  customHubRule: null,
};

/** 單一影音內容的發佈選擇（即時或錄影皆同）。 */
export const VideoItemPublicationSchema = z.object({
  /** 校內：未指定時依政策預設全開。 */
  school: z.boolean().optional(),
  /** Hub：未指定時依機構模式決定（all_open 預設開，其餘預設關）。 */
  hub: z.boolean().optional(),
  allowAudience: z.boolean().optional(),
  /** 是否含學生影像／聲音；含學生媒體者受監護同意／release 閘門。 */
  containsStudentMedia: z.boolean().default(false),
  releaseGranted: z.boolean().default(false),
  subject: z.string().trim().optional(),
  stage: z.string().trim().optional(),
  contentLicense: z.enum(['cc_by', 'cc_by_sa', 'cc_by_nc_sa', 'all_rights_reserved']).optional(),
});
export type VideoItemPublication = z.infer<typeof VideoItemPublicationSchema>;

export interface ResolvedVideoPublication {
  schoolVisible: boolean;
  hubVisible: boolean;
  audienceAllowed: boolean;
  blockedReasons: string[];
}

/** 依機構政策與單件選擇計算有效發佈範圍（伺服器端唯一權威）。 */
export function resolveVideoPublication(
  policy: OrgVideoPolicy,
  item: VideoItemPublication,
): ResolvedVideoPublication {
  const blockedReasons: string[] = [];

  // 校內：預設全開，老師可逐件關閉；不因 Hub 政策反轉。
  const schoolVisible = item.school !== false;

  let hubEligible = true;
  if (policy.hubPublishMode === 'all_closed') {
    hubEligible = false;
    blockedReasons.push('機構已關閉 Hub 發佈');
  } else if (policy.hubPublishMode === 'custom') {
    const rule = policy.customHubRule;
    const subjectOk = !rule || rule.subjects.length === 0 || (item.subject ? rule.subjects.includes(item.subject) : false);
    const stageOk = !rule || rule.stages.length === 0 || (item.stage ? rule.stages.includes(item.stage) : false);
    const licenseOk =
      !rule ||
      !rule.requireCcLicense ||
      (item.contentLicense !== undefined && item.contentLicense !== 'all_rights_reserved');
    hubEligible = subjectOk && stageOk && licenseOk;
    if (!hubEligible) blockedReasons.push('不符合機構 Hub 自定義規則');
  } else if (policy.hubPublishMode === 'all_open') {
    // 預設全開：老師可逐件關閉
    hubEligible = true;
  } else {
    // teacher_decides：完全依老師選擇
    hubEligible = true;
  }

  const hubChoice =
    item.hub === undefined
      ? policy.hubPublishMode === 'all_open' && hubEligible
      : item.hub;
  let hubVisible = hubChoice && hubEligible;
  if (hubVisible && item.containsStudentMedia && !item.releaseGranted) {
    hubVisible = false;
    blockedReasons.push('含學生影像／聲音，尚未取得公開發佈同意');
  }
  if (hubVisible && item.contentLicense === 'cc_by_nc_sa') {
    blockedReasons.push('CC BY-NC-SA 不得進入付費或商業 Hub 內容');
  }

  let audienceAllowed = item.allowAudience === true;
  if (audienceAllowed && item.containsStudentMedia && !item.releaseGranted) {
    audienceAllowed = false;
    blockedReasons.push('含學生影像／聲音，旁聽需先取得同意');
  }

  return { schoolVisible, hubVisible, audienceAllowed, blockedReasons };
}
