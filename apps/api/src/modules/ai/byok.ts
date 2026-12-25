import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { aiByokKeys, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';

export interface AiByokKeyMetadata {
  id: string;
  label: string;
  fingerprint: string;
  status: 'active' | 'revoked';
  createdAt: Date;
}

/** 每次呼叫時讀取，方便測試以臨時程序環境切換；未設定時一律 503。 */
function loadMasterKey(): Buffer | null {
  const raw = process.env.BYOK_MASTER_KEY;
  if (!raw) return null;
  const decoded = Buffer.from(raw, 'base64');
  if (decoded.length !== 32) {
    throw new AppError('INTERNAL_ERROR', 'BYOK_MASTER_KEY 必須是 base64 編碼的 32 bytes', 500);
  }
  return decoded;
}

function requireMasterKey(): Buffer {
  const key = loadMasterKey();
  if (!key) {
    throw new AppError(
      'AI_BYOK_UNAVAILABLE',
      '平台未設定 BYOK_MASTER_KEY，自帶金鑰功能暫時不可用',
      503,
    );
  }
  return key;
}

export function fingerprintOf(plaintext: string): string {
  return createHash('sha256').update(plaintext, 'utf8').digest('hex').slice(0, 16);
}

interface SealedKey {
  ciphertext: string;
  nonce: string;
  tag: string;
}

function seal(masterKey: Buffer, plaintext: string): SealedKey {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    nonce: nonce.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

/** 僅供內部（M6-B tutor 呼叫）使用；明文不得進入回應、log 或資料庫。 */
export function unsealKey(masterKey: Buffer, sealed: SealedKey): string {
  const decipher = createDecipheriv('aes-256-gcm', masterKey, Buffer.from(sealed.nonce, 'base64'));
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** 建立金鑰：只落庫密文與指紋，回傳不含明文的 metadata。 */
export async function createKey(
  db: Database,
  input: { orgId: string; userId: string; label: string; apiKey: string },
): Promise<AiByokKeyMetadata> {
  const masterKey = requireMasterKey();
  const sealed = seal(masterKey, input.apiKey);
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const rows = await tx
      .insert(aiByokKeys)
      .values({
        orgId: input.orgId,
        userId: input.userId,
        label: input.label,
        ciphertext: sealed.ciphertext,
        nonce: sealed.nonce,
        tag: sealed.tag,
        keyFingerprint: fingerprintOf(input.apiKey),
        status: 'active',
      })
      .returning({
        id: aiByokKeys.id,
        label: aiByokKeys.label,
        fingerprint: aiByokKeys.keyFingerprint,
        status: aiByokKeys.status,
        createdAt: aiByokKeys.createdAt,
      });
    return rows[0]!;
  });
}

/** 只回 metadata；密文欄位與明文永遠不離開此模組。 */
export async function listKeys(
  db: Database,
  input: { orgId: string; userId: string },
): Promise<AiByokKeyMetadata[]> {
  const masterKey = loadMasterKey();
  if (!masterKey) {
    throw new AppError(
      'AI_BYOK_UNAVAILABLE',
      '平台未設定 BYOK_MASTER_KEY，自帶金鑰功能暫時不可用',
      503,
    );
  }
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) =>
    tx
      .select({
        id: aiByokKeys.id,
        label: aiByokKeys.label,
        fingerprint: aiByokKeys.keyFingerprint,
        status: aiByokKeys.status,
        createdAt: aiByokKeys.createdAt,
      })
      .from(aiByokKeys)
      .where(and(eq(aiByokKeys.orgId, input.orgId), eq(aiByokKeys.userId, input.userId)))
      .orderBy(desc(aiByokKeys.createdAt)),
  );
}

/** 撤銷本人金鑰；找不到或已撤銷回 404。 */
export async function revokeKey(
  db: Database,
  input: { orgId: string; userId: string; keyId: string },
): Promise<AiByokKeyMetadata> {
  const masterKey = requireMasterKey();
  void masterKey;
  const rows = await withTenantContext(
    db,
    { orgId: input.orgId, userId: input.userId },
    async (tx) =>
      tx
        .update(aiByokKeys)
        .set({ status: 'revoked', revokedAt: new Date() })
        .where(
          and(
            eq(aiByokKeys.id, input.keyId),
            eq(aiByokKeys.orgId, input.orgId),
            eq(aiByokKeys.userId, input.userId),
            eq(aiByokKeys.status, 'active'),
          ),
        )
        .returning({
          id: aiByokKeys.id,
          label: aiByokKeys.label,
          fingerprint: aiByokKeys.keyFingerprint,
          status: aiByokKeys.status,
          createdAt: aiByokKeys.createdAt,
        }),
  );
  if (rows.length === 0) {
    throw new AppError('NOT_FOUND', '找不到可撤銷的金鑰', 404);
  }
  return rows[0]!;
}

/** M9A-1：整合端點憑證沿用 BYOK AES-256-GCM 信封格式（JSON 字串）。 */
export function sealSecretString(plaintext: string): string {
  const masterKey = requireMasterKey();
  return JSON.stringify(seal(masterKey, plaintext));
}

export function unsealSecretString(sealed: string): string {
  const masterKey = requireMasterKey();
  let parsed: SealedKey;
  try {
    parsed = JSON.parse(sealed) as SealedKey;
  } catch {
    throw new AppError('INTERNAL_ERROR', '整合端點憑證格式錯誤', 500);
  }
  if (
    !parsed ||
    typeof parsed.ciphertext !== 'string' ||
    typeof parsed.nonce !== 'string' ||
    typeof parsed.tag !== 'string'
  ) {
    throw new AppError('INTERNAL_ERROR', '整合端點憑證格式錯誤', 500);
  }
  return unsealKey(masterKey, parsed);
}
