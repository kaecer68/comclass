export type CorsOriginOption = string | boolean | string[];

/**
 * 將 CORS_ORIGIN 環境變數解析為 @fastify/cors 可接受的 origin 設定。
 * - 單一來源維持字串
 * - 逗號分隔來源轉為 trim 後的非空字串陣列
 * - `*`、boolean、未設定維持向下相容
 */
export function parseCorsOrigin(value: string | boolean | undefined): CorsOriginOption {
  if (typeof value === 'boolean') return value;
  if (value === undefined) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed === '*') return '*';
  const parts = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return true;
  if (parts.length === 1) return parts[0]!;
  return parts;
}

export const parseCorsOrigins = parseCorsOrigin;
