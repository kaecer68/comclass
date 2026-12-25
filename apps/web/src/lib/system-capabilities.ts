import type { SystemCapabilities } from '@comclass/contracts';

/**
 * system capabilities 的 fail-open 預設（ADR-026 P1b）。
 *
 * 端點異常或 payload 不合法時視為全部可用：維持現行行為，
 * 避免正式站因 capabilities 端點故障而隱藏功能。
 * edition 不參與入口 gating，此處僅為型別完整。
 */
export const DEFAULT_SYSTEM_CAPABILITIES: SystemCapabilities = {
  edition: 'ce',
  learnHub: true,
  aiTutor: true,
  crossSchoolBridge: true,
  fieldGuestStream: true,
};

export const SYSTEM_CAPABILITIES_URL = '/api/v1/system/capabilities';
