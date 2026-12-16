import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Queue } from 'bullmq';
import { MEDIA_QUEUE } from './constants.js';

export interface MediaService {
  putObject(input: {
    key: string;
    body: Buffer;
    mimeType: string;
  }): Promise<void>;
  createUpload(input: {
    orgId: string;
    sessionId: string;
    assetId: string;
    mimeType: string;
  }): Promise<{ key: string; uploadUrl: string; expiresInSeconds: number }>;
  createCommunityUpload?(input: {
    orgId: string;
    groupId: string;
    attachmentId: string;
    mimeType: string;
  }): Promise<{ key: string; uploadUrl: string; expiresInSeconds: number }>;
  createAssignmentUpload?(input: {
    orgId: string;
    distributionId: string;
    versionId: string;
    mimeType: string;
  }): Promise<{ key: string; uploadUrl: string; expiresInSeconds: number }>;
  createAssignmentAttachmentUpload?(input: {
    orgId: string;
    attachmentId: string;
    mimeType: string;
  }): Promise<{ key: string; uploadUrl: string; expiresInSeconds: number }>;
  createLearningBlockUpload?(input: {
    orgId: string;
    scope: string;
    itemId: string;
    mimeType: string;
  }): Promise<{ key: string; uploadUrl: string; expiresInSeconds: number }>;
  createDownload(key: string, downloadFileName?: string): Promise<string>;
  putTempObject(input: { key: string; body: Buffer }): Promise<void>;
  getTempObject(key: string): Promise<Buffer>;
  deleteTempObjects(prefix: string): Promise<void>;
  listTempKeys(prefix: string): Promise<string[]>;
  enqueue(input: {
    orgId: string;
    assetId: string;
    action?: 'process' | 'delete';
  }): Promise<void>;
  close(): Promise<void>;
}

export function createMediaService(input: {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  redisUrl: string;
}): MediaService {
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
  const queue = new Queue(MEDIA_QUEUE, { connection: { url: input.redisUrl } });

  return {
    async putObject({ key, body, mimeType }) {
      await client.send(
        new PutObjectCommand({ Bucket: input.bucket, Key: key, Body: body, ContentType: mimeType }),
      );
    },
    async createUpload({ orgId, sessionId, assetId, mimeType }) {
      const key = `quarantine/${orgId}/${sessionId}/${assetId}`;
      const expiresInSeconds = 300;
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          ContentType: mimeType,
        }),
        { expiresIn: expiresInSeconds },
      );
      return { key, uploadUrl, expiresInSeconds };
    },
    async createCommunityUpload({ orgId, groupId, attachmentId, mimeType }) {
      const key = `quarantine/community/${orgId}/${groupId}/${attachmentId}`;
      const expiresInSeconds = 300;
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          ContentType: mimeType,
        }),
        { expiresIn: expiresInSeconds },
      );
      return { key, uploadUrl, expiresInSeconds };
    },
    async createAssignmentUpload({ orgId, distributionId, versionId, mimeType }) {
      const key = `quarantine/assignments/${orgId}/${distributionId}/${versionId}`;
      const expiresInSeconds = 300;
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          ContentType: mimeType,
        }),
        { expiresIn: expiresInSeconds },
      );
      return { key, uploadUrl, expiresInSeconds };
    },
    async createAssignmentAttachmentUpload({ orgId, attachmentId, mimeType }) {
      const key = `quarantine/assignments/attachments/${orgId}/${attachmentId}`;
      const expiresInSeconds = 300;
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          ContentType: mimeType,
        }),
        { expiresIn: expiresInSeconds },
      );
      return { key, uploadUrl, expiresInSeconds };
    },
    async createLearningBlockUpload({ orgId, scope, itemId, mimeType }) {
      const key = `quarantine/learning-blocks/${orgId}/${scope}/${itemId}`;
      const expiresInSeconds = 300;
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          ContentType: mimeType,
        }),
        { expiresIn: expiresInSeconds },
      );
      return { key, uploadUrl, expiresInSeconds };
    },
    async createDownload(key, downloadFileName) {
      const safeName = downloadFileName
        ? downloadFileName.replace(/["\\\r\n]/g, '_')
        : undefined;
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: input.bucket,
          Key: key,
          ...(safeName
            ? { ResponseContentDisposition: `attachment; filename="${safeName}"` }
            : {}),
        }),
        { expiresIn: 300 },
      );
    },
    async putTempObject({ key, body }) {
      await client.send(
        new PutObjectCommand({
          Bucket: input.bucket,
          Key: key,
          Body: body,
          ContentType: 'application/octet-stream',
        }),
      );
    },
    async getTempObject(key) {
      const result = await client.send(
        new GetObjectCommand({ Bucket: input.bucket, Key: key }),
      );
      const bytes = await result.Body?.transformToByteArray();
      return Buffer.from(bytes ?? []);
    },
    async deleteTempObjects(prefix) {
      const listed = await client.send(
        new ListObjectsV2Command({ Bucket: input.bucket, Prefix: prefix }),
      );
      const keys = (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((key): key is string => Boolean(key));
      if (keys.length === 0) return;
      await client.send(
        new DeleteObjectsCommand({
          Bucket: input.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })) },
        }),
      );
    },
    async listTempKeys(prefix) {
      const listed = await client.send(
        new ListObjectsV2Command({ Bucket: input.bucket, Prefix: prefix }),
      );
      return (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((key): key is string => Boolean(key));
    },
    async enqueue({ orgId, assetId, action = 'process' }) {
      await queue.add(
        action,
        { orgId, assetId, action },
        { removeOnComplete: true },
      );
    },
    async close() {
      await queue.close();
    },
  };
}
