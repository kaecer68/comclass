import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { eq } from 'drizzle-orm';
import { mediaAssets, withTenantContext, type Database } from '@comclass/db';
import { processImageBuffer } from './media.js';

export interface MediaObjectStore {
  getObject(key: string): Promise<Uint8Array>;
  putObject(input: {
    key: string;
    body: Uint8Array;
    contentType: string;
  }): Promise<void>;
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
  };
}

export async function processMediaAsset(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; assetId: string },
): Promise<void> {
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
        await tx
          .update(mediaAssets)
          .set({ status: 'processing', updatedAt: new Date() })
          .where(eq(mediaAssets.id, input.assetId));
        return row;
      },
    );

    const original = await store.getObject(asset.originalKey);
    const processed = await processImageBuffer(Buffer.from(original), asset.mimeType);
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
          coarseGpsJson: processed.coarseGps,
          updatedAt: new Date(),
        })
        .where(eq(mediaAssets.id, input.assetId));
    });
  } catch (error) {
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(mediaAssets)
        .set({ status: 'failed', updatedAt: new Date() })
        .where(eq(mediaAssets.id, input.assetId));
    }).catch(() => undefined);
    throw error;
  }
}

function extensionFor(mimeType: string): string {
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'jpg';
}
