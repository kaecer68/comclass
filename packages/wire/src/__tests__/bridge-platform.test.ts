import { describe, expect, it } from 'vitest';
import {
  BRIDGE_CLASS_ADMIT_PATH,
  BRIDGE_CLASS_INVITES_PATH,
  BRIDGE_CLASS_INVITES_REVOKE_PATH,
  BRIDGE_ENTITLEMENT_PATH,
  BRIDGE_ERROR_DUPLICATE_CLASS,
  BRIDGE_ERROR_GUEST_NOT_ACTIVE,
  BRIDGE_ERROR_LICENSE_REQUIRED,
  BRIDGE_ERROR_MAX_CLASSES,
  BRIDGE_ERROR_ON_STAGE_OCCUPIED,
  BRIDGE_ERROR_SCOPE_NOT_ALLOWED,
  BridgeClassAdmitRequestSchema,
  BridgeClassAdmitResponseSchema,
  BridgeClassInviteRequestSchema,
  BridgeClassInviteResponseSchema,
  BridgeClassRevokeRequestSchema,
  BRIDGE_FIELD_GUEST_ADMIT_PATH,
  BRIDGE_FIELD_GUEST_DECISION_PATH,
  BRIDGE_FIELD_GUEST_INVITES_PATH,
  BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH,
  BRIDGE_PLATFORM_SIGNATURE_HEADER,
  BRIDGE_PLATFORM_TIMESTAMP_HEADER,
  BRIDGE_PLATFORM_TIMESTAMP_WINDOW_MS,
  BridgeEntitlementRequestSchema,
  BridgeEntitlementResponseSchema,
  BridgeFieldGuestAdmitRequestSchema,
  BridgeFieldGuestAdmitResponseSchema,
  BridgeFieldGuestDecisionRequestSchema,
  BridgeFieldGuestDecisionResponseSchema,
  BridgeFieldGuestInviteRequestSchema,
  BridgeFieldGuestInviteResponseSchema,
  BridgeFieldGuestRevokeRequestSchema,
  PLATFORM_TIMESTAMP_WINDOW_MS,
  aiPlatformSigningString,
  isPlatformTimestampFresh,
  platformSigningString,
} from '../index.js';

describe('ADR-026 P3 bridge 平台線路契約', () => {
  it('請求契約只接受 deploymentId 與 orgId，並拒絕未知欄位', () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    expect(BridgeEntitlementRequestSchema.parse({ deploymentId: 'deploy-1', orgId })).toEqual({
      deploymentId: 'deploy-1',
      orgId,
    });
    expect(
      BridgeEntitlementRequestSchema.safeParse({
        deploymentId: 'deploy-1',
        orgId,
        studentName: '王小明',
      }).success,
    ).toBe(false);
    expect(BridgeEntitlementRequestSchema.safeParse({ deploymentId: '', orgId }).success).toBe(false);
    expect(
      BridgeEntitlementRequestSchema.safeParse({ deploymentId: 'deploy-1', orgId: 'not-a-uuid' })
        .success,
    ).toBe(false);
    for (const deploymentId of [
      '台北市立國中',
      'school-a.edu.tw',
      'deploy 1',
      'a'.repeat(65),
      'deploy/../x',
    ]) {
      expect(
        BridgeEntitlementRequestSchema.safeParse({ deploymentId, orgId }).success,
        deploymentId,
      ).toBe(false);
    }
  });

  it('回應契約驗證布林旗標、maxClasses 範圍與 expiresAt 可空', () => {
    const base = {
      crossSchool: true,
      fieldGuest: false,
      relay: true,
      maxClasses: 6,
      licenseId: 'lic-1',
      expiresAt: '2026-12-31T00:00:00.000Z',
    };
    expect(BridgeEntitlementResponseSchema.parse(base)).toEqual(base);
    expect(BridgeEntitlementResponseSchema.parse({ ...base, expiresAt: null }).expiresAt).toBeNull();
    for (const maxClasses of [0, 7, 1.5]) {
      expect(
        BridgeEntitlementResponseSchema.safeParse({ ...base, maxClasses }).success,
        String(maxClasses),
      ).toBe(false);
    }
    expect(
      BridgeEntitlementResponseSchema.safeParse({ ...base, extra: true }).success,
    ).toBe(false);
    for (const licenseId of ['   ', '', 'school-a.edu.tw', '台北市立國中', 'lic 1', 'a'.repeat(121)]) {
      expect(
        BridgeEntitlementResponseSchema.safeParse({ ...base, licenseId }).success,
        licenseId,
      ).toBe(false);
    }
    expect(
      BridgeEntitlementResponseSchema.safeParse({ ...base, licenseId: 'lic_ok-123' }).success,
    ).toBe(true);
  });

  it('簽章函式一般化且 aiPlatformSigningString 維持相容別名', () => {
    expect(platformSigningString(BRIDGE_ENTITLEMENT_PATH, '123', { b: 1, a: 2 })).toBe(
      '123./internal/v1/entitlement.{"a":2,"b":1}',
    );
    expect(aiPlatformSigningString).toBe(platformSigningString);
    expect(aiPlatformSigningString('/internal/v1/tutor-hint', '1', { a: 2 })).toBe(
      '1./internal/v1/tutor-hint.{"a":2}',
    );
  });

  it('時窗與標頭常數固定', () => {
    expect(BRIDGE_PLATFORM_TIMESTAMP_WINDOW_MS).toBe(5 * 60_000);
    expect(PLATFORM_TIMESTAMP_WINDOW_MS).toBe(BRIDGE_PLATFORM_TIMESTAMP_WINDOW_MS);
    expect(BRIDGE_PLATFORM_TIMESTAMP_HEADER).toBe('x-bridge-platform-timestamp');
    expect(BRIDGE_PLATFORM_SIGNATURE_HEADER).toBe('x-bridge-platform-signature');
    expect(isPlatformTimestampFresh('1000', 1000)).toBe(true);
    expect(isPlatformTimestampFresh('1000', 1000 + BRIDGE_PLATFORM_TIMESTAMP_WINDOW_MS + 1)).toBe(
      false,
    );
    expect(isPlatformTimestampFresh('abc', 1000)).toBe(false);
  });

  it('S2：外景邀請請求契約（ttlMinutes 1..30、strict、opaque ID）', () => {
    const base = {
      deploymentId: 'deploy-1',
      orgId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      actorUserId: '33333333-3333-4333-8333-333333333333',
    };
    expect(BridgeFieldGuestInviteRequestSchema.parse(base)).toEqual({ ...base, ttlMinutes: 30 });
    expect(BridgeFieldGuestInviteRequestSchema.parse({ ...base, ttlMinutes: 1 }).ttlMinutes).toBe(1);
    for (const ttlMinutes of [0, 31, 1.5]) {
      expect(
        BridgeFieldGuestInviteRequestSchema.safeParse({ ...base, ttlMinutes }).success,
        String(ttlMinutes),
      ).toBe(false);
    }
    expect(
      BridgeFieldGuestInviteRequestSchema.safeParse({ ...base, guestLabel: '解說員' }).success,
    ).toBe(false);
  });

  it('S2：外景邀請回應契約（6 碼 code、一次性 token 與 hash）', () => {
    const base = {
      inviteId: '11111111-1111-4111-8111-111111111111',
      code: '123456',
      token: 'opaque-token-value',
      tokenHash: 'a'.repeat(64),
      expiresAt: '2026-12-31T00:00:00.000Z',
    };
    expect(BridgeFieldGuestInviteResponseSchema.parse(base)).toEqual(base);
    for (const code of ['12345', '1234567', 'abcdef', '１２３４５６']) {
      expect(
        BridgeFieldGuestInviteResponseSchema.safeParse({ ...base, code }).success,
        code,
      ).toBe(false);
    }
    expect(
      BridgeFieldGuestInviteResponseSchema.safeParse({ ...base, orgName: '某國中' }).success,
    ).toBe(false);
  });

  it('S2：准入請求 code／tokenHash 至少一個，ipHash 必填（不得明文 IP）', () => {
    const base = {
      deploymentId: 'deploy-1',
      ipHash: 'b'.repeat(64),
    };
    expect(
      BridgeFieldGuestAdmitRequestSchema.parse({ ...base, code: '123456' }).code,
    ).toBe('123456');
    expect(
      BridgeFieldGuestAdmitRequestSchema.parse({ ...base, tokenHash: 'a'.repeat(64) }).tokenHash,
    ).toBe('a'.repeat(64));
    expect(BridgeFieldGuestAdmitRequestSchema.safeParse(base).success).toBe(false);
    // ipHash 不得是明文 IPv4／IPv6。
    expect(
      BridgeFieldGuestAdmitRequestSchema.safeParse({ ...base, code: '123456', ipHash: '8.8.8.8' })
        .success,
    ).toBe(false);
    expect(
      BridgeFieldGuestAdmitRequestSchema.safeParse({
        ...base,
        code: '123456',
        ipHash: '2001:db8::1',
      }).success,
    ).toBe(false);
    expect(
      BridgeFieldGuestAdmitRequestSchema.safeParse({ ...base, code: '123456', ip: '8.8.8.8' })
        .success,
    ).toBe(false);
  });

  it('S2：准入回應 mediaPolicy 固定 canPublish=true 且 ttlSeconds≤1800', () => {
    const base = {
      guestId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      orgId: '33333333-3333-4333-8333-333333333333',
      inviteId: '44444444-4444-4444-8444-444444444444',
      expiresAtMs: 1_800_000_000_000,
      mediaPolicy: { canPublish: true, ttlSeconds: 1800 },
    };
    expect(BridgeFieldGuestAdmitResponseSchema.parse(base)).toEqual(base);
    for (const ttlSeconds of [0, 1801, 1.5]) {
      expect(
        BridgeFieldGuestAdmitResponseSchema.safeParse({
          ...base,
          mediaPolicy: { canPublish: true, ttlSeconds },
        }).success,
        String(ttlSeconds),
      ).toBe(false);
    }
    expect(
      BridgeFieldGuestAdmitResponseSchema.safeParse({
        ...base,
        mediaPolicy: { canPublish: false, ttlSeconds: 60 },
      }).success,
    ).toBe(false);
  });

  it('S2：decision 請求 action 限定 approve／disconnect，回應狀態機限定三值', () => {
    const base = {
      deploymentId: 'deploy-1',
      sessionId: '22222222-2222-4222-8222-222222222222',
      guestId: '11111111-1111-4111-8111-111111111111',
      actorUserId: '33333333-3333-4333-8333-333333333333',
    };
    expect(BridgeFieldGuestDecisionRequestSchema.parse({ ...base, action: 'approve' }).action).toBe(
      'approve',
    );
    expect(
      BridgeFieldGuestDecisionRequestSchema.safeParse({ ...base, action: 'remove' }).success,
    ).toBe(false);
    expect(
      BridgeFieldGuestDecisionResponseSchema.parse({
        guestId: base.guestId,
        status: 'approved_on_stage',
        decidedAt: '2026-12-31T00:00:00.000Z',
      }).status,
    ).toBe('approved_on_stage');
    expect(
      BridgeFieldGuestDecisionResponseSchema.safeParse({
        guestId: base.guestId,
        status: 'banned',
        decidedAt: '2026-12-31T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('S2：revoke 請求契約含 deploymentId（跨部署定位，與 invite/admit 一致）', () => {
    const base = {
      deploymentId: 'deploy-1',
      inviteId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      actorUserId: '33333333-3333-4333-8333-333333333333',
    };
    expect(BridgeFieldGuestRevokeRequestSchema.parse(base)).toEqual(base);
    expect(BridgeFieldGuestRevokeRequestSchema.safeParse({ ...base, deploymentId: 'x'.repeat(65) }).success).toBe(false);
    expect(BridgeFieldGuestRevokeRequestSchema.safeParse({ ...base, school: '某國中' }).success).toBe(false);
  });

  it('S3：跨校邀請請求契約（maxClasses 2..6、expiresInMinutes 1..1440、strict）', () => {
    const base = {
      deploymentId: 'deploy-1',
      orgId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
      actorUserId: '33333333-3333-4333-8333-333333333333',
    };
    const parsed = BridgeClassInviteRequestSchema.parse(base);
    expect(parsed).toEqual({ ...base, allowedScope: 'both', maxClasses: 6, expiresInMinutes: 120 });
    for (const maxClasses of [1, 7, 2.5]) {
      expect(
        BridgeClassInviteRequestSchema.safeParse({ ...base, maxClasses }).success,
        String(maxClasses),
      ).toBe(false);
    }
    expect(
      BridgeClassInviteRequestSchema.safeParse({ ...base, classLabel: '三年二班' }).success,
    ).toBe(false);
  });

  it('S3：跨校回應契約——inviteCode 排除 I/O/0/1，roleInBridge 固定 co_class', () => {
    const invite = {
      inviteId: '11111111-1111-4111-8111-111111111111',
      inviteCode: 'AB2CDE',
      expiresAt: '2026-12-31T00:00:00.000Z',
    };
    expect(BridgeClassInviteResponseSchema.parse(invite)).toEqual(invite);
    for (const inviteCode of ['AB1CDE', 'AB0CDE', 'ABICDE', 'ABOCDE', 'ABC', 'A'.repeat(13), 'ab2cde']) {
      expect(
        BridgeClassInviteResponseSchema.safeParse({ ...invite, inviteCode }).success,
        inviteCode,
      ).toBe(false);
    }
    const admit = {
      sessionId: '22222222-2222-4222-8222-222222222222',
      hostOrgId: '33333333-3333-4333-8333-333333333333',
      classGroupId: '44444444-4444-4444-8444-444444444444',
      scope: 'cross_school',
      roleInBridge: 'co_class',
    };
    expect(BridgeClassAdmitResponseSchema.parse(admit)).toEqual(admit);
    expect(
      BridgeClassAdmitResponseSchema.safeParse({ ...admit, roleInBridge: 'origin_host' }).success,
    ).toBe(false);
    expect(
      BridgeClassAdmitResponseSchema.safeParse({ ...admit, orgName: '某國中' }).success,
    ).toBe(false);
  });

  it('S3：admit 請求僅 opaque ID＋code＋classKey hash；無 classLabel／校名', () => {
    const base = {
      deploymentId: 'deploy-member',
      memberOrgId: '11111111-1111-4111-8111-111111111111',
      actorUserId: '33333333-3333-4333-8333-333333333333',
      inviteCode: 'AB2CDE',
    };
    expect(BridgeClassAdmitRequestSchema.parse(base).memberClassKey).toBeUndefined();
    expect(
      BridgeClassAdmitRequestSchema.parse({ ...base, memberClassKey: 'a'.repeat(64) })
        .memberClassKey,
    ).toBe('a'.repeat(64));
    expect(
      BridgeClassAdmitRequestSchema.safeParse({ ...base, classLabel: '協同班' }).success,
    ).toBe(false);
    expect(
      BridgeClassAdmitRequestSchema.safeParse({ ...base, memberClassKey: '三年二班' }).success,
    ).toBe(false);
    expect(
      BridgeClassRevokeRequestSchema.parse({
        deploymentId: 'deploy-1',
        inviteId: '11111111-1111-4111-8111-111111111111',
        sessionId: '22222222-2222-4222-8222-222222222222',
        actorUserId: '33333333-3333-4333-8333-333333333333',
      }).deploymentId,
    ).toBe('deploy-1');
  });

  it('S3：端點路徑與錯誤碼常數固定', () => {
    expect(BRIDGE_CLASS_INVITES_PATH).toBe('/internal/v1/bridge/invites');
    expect(BRIDGE_CLASS_INVITES_REVOKE_PATH).toBe('/internal/v1/bridge/invites/revoke');
    expect(BRIDGE_CLASS_ADMIT_PATH).toBe('/internal/v1/bridge/admit');
    expect(BRIDGE_ERROR_LICENSE_REQUIRED).toBe('LICENSE_REQUIRED');
    expect(BRIDGE_ERROR_SCOPE_NOT_ALLOWED).toBe('SCOPE_NOT_ALLOWED');
    expect(BRIDGE_ERROR_MAX_CLASSES).toBe('MAX_CLASSES');
    expect(BRIDGE_ERROR_DUPLICATE_CLASS).toBe('DUPLICATE_CLASS');
  });

  it('S2：端點路徑與錯誤碼常數固定', () => {
    expect(BRIDGE_FIELD_GUEST_INVITES_PATH).toBe('/internal/v1/field-guest/invites');
    expect(BRIDGE_FIELD_GUEST_INVITES_REVOKE_PATH).toBe(
      '/internal/v1/field-guest/invites/revoke',
    );
    expect(BRIDGE_FIELD_GUEST_ADMIT_PATH).toBe('/internal/v1/field-guest/admit');
    expect(BRIDGE_FIELD_GUEST_DECISION_PATH).toBe('/internal/v1/field-guest/decision');
    expect(BRIDGE_ERROR_ON_STAGE_OCCUPIED).toBe('ON_STAGE_OCCUPIED');
    expect(BRIDGE_ERROR_GUEST_NOT_ACTIVE).toBe('GUEST_NOT_ACTIVE');
  });
});
