const UNIQUE_VIOLATION_CODE = '23505';

/**
 * 判斷錯誤是否為 PostgreSQL 唯一鍵違反（SQLSTATE 23505）。
 * drizzle-orm 0.45 會把 pg 錯誤包成 DrizzleQueryError（code 放在 cause 上），
 * 因此沿 cause 鏈尋找 code；原始 pg 錯誤（外層即有 code）同樣適用。
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 8; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    const code = (current as { code?: unknown }).code;
    if (code === UNIQUE_VIOLATION_CODE) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
