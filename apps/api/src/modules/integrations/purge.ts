import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface IntegrationTempPurgerConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  client?: S3Client;
}

export function createIntegrationTempPurger(config: IntegrationTempPurgerConfig) {
  const client =
    config.client ??
    new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  return {
    async purge(tempKey: string): Promise<void> {
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: tempKey }));
    },
  };
}
