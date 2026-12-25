import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, importJWK, SignJWT } from 'jose';
import { and, desc, eq, sql } from 'drizzle-orm';
import { ltiToolKeys, withTenantContext, type Database } from '@comclass/db';
import type { LtiToolKey } from '@comclass/contracts';
import { sealSecretString, unsealSecretString } from '../ai/byok.js';

export type LtiToolKeyRow = typeof ltiToolKeys.$inferSelect;

export function toLtiKeyDto(row: LtiToolKeyRow): LtiToolKey {
  return {
    id: row.id,
    orgId: row.orgId,
    kid: row.kid,
    alg: 'RS256',
    publicJwk: row.publicJwk,
    status: row.status,
    rotatedAt: row.rotatedAt ? row.rotatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listLtiKeys(db: Database, orgId: string, userId: string): Promise<LtiToolKey[]> {
  const rows = await withTenantContext(db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiToolKeys)
      .where(eq(ltiToolKeys.orgId, orgId))
      .orderBy(desc(ltiToolKeys.createdAt)),
  );
  return rows.map(toLtiKeyDto);
}

export async function createLtiKey(
  db: Database,
  input: { orgId: string; userId: string; status?: 'active' | 'next' },
): Promise<LtiToolKey> {
  const existing = await withTenantContext(db, { orgId: input.orgId, userId: input.userId }, (tx) =>
    tx
      .select()
      .from(ltiToolKeys)
      .where(eq(ltiToolKeys.orgId, input.orgId))
      .orderBy(desc(ltiToolKeys.createdAt)),
  );
  const hasActive = existing.some((row) => row.status === 'active');
  const status = input.status ?? (hasActive ? 'next' : 'active');
  const pair = await generateKeyPair('RS256', { extractable: true });
  const kid = `comclass-${randomUUID()}`;
  const publicJwk = {
    ...(await exportJWK(pair.publicKey)),
    kid,
    alg: 'RS256',
    use: 'sig',
  };
  const privateJwk = {
    ...(await exportJWK(pair.privateKey)),
    kid,
    alg: 'RS256',
    use: 'sig',
  };
  const privateKeyEnc = sealSecretString(JSON.stringify(privateJwk));
  const rows = await withTenantContext(db, { orgId: input.orgId, userId: input.userId }, (tx) =>
    tx
      .insert(ltiToolKeys)
      .values({
        orgId: input.orgId,
        kid,
        alg: 'RS256',
        publicJwk,
        privateKeyEnc,
        status,
        rotatedAt: status === 'active' ? new Date() : null,
      })
      .returning(),
  );
  return toLtiKeyDto(rows[0]!);
}

export async function promoteLtiKey(
  db: Database,
  input: { orgId: string; userId: string; id: string },
): Promise<LtiToolKey[]> {
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const targetRows = await tx
      .select()
      .from(ltiToolKeys)
      .where(and(eq(ltiToolKeys.id, input.id), eq(ltiToolKeys.orgId, input.orgId)))
      .limit(1);
    const target = targetRows[0];
    if (!target) throw new Error('找不到 LTI 金鑰');
    if (target.status === 'retired') throw new Error('已停用的金鑰不可推廣');
    const now = new Date();
    await tx
      .update(ltiToolKeys)
      .set({ status: 'next', rotatedAt: now })
      .where(
        and(
          eq(ltiToolKeys.orgId, input.orgId),
          eq(ltiToolKeys.status, 'active'),
          sql`${ltiToolKeys.id} <> ${target.id}`,
        ),
      );
    await tx
      .update(ltiToolKeys)
      .set({ status: 'active', rotatedAt: now })
      .where(eq(ltiToolKeys.id, target.id));
    const rows = await tx
      .select()
      .from(ltiToolKeys)
      .where(eq(ltiToolKeys.orgId, input.orgId))
      .orderBy(desc(ltiToolKeys.createdAt));
    return rows.map(toLtiKeyDto);
  });
}

export async function retireLtiKey(
  db: Database,
  input: { orgId: string; userId: string; id: string },
): Promise<LtiToolKey[]> {
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const targetRows = await tx
      .select()
      .from(ltiToolKeys)
      .where(and(eq(ltiToolKeys.id, input.id), eq(ltiToolKeys.orgId, input.orgId)))
      .limit(1);
    const target = targetRows[0];
    if (!target) throw new Error('找不到 LTI 金鑰');
    if (target.status === 'active') throw new Error('使用中的金鑰不可停用，請先推廣下一把金鑰');
    await tx
      .update(ltiToolKeys)
      .set({ status: 'retired', rotatedAt: new Date() })
      .where(eq(ltiToolKeys.id, target.id));
    const rows = await tx
      .select()
      .from(ltiToolKeys)
      .where(eq(ltiToolKeys.orgId, input.orgId))
      .orderBy(desc(ltiToolKeys.createdAt));
    return rows.map(toLtiKeyDto);
  });
}

export async function getActiveToolKeyRow(
  db: Database,
  orgId: string,
  userId: string,
): Promise<LtiToolKeyRow> {
  const rows = await withTenantContext(db, { orgId, userId }, (tx) =>
    tx
      .select()
      .from(ltiToolKeys)
      .where(and(eq(ltiToolKeys.orgId, orgId), eq(ltiToolKeys.status, 'active')))
      .orderBy(desc(ltiToolKeys.createdAt))
      .limit(1),
  );
  if (rows[0]) return rows[0];
  const created = await createLtiKey(db, { orgId, userId, status: 'active' });
  const refreshed = await withTenantContext(db, { orgId, userId }, (tx) =>
    tx.select().from(ltiToolKeys).where(eq(ltiToolKeys.id, created.id)).limit(1),
  );
  return refreshed[0]!;
}

export async function signWithActiveToolKey(
  db: Database,
  input: { orgId: string; userId: string; payload: Record<string, unknown>; expiresIn?: string },
): Promise<{ jwt: string; kid: string }> {
  const keyRow = await getActiveToolKeyRow(db, input.orgId, input.userId);
  const privateJwk = JSON.parse(unsealSecretString(keyRow.privateKeyEnc)) as Record<string, unknown>;
  const key = await importJWK(privateJwk, 'RS256');
  const jwt = await new SignJWT(input.payload)
    .setProtectedHeader({ alg: 'RS256', kid: keyRow.kid })
    .setIssuedAt()
    .setExpirationTime(input.expiresIn ?? '5m')
    .sign(key);
  return { jwt, kid: keyRow.kid };
}

export async function getPublicToolJwks(db: Database): Promise<Array<Record<string, unknown>>> {
  const result = await db.execute<{ kid: string; public_jwk: Record<string, unknown> }>(
    sql`SELECT kid, public_jwk FROM lti_public_jwks()`,
  );
  return result.rows.map((row) => {
    const jwk = row.public_jwk ?? {};
    return {
      kty: jwk.kty,
      n: jwk.n,
      e: jwk.e,
      kid: row.kid,
      alg: 'RS256',
      use: 'sig',
    };
  });
}
