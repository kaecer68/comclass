import { createHmac } from 'node:crypto';
import type { ZodType } from 'zod';
import {
  BRIDGE_CLASS_ADMIT_PATH,
  BRIDGE_CLASS_INVITES_PATH,
  BRIDGE_CLASS_INVITES_REVOKE_PATH,
  BRIDGE_FIELD_GUEST_ADMIT_PATH,
  BRIDGE_FIELD_GUEST_DECISION_PATH,
  BRIDGE_FIELD_GUEST_INVITES_PATH,
  BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH,
  BRIDGE_PLATFORM_SIGNATURE_HEADER,
  BRIDGE_PLATFORM_TIMESTAMP_HEADER,
  BridgeClassAdmitRequestSchema,
  BridgeClassAdmitResponseSchema,
  BridgeClassInviteRequestSchema,
  BridgeClassInviteResponseSchema,
  BridgeClassRevokeRequestSchema,
  BridgeClassRevokeResponseSchema,
  BridgeFieldGuestAdmitRequestSchema,
  BridgeFieldGuestAdmitResponseSchema,
  BridgeFieldGuestDecisionRequestSchema,
  BridgeFieldGuestDecisionResponseSchema,
  BridgeFieldGuestInviteRequestSchema,
  BridgeFieldGuestInviteResponseSchema,
  BridgeFieldGuestRevokeRequestSchema,
  BridgeFieldGuestRevokeResponseSchema,
  platformSigningString,
  type BridgeClassAdmitResponse,
  type BridgeClassInviteResponse,
  type BridgeClassRevokeResponse,
  type BridgeFieldGuestAdmitResponse,
  type BridgeFieldGuestDecisionResponse,
  type BridgeFieldGuestInviteResponse,
  type BridgeFieldGuestRevokeResponse,
} from '@comclass/contracts';

/** ADR-026 P3 S2：CE → 私有外景／跨校控制面（platform-bridge）的 HTTP adapter。
 *  比照 ai/platform-client：JSON round-trip 去 undefined 再簽章、5s timeout、不重試。
 *  與 P2 不同：控制面決策 fail-closed——呼叫端一律檢查 ok 並自行 503，不得靜態降級放行。 */
export const BRIDGE_PLATFORM_TIMEOUT_MS = 5_000;

/** 跨校重複班級判等 key：與 ipHash 同法，pepper 派生自僅存在於 CE 的密鑰
 *  （server.ts 傳入 env.JWT_SECRET）——共享的 BRIDGE_PLATFORM_HMAC_SECRET 不可用於此（複審 MAJOR-1）。 */
const CLASS_KEY_PEPPER_DOMAIN = 'comclass:bridge-platform:class-key-pepper:v1';

export function hashBridgeClassKey(classLabel: string, ipPepperSecret: string): string {
  const pepper = createHmac('sha256', ipPepperSecret).update(CLASS_KEY_PEPPER_DOMAIN).digest();
  return createHmac('sha256', pepper).update(classLabel).digest('hex');
}

/** ipHash 用 HMAC(pepper) 防平台逆向推 IP。pepper 必須派生自「僅存在於 CE 的密鑰」
 *  （server.ts 傳入 env.JWT_SECRET）——平台持有的 BRIDGE_PLATFORM_HMAC_SECRET 不可用於此，
 *  否則平台可自行重現 ipHash，失去不可逆性（ADR-026 P3 S2 複審 MAJOR-1）。 */
const IP_HASH_PEPPER_DOMAIN = 'comclass:bridge-platform:ip-hash-pepper:v1';

export function hashFieldGuestIp(ip: string, ipPepperSecret: string): string {
  const pepper = createHmac('sha256', ipPepperSecret).update(IP_HASH_PEPPER_DOMAIN).digest();
  return createHmac('sha256', pepper).update(ip).digest('hex');
}

export interface BridgePlatformError {
  status: number;
  code: string;
  message: string;
}

export type BridgePlatformResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: BridgePlatformError };

export interface BridgePlatformClient {
  createInvite(input: {
    orgId: string;
    sessionId: string;
    actorUserId: string;
    ttlMinutes: number;
  }): Promise<BridgePlatformResult<BridgeFieldGuestInviteResponse>>;
  revokeInvite(input: {
    inviteId: string;
    sessionId: string;
    actorUserId: string;
  }): Promise<BridgePlatformResult<BridgeFieldGuestRevokeResponse>>;
  admit(input: {
    code?: string;
    tokenHash?: string;
    ip: string;
  }): Promise<BridgePlatformResult<BridgeFieldGuestAdmitResponse>>;
  decide(input: {
    sessionId: string;
    guestId: string;
    action: 'approve' | 'disconnect';
    actorUserId: string;
  }): Promise<BridgePlatformResult<BridgeFieldGuestDecisionResponse>>;
  /** ADR-026 P3 S3：跨校聯網握手（邀請生命週期與准入裁決；語義照鏡像 CE bridge-routes）。 */
  createClassInvite(input: {
    orgId: string;
    sessionId: string;
    actorUserId: string;
    allowedScope: 'same_school' | 'cross_school' | 'both';
    maxClasses: number;
    expiresInMinutes: number;
  }): Promise<BridgePlatformResult<BridgeClassInviteResponse>>;
  revokeClassInvite(input: {
    inviteId: string;
    sessionId: string;
    actorUserId: string;
  }): Promise<BridgePlatformResult<BridgeClassRevokeResponse>>;
  admitClass(input: {
    memberOrgId: string;
    actorUserId: string;
    inviteCode: string;
    classLabel: string;
  }): Promise<BridgePlatformResult<BridgeClassAdmitResponse>>;
}

interface BridgeErrorBody {
  error?: { code?: string; message?: string };
}

export function createBridgePlatformClient(input: {
  url: string;
  hmacSecret: string;
  /** 僅存在於 CE 的密鑰（server.ts 傳 env.JWT_SECRET），用於 ipHash pepper 域分離派生。 */
  ipPepperSecret: string;
  deploymentId: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}): BridgePlatformClient {
  const base = input.url.replace(/\/$/, '');
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? BRIDGE_PLATFORM_TIMEOUT_MS;
  const now = input.now ?? Date.now;

  async function post<T>(
    path: string,
    schema: ZodType<T>,
    request: unknown,
  ): Promise<BridgePlatformResult<T>> {
    try {
      // JSON round-trip 移除 undefined 鍵，確保簽章用的 canonical JSON 與服務端解析結果一致。
      const payload = JSON.parse(JSON.stringify(request));
      const timestamp = String(now());
      const signature = createHmac('sha256', input.hmacSecret)
        .update(platformSigningString(path, timestamp, payload))
        .digest('hex');
      const response = await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [BRIDGE_PLATFORM_TIMESTAMP_HEADER]: timestamp,
          [BRIDGE_PLATFORM_SIGNATURE_HEADER]: signature,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = (await response.json().catch(() => null)) as BridgeErrorBody | null;
      if (!response.ok) {
        return {
          ok: false,
          error: {
            status: response.status,
            code: body?.error?.code ?? 'INTERNAL_ERROR',
            message: body?.error?.message ?? 'bridge 平台服務無法完成請求',
          },
        };
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        return {
          ok: false,
          error: { status: 502, code: 'INVALID_RESPONSE', message: 'bridge 平台回應格式錯誤' },
        };
      }
      return { ok: true, data: parsed.data as T };
    } catch {
      return {
        ok: false,
        error: { status: 503, code: 'UNREACHABLE', message: 'bridge 平台服務不可達' },
      };
    }
  }

  return {
    createInvite(request) {
      const payload = BridgeFieldGuestInviteRequestSchema.parse({
        deploymentId: input.deploymentId,
        orgId: request.orgId,
        sessionId: request.sessionId,
        actorUserId: request.actorUserId,
        ttlMinutes: request.ttlMinutes,
      });
      return post(BRIDGE_FIELD_GUEST_INVITES_PATH, BridgeFieldGuestInviteResponseSchema, payload);
    },
    revokeInvite(request) {
      const payload = BridgeFieldGuestRevokeRequestSchema.parse({
        deploymentId: input.deploymentId,
        inviteId: request.inviteId,
        sessionId: request.sessionId,
        actorUserId: request.actorUserId,
      });
      return post(
        BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH,
        BridgeFieldGuestRevokeResponseSchema,
        payload,
      );
    },
    admit(request) {
      const payload = BridgeFieldGuestAdmitRequestSchema.parse({
        deploymentId: input.deploymentId,
        code: request.code,
        tokenHash: request.tokenHash,
        ipHash: hashFieldGuestIp(request.ip, input.ipPepperSecret),
      });
      return post(BRIDGE_FIELD_GUEST_ADMIT_PATH, BridgeFieldGuestAdmitResponseSchema, payload);
    },
    decide(request) {
      const payload = BridgeFieldGuestDecisionRequestSchema.parse({
        deploymentId: input.deploymentId,
        sessionId: request.sessionId,
        guestId: request.guestId,
        action: request.action,
        actorUserId: request.actorUserId,
      });
      return post(BRIDGE_FIELD_GUEST_DECISION_PATH, BridgeFieldGuestDecisionResponseSchema, payload);
    },
    createClassInvite(request) {
      const payload = BridgeClassInviteRequestSchema.parse({
        deploymentId: input.deploymentId,
        orgId: request.orgId,
        sessionId: request.sessionId,
        actorUserId: request.actorUserId,
        allowedScope: request.allowedScope,
        maxClasses: request.maxClasses,
        expiresInMinutes: request.expiresInMinutes,
      });
      return post(BRIDGE_CLASS_INVITES_PATH, BridgeClassInviteResponseSchema, payload);
    },
    revokeClassInvite(request) {
      const payload = BridgeClassRevokeRequestSchema.parse({
        deploymentId: input.deploymentId,
        inviteId: request.inviteId,
        sessionId: request.sessionId,
        actorUserId: request.actorUserId,
      });
      return post(BRIDGE_CLASS_INVITES_REVOKE_PATH, BridgeClassRevokeResponseSchema, payload);
    },
    admitClass(request) {
      const payload = BridgeClassAdmitRequestSchema.parse({
        deploymentId: input.deploymentId,
        memberOrgId: request.memberOrgId,
        actorUserId: request.actorUserId,
        inviteCode: request.inviteCode,
        // classLabel 僅在 CE 內部轉成 HMAC key；wire 只見 64-hex，平台無法反推或跨欄位比對（MAJOR-1）。
        memberClassKey: hashBridgeClassKey(request.classLabel, input.ipPepperSecret),
      });
      return post(BRIDGE_CLASS_ADMIT_PATH, BridgeClassAdmitResponseSchema, payload);
    },
  };
}
