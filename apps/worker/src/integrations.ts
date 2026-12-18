import { createDecipheriv, createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Worker } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import {
  integrationDeliveryLogs,
  integrationEndpoints,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { XapiStatementSchema } from '@comclass/contracts';

const INTEGRATIONS_QUEUE = 'comclass-integrations';

function unsealSecretString(sealed: string): string {
  const rawKey = process.env.BYOK_MASTER_KEY;
  if (!rawKey) throw new Error('平台未設定 BYOK_MASTER_KEY，無法解密整合端點憑證');
  const masterKey = Buffer.from(rawKey, 'base64');
  if (masterKey.length !== 32) throw new Error('BYOK_MASTER_KEY 必須是 base64 編碼的 32 bytes');
  const parsed = JSON.parse(sealed) as { ciphertext?: string; nonce?: string; tag?: string };
  if (!parsed.ciphertext || !parsed.nonce || !parsed.tag) throw new Error('整合端點憑證格式錯誤');
  const decipher = createDecipheriv('aes-256-gcm', masterKey, Buffer.from(parsed.nonce, 'base64'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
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
  if (family === 6) {
    const value = ip.toLowerCase();
    return (
      value === '::1' ||
      value === '::' ||
      value.startsWith('fc') ||
      value.startsWith('fd') ||
      value.startsWith('fe8') ||
      value.startsWith('fe9') ||
      value.startsWith('fea') ||
      value.startsWith('feb') ||
      (value.startsWith('::ffff:') && isPrivateAddress(value.slice(7)))
    );
  }
  return true;
}

export async function assertSafeXapiUrl(
  rawUrl: string,
  policy: { allowedHosts?: string[]; allowPrivateHosts?: boolean } = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('xAPI LRS URL 格式錯誤');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('xAPI LRS 只允許 http/https');
  }
  const hostname = url.hostname.toLowerCase();
  if ((policy.allowedHosts ?? []).map((host) => host.toLowerCase()).includes(hostname)) return url;
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    if (policy.allowPrivateHosts) return url;
    throw new Error('xAPI LRS 不可指向 localhost（SSRF 防護）');
  }
  if (isIP(hostname)) {
    if (!policy.allowPrivateHosts && isPrivateAddress(hostname)) {
      throw new Error('xAPI LRS 不可指向私有網段（SSRF 防護）');
    }
    return url;
  }
  if (!hostname.includes('.')) {
    if (policy.allowPrivateHosts) return url;
    throw new Error('xAPI LRS 不可指向內部主機名稱（SSRF 防護）');
  }
  let addresses: Array<{ address: string }> = [];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    if (policy.allowPrivateHosts) return url;
    throw new Error('xAPI LRS DNS 無法解析');
  }
  if (!policy.allowPrivateHosts) {
    for (const entry of addresses) {
      if (isPrivateAddress(entry.address)) throw new Error('xAPI LRS 解析到私有網段（SSRF 防護）');
    }
  }
  return url;
}

export interface ProcessXapiDeliveryInput {
  db: Database;
  orgId: string;
  endpointId: string;
  deliveryId: string;
  statement: unknown;
  fetchImpl?: typeof fetch;
  allowedHosts?: string[];
  allowPrivateHosts?: boolean;
}

export async function processXapiDelivery(input: ProcessXapiDeliveryInput): Promise<'delivered' | 'skipped'> {
  const statement = XapiStatementSchema.parse(input.statement);
  const loaded = await withTenantContext(
    input.db,
    { orgId: input.orgId, userId: null },
    async (tx) => {
      const endpointRows = await tx
        .select()
        .from(integrationEndpoints)
        .where(
          and(
            eq(integrationEndpoints.id, input.endpointId),
            eq(integrationEndpoints.orgId, input.orgId),
          ),
        )
        .limit(1);
      const logRows = await tx
        .select()
        .from(integrationDeliveryLogs)
        .where(
          and(
            eq(integrationDeliveryLogs.id, input.deliveryId),
            eq(integrationDeliveryLogs.orgId, input.orgId),
          ),
        )
        .limit(1);
      return { endpoint: endpointRows[0], log: logRows[0] };
    },
  );
  if (!loaded.endpoint || !loaded.log) throw new Error('找不到整合端點或交付紀錄');
  const currentLog = loaded.log;
  if (!loaded.endpoint.enabled) throw new Error('整合端點已停用');
  if (currentLog.status === 'delivered' || currentLog.status === 'purged') return 'skipped';
  const config = (loaded.endpoint.configJson ?? {}) as Record<string, unknown>;
  const urlValue =
    typeof config.url === 'string'
      ? config.url
      : typeof config.endpoint === 'string'
        ? config.endpoint
        : '';
  if (!urlValue) throw new Error('xAPI LRS 端點缺少 config.url');
  let url: URL;
  try {
    url = await assertSafeXapiUrl(urlValue, {
      allowedHosts: input.allowedHosts,
      allowPrivateHosts: input.allowPrivateHosts,
    });
  } catch (error) {
    await withTenantContext(
      input.db,
      { orgId: input.orgId, userId: null },
      async (tx) =>
        tx
          .update(integrationDeliveryLogs)
          .set({
            status: 'failed',
            attemptCount: currentLog.attemptCount + 1,
            errorMessage: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          })
          .where(eq(integrationDeliveryLogs.id, input.deliveryId)),
    );
    throw error;
  }
  const version =
    typeof config.xapiVersion === 'string' && ['1.0.3', '2.0.0'].includes(config.xapiVersion)
      ? config.xapiVersion
      : '1.0.3';
  const credentials = loaded.endpoint.credentialsEnc
    ? (JSON.parse(unsealSecretString(loaded.endpoint.credentialsEnc)) as Record<string, string>)
    : {};
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
    'X-Experience-API-Version': version,
    'Idempotency-Key': currentLog.idempotencyKey,
  };
  if (credentials.bearerToken) headers.authorization = `Bearer ${credentials.bearerToken}`;
  else if (credentials.username || credentials.password) {
    headers.authorization = `Basic ${Buffer.from(
      `${credentials.username ?? ''}:${credentials.password ?? ''}`,
    ).toString('base64')}`;
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  const attempt = currentLog.attemptCount + 1;
  try {
    const response = await fetchImpl(url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(statement),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`xAPI LRS 回應 ${response.status}`);
    }
    await withTenantContext(
      input.db,
      { orgId: input.orgId, userId: null },
      async (tx) =>
        tx
          .update(integrationDeliveryLogs)
          .set({
            status: 'delivered',
            attemptCount: attempt,
            errorMessage: null,
            payloadSha256: createHash('sha256').update(JSON.stringify(statement)).digest('hex'),
          })
          .where(eq(integrationDeliveryLogs.id, input.deliveryId)),
    );
    return 'delivered';
  } catch (error) {
    await withTenantContext(
      input.db,
      { orgId: input.orgId, userId: null },
      async (tx) =>
        tx
          .update(integrationDeliveryLogs)
          .set({
            status: 'failed',
            attemptCount: attempt,
            errorMessage: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          })
          .where(eq(integrationDeliveryLogs.id, input.deliveryId)),
    );
    throw error;
  }
}

export async function startIntegrationsWorker(input: {
  db: Database;
  redisUrl: string;
  fetchImpl?: typeof fetch;
  allowedHosts?: string[];
  allowPrivateHosts?: boolean;
}) {
  const worker = new Worker(
    INTEGRATIONS_QUEUE,
    async (job) => {
      const data = job.data as {
        action?: string;
        orgId?: string;
        endpointId?: string;
        deliveryId?: string;
        statement?: unknown;
      };
      if (data.action !== 'xapi-delivery') return;
      if (!data.orgId || !data.endpointId || !data.deliveryId) return;
      await processXapiDelivery({
        db: input.db,
        orgId: data.orgId,
        endpointId: data.endpointId,
        deliveryId: data.deliveryId,
        statement: data.statement,
        fetchImpl: input.fetchImpl,
        allowedHosts: input.allowedHosts,
        allowPrivateHosts: input.allowPrivateHosts,
      });
    },
    { connection: { url: input.redisUrl } },
  );
  return { worker, close: () => worker.close() };
}
