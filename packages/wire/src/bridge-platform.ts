import { z } from 'zod';
import { PLATFORM_TIMESTAMP_WINDOW_MS } from './platform-signing.js';

/** ADR-026 P3 切片 1：CE → 私有外景／跨校控制面服務（platform-bridge）的網路契約。
 *  請求僅含 opaque ID，不得納入學生真實姓名、校名或班級名稱等個資。
 *
 *  契約不透明化：`deploymentId` 與 `licenseId` 必須是 opaque 代號
 *  （`/^[A-Za-z0-9_-]{1,64}$/`、`/^[A-Za-z0-9_-]{1,120}$/`）；禁止校名、網域、
 *  統一編號、IP 或任何可識別個資（例如 `school-a.edu.tw`、`台北市立國中`）。 */

const OPAQUE_DEPLOYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const OPAQUE_LICENSE_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const FIELD_GUEST_CODE_PATTERN = /^[0-9]{6}$/;

export const BridgeEntitlementRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    orgId: z.string().uuid(),
  })
  .strict();

export const BridgeEntitlementResponseSchema = z
  .object({
    crossSchool: z.boolean(),
    fieldGuest: z.boolean(),
    relay: z.boolean(),
    maxClasses: z.number().int().min(1).max(6),
    licenseId: z
      .string()
      .regex(OPAQUE_LICENSE_ID_PATTERN, 'licenseId 必須為不透明代號（英數、_、-，1–120 字元）'),
    expiresAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();

export type BridgeEntitlementRequest = z.infer<typeof BridgeEntitlementRequestSchema>;
export type BridgeEntitlementResponse = z.infer<typeof BridgeEntitlementResponseSchema>;

/** ADR-026 P3 切片 2：外景 guest 控制面（邀請／准入／核准／中斷／撤銷）。
 *  決策權威在 platform；CE 僅將 permit 落地本機 mirror（見 P3 計畫 §1.2）。
 *  錯誤訊息統一「邀請碼無效或已失效」以防洩漏課堂存在性（對齊 CE guest-routes）。 */

export const BridgeFieldGuestInviteRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    orgId: z.string().uuid(),
    sessionId: z.string().uuid(),
    actorUserId: z.string().uuid(),
    ttlMinutes: z.number().int().min(1).max(30).default(30),
  })
  .strict();

export const BridgeFieldGuestInviteResponseSchema = z
  .object({
    inviteId: z.string().uuid(),
    code: z.string().regex(FIELD_GUEST_CODE_PATTERN, 'code 必須為 6 碼數字'),
    token: z.string().min(16).max(128),
    tokenHash: z.string().min(32).max(128),
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const BridgeFieldGuestRevokeRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    inviteId: z.string().uuid(),
    sessionId: z.string().uuid(),
    actorUserId: z.string().uuid(),
  })
  .strict();

export const BridgeFieldGuestRevokeResponseSchema = z
  .object({
    inviteId: z.string().uuid(),
    revokedAt: z.string().datetime({ offset: true }),
    affectedGuestIds: z.array(z.string().uuid()),
  })
  .strict();

export const BridgeFieldGuestAdmitRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    code: z.string().regex(FIELD_GUEST_CODE_PATTERN, 'code 必須為 6 碼數字').optional(),
    tokenHash: z.string().min(32).max(128).optional(),
    ipHash: z.string().min(32).max(128),
  })
  .strict()
  .refine((value) => Boolean(value.code ?? value.tokenHash), {
    message: 'code 與 tokenHash 至少需提供一個',
  });

export const BridgeFieldGuestMediaPolicySchema = z
  .object({
    canPublish: z.literal(true),
    ttlSeconds: z.number().int().min(1).max(1800),
  })
  .strict();

export const BridgeFieldGuestAdmitResponseSchema = z
  .object({
    guestId: z.string().uuid(),
    sessionId: z.string().uuid(),
    orgId: z.string().uuid(),
    inviteId: z.string().uuid(),
    expiresAtMs: z.number().int().positive(),
    mediaPolicy: BridgeFieldGuestMediaPolicySchema,
  })
  .strict();

export const BridgeFieldGuestDecisionRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    sessionId: z.string().uuid(),
    guestId: z.string().uuid(),
    action: z.enum(['approve', 'disconnect']),
    actorUserId: z.string().uuid(),
  })
  .strict();

export const BridgeFieldGuestDecisionResponseSchema = z
  .object({
    guestId: z.string().uuid(),
    status: z.enum(['waiting_preview', 'approved_on_stage', 'disconnected']),
    decidedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type BridgeFieldGuestInviteRequest = z.infer<typeof BridgeFieldGuestInviteRequestSchema>;
export type BridgeFieldGuestInviteResponse = z.infer<typeof BridgeFieldGuestInviteResponseSchema>;
export type BridgeFieldGuestRevokeRequest = z.infer<typeof BridgeFieldGuestRevokeRequestSchema>;
export type BridgeFieldGuestRevokeResponse = z.infer<typeof BridgeFieldGuestRevokeResponseSchema>;
export type BridgeFieldGuestAdmitRequest = z.infer<typeof BridgeFieldGuestAdmitRequestSchema>;
export type BridgeFieldGuestAdmitResponse = z.infer<typeof BridgeFieldGuestAdmitResponseSchema>;
export type BridgeFieldGuestDecisionRequest = z.infer<typeof BridgeFieldGuestDecisionRequestSchema>;
export type BridgeFieldGuestDecisionResponse = z.infer<
  typeof BridgeFieldGuestDecisionResponseSchema
>;

/** 平台服務 entitlement 端點路徑。 */
export const BRIDGE_ENTITLEMENT_PATH = '/internal/v1/entitlement';
/** 外景 guest 控制面端點路徑（ADR-026 P3 S2）。 */
export const BRIDGE_FIELD_GUEST_INVITES_PATH = '/internal/v1/field-guest/invites';
export const BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH = '/internal/v1/field-guest/invites/revoke';
export const BRIDGE_FIELD_GUEST_ADMIT_PATH = '/internal/v1/field-guest/admit';
export const BRIDGE_FIELD_GUEST_DECISION_PATH = '/internal/v1/field-guest/decision';
/** 平台端點錯誤細分碼（`{ error: { code } }`）。 */
export const BRIDGE_ERROR_ON_STAGE_OCCUPIED = 'ON_STAGE_OCCUPIED';
export const BRIDGE_ERROR_GUEST_NOT_ACTIVE = 'GUEST_NOT_ACTIVE';
export const BRIDGE_ERROR_NOT_FOUND = 'NOT_FOUND';
export const BRIDGE_ERROR_RATE_LIMITED = 'RATE_LIMITED';
/** 請求時間戳（epoch 毫秒字串）與 HMAC 簽章標頭（與 AI 平台服務各自獨立）。 */
export const BRIDGE_PLATFORM_TIMESTAMP_HEADER = 'x-bridge-platform-timestamp';
export const BRIDGE_PLATFORM_SIGNATURE_HEADER = 'x-bridge-platform-signature';
/** 防重放時窗：5 分鐘。 */
export const BRIDGE_PLATFORM_TIMESTAMP_WINDOW_MS = PLATFORM_TIMESTAMP_WINDOW_MS;

/** ADR-026 P3 切片 3：跨校聯網握手（邀請 registry＋准入裁決）。決策權威在 platform；
 *  語義照鏡像 CE bridge-routes（scope／N≤6 含 host／重複班級＝org＋classKey）。僅 opaque ID 與 hash，
 *  不得納入 classLabel（預設含校名）等個資——重複班級以 memberClassKey（classLabel 之 sha256）判等。 */

const BRIDGE_INVITE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6,12}$/;
const CLASS_KEY_PATTERN = /^[0-9a-f]{64}$/;

export const BridgeClassInviteRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    orgId: z.string().uuid(),
    sessionId: z.string().uuid(),
    actorUserId: z.string().uuid(),
    allowedScope: z.enum(['same_school', 'cross_school', 'both']).default('both'),
    maxClasses: z.number().int().min(2).max(6).default(6),
    expiresInMinutes: z.number().int().min(1).max(1440).default(120),
  })
  .strict();

export const BridgeClassInviteResponseSchema = z
  .object({
    inviteId: z.string().uuid(),
    inviteCode: z.string().regex(BRIDGE_INVITE_CODE_PATTERN, 'inviteCode 必須為 6–12 碼（A–Z、2–9，排除 I/O/0/1）'),
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const BridgeClassRevokeRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    inviteId: z.string().uuid(),
    sessionId: z.string().uuid(),
    actorUserId: z.string().uuid(),
  })
  .strict();

export const BridgeClassRevokeResponseSchema = z
  .object({
    inviteId: z.string().uuid(),
    revokedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const BridgeClassAdmitRequestSchema = z
  .object({
    deploymentId: z
      .string()
      .regex(OPAQUE_DEPLOYMENT_ID_PATTERN, 'deploymentId 必須為不透明代號（英數、_、-，1–64 字元）'),
    memberOrgId: z.string().uuid(),
    actorUserId: z.string().uuid(),
    inviteCode: z.string().regex(BRIDGE_INVITE_CODE_PATTERN, 'inviteCode 必須為 6–12 碼（A–Z、2–9，排除 I/O/0/1）'),
    /** classLabel 之 HMAC（CE-only pepper 派生，平台無法反推或重現）；缺省時退化為以 memberOrgId 層級判重。 */
    memberClassKey: z.string().regex(CLASS_KEY_PATTERN, 'memberClassKey 必須為 64-hex 不透明鍵').optional(),
  })
  .strict();

export const BridgeClassAdmitResponseSchema = z
  .object({
    sessionId: z.string().uuid(),
    hostOrgId: z.string().uuid(),
    classGroupId: z.string().uuid(),
    scope: z.enum(['same_school', 'cross_school']),
    roleInBridge: z.literal('co_class'),
  })
  .strict();

export type BridgeClassInviteRequest = z.infer<typeof BridgeClassInviteRequestSchema>;
export type BridgeClassInviteResponse = z.infer<typeof BridgeClassInviteResponseSchema>;
export type BridgeClassRevokeRequest = z.infer<typeof BridgeClassRevokeRequestSchema>;
export type BridgeClassRevokeResponse = z.infer<typeof BridgeClassRevokeResponseSchema>;
export type BridgeClassAdmitRequest = z.infer<typeof BridgeClassAdmitRequestSchema>;
export type BridgeClassAdmitResponse = z.infer<typeof BridgeClassAdmitResponseSchema>;

/** 跨校聯網握手端點路徑（ADR-026 P3 S3）。 */
export const BRIDGE_CLASS_INVITES_PATH = '/internal/v1/bridge/invites';
export const BRIDGE_CLASS_INVITES_REVOKE_PATH = '/internal/v1/bridge/invites/revoke';
export const BRIDGE_CLASS_ADMIT_PATH = '/internal/v1/bridge/admit';
/** 平台端點錯誤細分碼（跨校聯網；`{ error: { code } }`）。 */
export const BRIDGE_ERROR_LICENSE_REQUIRED = 'LICENSE_REQUIRED';
export const BRIDGE_ERROR_SCOPE_NOT_ALLOWED = 'SCOPE_NOT_ALLOWED';
export const BRIDGE_ERROR_MAX_CLASSES = 'MAX_CLASSES';
export const BRIDGE_ERROR_DUPLICATE_CLASS = 'DUPLICATE_CLASS';
export const BRIDGE_ERROR_SESSION_ENDED = 'SESSION_ENDED';
