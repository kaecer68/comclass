import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface OutboundUrlPolicy {
  allowedHosts?: string[];
  allowPrivateHosts?: boolean;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
  if (normalized.startsWith('::ffff:')) return isPrivateIpv4(normalized.slice(7));
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) return isPrivateIpv6(ip);
  return true;
}

/** 預設阻斷 localhost／私有網段／link-local；測試可注入 allowedHosts 或 allowPrivateHosts。 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  policy: OutboundUrlPolicy = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('外部端點 URL 格式錯誤');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('外部端點只允許 http/https');
  }
  const hostname = url.hostname.toLowerCase();
  const allowedHosts = new Set((policy.allowedHosts ?? []).map((host) => host.toLowerCase()));
  if (allowedHosts.has(hostname)) return url;
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    if (policy.allowPrivateHosts) return url;
    throw new Error('外部端點不可指向 localhost（SSRF 防護）');
  }
  if (isIP(hostname)) {
    if (!policy.allowPrivateHosts && isPrivateAddress(hostname)) {
      throw new Error('外部端點不可指向私有網段（SSRF 防護）');
    }
    return url;
  }
  if (!hostname.includes('.')) {
    if (policy.allowPrivateHosts) return url;
    throw new Error('外部端點不可指向內部主機名稱（SSRF 防護）');
  }
  let addresses: Array<{ address: string }> = [];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    if (policy.allowPrivateHosts) return url;
    // FQDN 目前無法解析時先允許儲存；實際推送／歸檔時仍會再次驗證解析結果。
    return url;
  }
  if (!policy.allowPrivateHosts) {
    for (const entry of addresses) {
      if (isPrivateAddress(entry.address)) {
        throw new Error('外部端點解析到私有網段（SSRF 防護）');
      }
    }
  }
  return url;
}
