import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface HubMediaStore {
  putObject(input: { key: string; body: Uint8Array; contentType: string }): Promise<void>;
  objectExists(key: string): Promise<boolean>;
}

export function createMemoryHubMediaStore(): HubMediaStore {
  const objects = new Map<string, Uint8Array>();
  return {
    async putObject({ key, body }) {
      objects.set(key, body);
    },
    async objectExists(key) {
      return objects.has(key);
    },
  };
}

export function createS3HubMediaStore(input: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}): HubMediaStore {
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
    async objectExists(key) {
      try {
        await client.send(new HeadObjectCommand({ Bucket: input.bucket, Key: key }));
        return true;
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
        if (status === 404) return false;
        const name = (error as { name?: string } | null)?.name;
        if (name === 'NotFound' || name === 'NoSuchKey') return false;
        throw error;
      }
    },
  };
}
