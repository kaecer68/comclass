import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  integrationDeliveryLogs,
  integrationEndpoints,
  withTenantContext,
  type Database,
} from '@comclass/db';
import type {
  ByosArchiveResponse,
  IntegrationDeliveryLog,
  IntegrationEndpoint,
} from '@comclass/contracts';
import { unsealSecretString } from '../ai/byok.js';
import {
  createS3ArchiveAdapter,
  createWebDavArchiveAdapter,
  type ByosArchiveAdapter,
} from './byos.js';
import {
  createGoogleDriveArchiveAdapter,
  createOneDriveArchiveAdapter,
} from './cloud-drive.js';

export type IntegrationEndpointRow = typeof integrationEndpoints.$inferSelect;
export type IntegrationDeliveryLogRow = typeof integrationDeliveryLogs.$inferSelect;

export function toEndpointDto(row: IntegrationEndpointRow): IntegrationEndpoint {
  return {
    id: row.id,
    orgId: row.orgId,
    kind: row.kind,
    name: row.name,
    config: (row.configJson ?? {}) as Record<string, unknown>,
    hasCredentials: Boolean(row.credentialsEnc),
    enabled: row.enabled,
    purgeAfterArchive: row.purgeAfterArchive,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toDeliveryLogDto(row: IntegrationDeliveryLogRow): IntegrationDeliveryLog {
  return {
    id: row.id,
    orgId: row.orgId,
    endpointId: row.endpointId,
    deliveryKind: row.deliveryKind,
    idempotencyKey: row.idempotencyKey,
    status: row.status,
    attemptCount: row.attemptCount,
    payloadSha256: row.payloadSha256,
    remoteKey: row.remoteKey,
    purgedAt: row.purgedAt ? row.purgedAt.toISOString() : null,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

export function decryptEndpointCredentials(credentialsEnc: string | null): Record<string, string> {
  if (!credentialsEnc) return {};
  const plaintext = unsealSecretString(credentialsEnc);
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw new Error('整合端點憑證內容格式錯誤');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('整合端點憑證必須是物件');
  }
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
  );
}

export function createByosAdapterFromEndpoint(
  endpoint: IntegrationEndpointRow,
  options: { fetchImpl?: typeof fetch; s3Client?: import('@aws-sdk/client-s3').S3Client } = {},
): ByosArchiveAdapter {
  const config = (endpoint.configJson ?? {}) as Record<string, unknown>;
  const credentials = decryptEndpointCredentials(endpoint.credentialsEnc);
  if (endpoint.kind === 'byos_s3') {
    const endpointUrl =
      typeof config.endpoint === 'string'
        ? config.endpoint
        : typeof config.baseUrl === 'string'
          ? config.baseUrl
          : '';
    return createS3ArchiveAdapter({
      endpoint: endpointUrl,
      region: typeof config.region === 'string' ? config.region : 'garage',
      bucket: typeof config.bucket === 'string' ? config.bucket : '',
      prefix: typeof config.prefix === 'string' ? config.prefix : undefined,
      forcePathStyle: config.forcePathStyle !== false,
      accessKeyId: credentials.accessKeyId ?? '',
      secretAccessKey: credentials.secretAccessKey ?? '',
      client: options.s3Client,
    });
  }
  if (endpoint.kind === 'byos_webdav') {
    return createWebDavArchiveAdapter({
      baseUrl: typeof config.baseUrl === 'string' ? config.baseUrl : '',
      rootPath: typeof config.rootPath === 'string' ? config.rootPath : undefined,
      username: credentials.username,
      password: credentials.password,
      bearerToken: credentials.bearerToken,
      fetchImpl: options.fetchImpl,
    });
  }
  if (endpoint.kind === 'byos_google_drive') {
    return createGoogleDriveArchiveAdapter({
      apiBaseUrl: typeof config.apiBaseUrl === 'string' ? config.apiBaseUrl : undefined,
      folderId: typeof config.folderId === 'string' ? config.folderId : undefined,
      accessToken: credentials.accessToken ?? '',
      fetchImpl: options.fetchImpl,
    });
  }
  if (endpoint.kind === 'byos_onedrive') {
    return createOneDriveArchiveAdapter({
      apiBaseUrl: typeof config.apiBaseUrl === 'string' ? config.apiBaseUrl : undefined,
      driveId: typeof config.driveId === 'string' ? config.driveId : undefined,
      accessToken: credentials.accessToken ?? '',
      fetchImpl: options.fetchImpl,
    });
  }
  throw new Error('此端點類型不支援 BYOS 歸檔');
}

export interface ArchiveTempPurgeInput {
  orgId: string;
  endpointId: string;
  deliveryId: string;
  remoteKey: string;
  tempKey?: string;
}

export function validateIntegrationTempKey(orgId: string, tempKey: string): void {
  const expectedPrefix = `integrations/${orgId}/tmp/`;
  if (
    !tempKey.startsWith(expectedPrefix) ||
    tempKey.includes('..') ||
    tempKey.slice(expectedPrefix.length).trim().length === 0
  ) {
    throw new Error('暫存清理鍵不合法或跨租戶，已拒絕');
  }
}

export interface ArchiveToByosInput {
  db: Database;
  orgId: string;
  userId: string;
  endpoint: IntegrationEndpointRow;
  body: Buffer;
  remoteKey: string;
  contentType: string;
  idempotencyKey?: string;
  adapter: ByosArchiveAdapter;
  purgeTemp?: (input: ArchiveTempPurgeInput) => Promise<void>;
  tempKey?: string;
}

export async function archiveToByos(input: ArchiveToByosInput): Promise<ByosArchiveResponse> {
  if (input.tempKey) validateIntegrationTempKey(input.orgId, input.tempKey);
  const payloadSha256 = createHash('sha256').update(input.body).digest('hex');
  const idempotencyKey =
    input.idempotencyKey ?? `byos:${input.endpoint.id}:${input.remoteKey}:${payloadSha256}`;
  const deliveryKind = 'byos_archive';
  const existing = await withTenantContext(
    input.db,
    { orgId: input.orgId, userId: input.userId },
    async (tx) =>
      tx
        .select()
        .from(integrationDeliveryLogs)
        .where(
          and(
            eq(integrationDeliveryLogs.orgId, input.orgId),
            eq(integrationDeliveryLogs.deliveryKind, deliveryKind),
            eq(integrationDeliveryLogs.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1),
  );
  const existingRow = existing[0];
  if (existingRow && (existingRow.status === 'delivered' || existingRow.status === 'purged')) {
    return toArchiveResponse(existingRow);
  }
  const deliveryId = existingRow?.id ?? randomUUID();
  const created = await withTenantContext(
    input.db,
    { orgId: input.orgId, userId: input.userId },
    async (tx) => {
      if (!existingRow) {
        const rows = await tx
          .insert(integrationDeliveryLogs)
          .values({
            id: deliveryId,
            orgId: input.orgId,
            endpointId: input.endpoint.id,
            deliveryKind,
            idempotencyKey,
            status: 'pending',
            attemptCount: 1,
            payloadSha256,
            remoteKey: input.remoteKey,
          })
          .returning();
        return rows[0]!;
      }
      const rows = await tx
        .update(integrationDeliveryLogs)
        .set({
          status: 'pending',
          attemptCount: existingRow.attemptCount + 1,
          payloadSha256,
          remoteKey: input.remoteKey,
          errorMessage: null,
        })
        .where(eq(integrationDeliveryLogs.id, deliveryId))
        .returning();
      return rows[0]!;
    },
  );
  try {
    const put = await input.adapter.putObject({
      remoteKey: input.remoteKey,
      body: input.body,
      contentType: input.contentType,
      sha256: payloadSha256,
    });
    const head = await input.adapter.headObject(put.remoteKey);
    const verified =
      head.exists && head.sha256 === payloadSha256 && head.size === input.body.length;
    if (!verified) {
      throw new Error(
        `歸檔驗真失敗（預期 SHA-256 ${payloadSha256}、${input.body.length} bytes；遠端 ${head.sha256 ?? '無'}、${head.size ?? '無'} bytes）`,
      );
    }
    let purged = false;
    let purgeError: string | null = null;
    if (input.endpoint.purgeAfterArchive && input.tempKey && input.purgeTemp) {
      validateIntegrationTempKey(input.orgId, input.tempKey);
      try {
        await input.purgeTemp({
          orgId: input.orgId,
          endpointId: input.endpoint.id,
          deliveryId,
          remoteKey: put.remoteKey,
          tempKey: input.tempKey,
        });
        purged = true;
      } catch (error) {
        purgeError = `歸檔成功但暫存清理失敗：${String(error).slice(0, 200)}`;
      }
    }
    const updated = await withTenantContext(
      input.db,
      { orgId: input.orgId, userId: input.userId },
      async (tx) =>
        tx
          .update(integrationDeliveryLogs)
          .set({
            status: purged ? 'purged' : 'delivered',
            remoteKey: put.remoteKey,
            payloadSha256,
            purgedAt: purged ? new Date() : null,
            errorMessage: purgeError,
          })
          .where(eq(integrationDeliveryLogs.id, deliveryId))
          .returning(),
    );
    return toArchiveResponse(updated[0] ?? created);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failed = await withTenantContext(
      input.db,
      { orgId: input.orgId, userId: input.userId },
      async (tx) =>
        tx
          .update(integrationDeliveryLogs)
          .set({ status: 'failed', errorMessage: message.slice(0, 500) })
          .where(eq(integrationDeliveryLogs.id, deliveryId))
          .returning(),
    );
    return toArchiveResponse(failed[0] ?? created);
  }
}

function toArchiveResponse(row: IntegrationDeliveryLogRow): ByosArchiveResponse {
  return {
    deliveryId: row.id,
    status: row.status,
    remoteKey: row.remoteKey,
    payloadSha256: row.payloadSha256,
    purged: row.status === 'purged',
    attemptCount: row.attemptCount,
    errorMessage: row.errorMessage,
  };
}

export async function listDeliveryLogs(
  db: Database,
  input: { orgId: string; userId: string; endpointId?: string },
): Promise<IntegrationDeliveryLog[]> {
  return withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
    const rows = await tx
      .select()
      .from(integrationDeliveryLogs)
      .where(
        input.endpointId
          ? and(
              eq(integrationDeliveryLogs.orgId, input.orgId),
              eq(integrationDeliveryLogs.endpointId, input.endpointId),
            )
          : eq(integrationDeliveryLogs.orgId, input.orgId),
      )
      .orderBy(desc(integrationDeliveryLogs.createdAt))
      .limit(100);
    return rows.map(toDeliveryLogDto);
  });
}
