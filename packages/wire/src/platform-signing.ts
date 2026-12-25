import { canonicalHubJson } from './canonical-json.js';

/** 平台服務共用簽章時窗：5 分鐘。 */
export const PLATFORM_TIMESTAMP_WINDOW_MS = 5 * 60_000;

/** 簽章字串：`<timestamp>.<path>.<canonical JSON payload>`（沿用 hub-bridge 的 canonicalHubJson；
 *  綁定 path 防止同金鑰跨端點重放）。 */
export function platformSigningString(
  path: string,
  timestamp: string,
  payload: unknown,
): string {
  return `${timestamp}.${path}.${canonicalHubJson(payload)}`;
}

/** 時間戳是否落在允許時窗內（未來或過期皆拒絕）。 */
export function isPlatformTimestampFresh(
  timestamp: string,
  nowMs: number = Date.now(),
  windowMs: number = PLATFORM_TIMESTAMP_WINDOW_MS,
): boolean {
  if (!/^\d+$/.test(timestamp)) return false;
  const value = Number(timestamp);
  if (!Number.isSafeInteger(value)) return false;
  return Math.abs(nowMs - value) <= windowMs;
}
