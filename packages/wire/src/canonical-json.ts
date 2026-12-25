/** 穩定 JSON 序列化（鍵排序）供橋接快照與平台請求 HMAC 簽章使用。 */
export function canonicalHubJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalHubJson(item)).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalHubJson(object[key])}`)
    .join(',')}}`;
}
