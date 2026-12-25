import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { and, eq, inArray, lte, ne } from 'drizzle-orm';
import {
  mediaAssets,
  organizations,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { processMediaBuffer } from './media.js';
import {
  createAllowAllScanner,
  type MediaScanner,
  type ScanResult,
} from './scanner.js';

export interface MediaObjectStore {
  getObject(key: string): Promise<Uint8Array>;
  putObject(input: {
    key: string;
    body: Uint8Array;
    contentType: string;
  }): Promise<void>;
  deleteObject(key: string): Promise<void>;
  listKeys(prefix: string): Promise<string[]>;
}

export function createS3MediaStore(input: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}): MediaObjectStore {
  const client = new S3Client({
    endpoint: input.endpoint,
    region: input.region,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: {
      accessKeyId: input.accessKeyId,
      secretAccessKey: input.secretAccessKey,
    },
  });

  return {
    async getObject(key) {
      const response = await client.send(
        new GetObjectCommand({ Bucket: input.bucket, Key: key }),
      );
      if (!response.Body) throw new Error('S3 物件不存在');
      return response.Body.transformToByteArray();
    },
    async putObject({ key, body, contentType }) {
      await client.send(
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async deleteObject(key) {
      await client.send(
        new DeleteObjectCommand({ Bucket: input.bucket, Key: key }),
      );
    },
    async listKeys(prefix) {
      const keys: string[] = [];
      let continuationToken: string | undefined;
      do {
        const response = await client.send(
          new ListObjectsV2Command({
            Bucket: input.bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          }),
        );
        for (const object of response.Contents ?? []) {
          if (object.Key) keys.push(object.Key);
        }
        continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
      } while (continuationToken);
      return keys;
    },
  };
}

export async function processMediaAsset(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; assetId: string },
  scanner: MediaScanner = createAllowAllScanner(),
  retentionDays = 30,
  requireReview = false,
): Promise<'ready' | 'quarantined'> {
  try {
    const asset = await withTenantContext(
      db,
      { orgId: input.orgId, userId: null },
      async (tx) => {
        const rows = await tx
          .select()
          .from(mediaAssets)
          .where(eq(mediaAssets.id, input.assetId));
        const row = rows[0];
        if (!row) throw new Error('找不到媒體資產');
        if (row.status === 'deleted') return null;
        const updated = await tx
          .update(mediaAssets)
          .set({ status: 'scanning', updatedAt: new Date() })
          .where(and(eq(mediaAssets.id, input.assetId), ne(mediaAssets.status, 'deleted')))
          .returning({ id: mediaAssets.id });
        return updated[0] ? row : null;
      },
    );
    if (!asset) return 'quarantined';

    const original = await store.getObject(asset.originalKey);
    const scan = await scanner.scan(Buffer.from(original));
    if (!scan.clean) {
      await markQuarantined(db, input.orgId, input.assetId, scan);
      return 'quarantined';
    }

    const processed = await processMediaBuffer(Buffer.from(original), asset.mimeType);
    const extension = extensionFor(processed.mimeType);
    const s3Key = `media/${input.orgId}/${input.assetId}.${extension}`;
    await store.putObject({
      key: s3Key,
      body: processed.buffer,
      contentType: processed.mimeType,
    });

    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(mediaAssets)
        .set({
          status: 'ready',
          s3Key,
          sizeBytes: processed.sizeBytes,
          exifStripped: processed.exifStripped,
          // 外景端 GPS 優先：Worker 無 EXIF 定位時不得洗白前端送來的粗略定位
          coarseGpsJson: processed.coarseGps ?? asset.coarseGpsJson,
          scanResult: scan.scanner,
          moderationStatus: requireReview ? 'pending' : 'approved',
          retentionPolicy: 'standard',
          expiresAt: new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000),
          updatedAt: new Date(),
        })
        .where(and(eq(mediaAssets.id, input.assetId), ne(mediaAssets.status, 'deleted')));
    });
    return 'ready';
  } catch (error) {
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(mediaAssets)
        .set({
          status: 'failed',
          scanResult: error instanceof Error ? error.message : 'unknown',
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          updatedAt: new Date(),
        })
        .where(and(eq(mediaAssets.id, input.assetId), ne(mediaAssets.status, 'deleted')));
    }).catch(() => undefined);
    throw error;
  }
}

async function markQuarantined(
  db: Database,
  orgId: string,
  assetId: string,
  scan: ScanResult,
): Promise<void> {
  await withTenantContext(db, { orgId, userId: null }, async (tx) => {
    await tx
      .update(mediaAssets)
      .set({
        status: 'quarantined',
        scanResult: scan.reason ?? scan.scanner,
        moderationStatus: 'pending',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        updatedAt: new Date(),
      })
      .where(and(eq(mediaAssets.id, assetId), ne(mediaAssets.status, 'deleted')));
  });
}

export async function deleteMediaAsset(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; assetId: string },
): Promise<void> {
  const asset = await withTenantContext(
    db,
    { orgId: input.orgId, userId: null },
    async (tx) => {
      const rows = await tx
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, input.assetId));
      return rows[0] ?? null;
    },
  );
  if (!asset) return;

  await Promise.allSettled([
    store.deleteObject(asset.originalKey),
    ...(asset.s3Key ? [store.deleteObject(asset.s3Key)] : []),
  ]);
  await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
    await tx
      .update(mediaAssets)
      .set({
        status: 'deleted',
        deletedAt: new Date(),
        s3Key: null,
        updatedAt: new Date(),
      })
      .where(eq(mediaAssets.id, input.assetId));
  });
}

export async function cleanupExpiredAssets(
  db: Database,
  store: MediaObjectStore,
  now = new Date(),
): Promise<number> {
  const orgRows = await db.select({ id: organizations.id }).from(organizations);
  let deleted = 0;
  for (const org of orgRows) {
    const expired = await withTenantContext(
      db,
      { orgId: org.id, userId: null },
      async (tx) =>
        tx
          .select({ id: mediaAssets.id })
          .from(mediaAssets)
          .where(
            and(
              inArray(mediaAssets.status, ['ready', 'quarantined', 'failed']),
              lte(mediaAssets.expiresAt, now),
            ),
          )
          .limit(100),
    );
    for (const asset of expired) {
      await deleteMediaAsset(db, store, { orgId: org.id, assetId: asset.id });
      deleted += 1;
    }
  }
  return deleted;
}

export async function cleanupOrphanObjects(
  db: Database,
  store: MediaObjectStore,
): Promise<number> {
  const orgRows = await db.select({ id: organizations.id }).from(organizations);
  let deleted = 0;
  for (const org of orgRows) {
    const keys = await Promise.all([
      store.listKeys(`media/${org.id}/`),
      store.listKeys(`quarantine/${org.id}/`),
    ]);
    const known = await withTenantContext(
      db,
      { orgId: org.id, userId: null },
      async (tx) => {
        const rows = await tx
          .select({
            originalKey: mediaAssets.originalKey,
            s3Key: mediaAssets.s3Key,
          })
          .from(mediaAssets)
          .where(ne(mediaAssets.status, 'deleted'));
        return new Set(
          rows.flatMap((row) => [row.originalKey, row.s3Key].filter(Boolean) as string[]),
        );
      },
    );
    for (const key of keys.flat()) {
      if (known.has(key)) continue;
      await store.deleteObject(key);
      deleted += 1;
    }
  }
  return deleted;
}

function extensionFor(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'video/mp4') return 'mp4';
  if (mimeType === 'video/webm') return 'webm';
  if (mimeType === 'video/quicktime') return 'mov';
  if (mimeType === 'audio/webm') return 'weba';
  if (mimeType === 'audio/mpeg') return 'mp3';
  if (mimeType === 'audio/mp4') return 'm4a';
  if (mimeType === 'audio/wav') return 'wav';
  if (mimeType === 'audio/x-m4a') return 'm4a';
  return 'jpg';
}
