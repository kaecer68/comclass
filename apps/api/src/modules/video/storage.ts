import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export interface VideoObject {
  body: Uint8Array;
  contentType: string | null;
}

export interface VideoStore {
  getObject(key: string): Promise<VideoObject | null>;
  putObject(input: { key: string; body: Uint8Array; contentType: string }): Promise<void>;
  listKeys(prefix: string): Promise<Array<{ key: string; sizeBytes: number }>>;
  deleteObject(key: string): Promise<void>;
}

export function createS3VideoStore(input: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}): VideoStore {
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
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: input.bucket, Key: key }),
        );
        const body = await result.Body?.transformToByteArray();
        if (!body) return null;
        return { body, contentType: result.ContentType ?? null };
      } catch (error) {
        if ((error as { name?: string }).name === 'NoSuchKey') return null;
        throw error;
      }
    },
    async putObject({ key, body, contentType }) {
      await client.send(
        new PutObjectCommand({ Bucket: input.bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async listKeys(prefix) {
      const keys: Array<{ key: string; sizeBytes: number }> = [];
      let continuationToken: string | undefined;
      do {
        const result = await client.send(
          new ListObjectsV2Command({
            Bucket: input.bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          }),
        );
        for (const item of result.Contents ?? []) {
          if (item.Key) keys.push({ key: item.Key, sizeBytes: item.Size ?? 0 });
        }
        continuationToken = result.IsTruncated ? result.NextContinuationToken : undefined;
      } while (continuationToken);
      return keys;
    },
    async deleteObject(key) {
      await client.send(new DeleteObjectCommand({ Bucket: input.bucket, Key: key }));
    },
  };
}
