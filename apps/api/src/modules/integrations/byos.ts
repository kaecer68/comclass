import { createHash } from 'node:crypto';
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export interface ByosPutInput {
  remoteKey: string;
  body: Buffer;
  contentType: string;
  sha256: string;
}

export interface ByosHeadResult {
  exists: boolean;
  size?: number;
  sha256?: string | null;
}

export interface ByosArchiveAdapter {
  readonly kind: 'byos_s3' | 'byos_webdav' | 'byos_google_drive' | 'byos_onedrive';
  putObject(input: ByosPutInput): Promise<{ remoteKey: string }>;
  headObject(remoteKey: string): Promise<ByosHeadResult>;
}

export interface S3AdapterConfig {
  endpoint: string;
  region?: string;
  bucket: string;
  prefix?: string;
  forcePathStyle?: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  client?: S3Client;
}

function joinKey(prefix: string | undefined, key: string): string {
  const cleanKey = key.replace(/^\/+/, '');
  if (!prefix) return cleanKey;
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
  if (!cleanPrefix) return cleanKey;
  if (cleanKey === cleanPrefix || cleanKey.startsWith(`${cleanPrefix}/`)) return cleanKey;
  return `${cleanPrefix}/${cleanKey}`;
}

export function createS3ArchiveAdapter(config: S3AdapterConfig): ByosArchiveAdapter {
  if (!config.endpoint || !config.bucket) {
    throw new Error('S3 歸檔端點缺少 endpoint 或 bucket');
  }
  const client =
    config.client ??
    new S3Client({
      endpoint: config.endpoint,
      region: config.region ?? 'garage',
      forcePathStyle: config.forcePathStyle ?? true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  return {
    kind: 'byos_s3',
    async putObject(input) {
      const key = joinKey(config.prefix, input.remoteKey);
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: input.body,
          ContentType: input.contentType,
          ContentLength: input.body.length,
          Metadata: { sha256: input.sha256 },
        }),
      );
      return { remoteKey: key };
    },
    async headObject(remoteKey) {
      const key = joinKey(config.prefix, remoteKey);
      try {
        const head = await client.send(
          new HeadObjectCommand({ Bucket: config.bucket, Key: key }),
        );
        return {
          exists: true,
          size: head.ContentLength ?? undefined,
          sha256: head.Metadata?.sha256 ?? null,
        };
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata
          ?.httpStatusCode;
        if (status === 404 || (error as { name?: string } | null)?.name === 'NotFound') {
          return { exists: false };
        }
        throw error;
      }
    },
  };
}

export interface WebDavAdapterConfig {
  baseUrl: string;
  rootPath?: string;
  username?: string;
  password?: string;
  bearerToken?: string;
  fetchImpl?: typeof fetch;
}

function joinWebDavUrl(baseUrl: string, rootPath: string | undefined, remoteKey: string): string {
  const base = new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  const root = (rootPath ?? '').replace(/^\/+|\/+$/g, '');
  const key = remoteKey.replace(/^\/+/, '');
  const path = [root, key].filter(Boolean).join('/');
  return new URL(path, base).toString();
}

export function createWebDavArchiveAdapter(config: WebDavAdapterConfig): ByosArchiveAdapter {
  const fetchImpl = config.fetchImpl ?? fetch;
  const authHeaders = (): Record<string, string> => {
    if (config.bearerToken) return { authorization: `Bearer ${config.bearerToken}` };
    if (config.username || config.password) {
      const token = Buffer.from(`${config.username ?? ''}:${config.password ?? ''}`).toString('base64');
      return { authorization: `Basic ${token}` };
    }
    return {};
  };
  const urlFor = (remoteKey: string) =>
    joinWebDavUrl(config.baseUrl, config.rootPath, remoteKey);
  const ensureCollections = async (remoteKey: string) => {
    const url = new URL(urlFor(remoteKey));
    const base = new URL(config.baseUrl.endsWith('/') ? config.baseUrl : `${config.baseUrl}/`);
    const root = (config.rootPath ?? '').replace(/^\/+|\/+$/g, '');
    const segments = `${root}/${remoteKey}`.split('/').filter(Boolean).slice(0, -1);
    let current = base;
    for (const segment of segments) {
      current = new URL(`${current.toString().replace(/\/$/, '')}/${segment}`);
      const response = await fetchImpl(current.toString(), {
        method: 'MKCOL',
        headers: authHeaders(),
      });
      if (![200, 201, 204, 301, 405].includes(response.status)) {
        throw new Error(`WebDAV MKCOL 失敗（${response.status}）`);
      }
    }
    return url;
  };
  return {
    kind: 'byos_webdav',
    async putObject(input) {
      const url = await ensureCollections(input.remoteKey);
      const response = await fetchImpl(url.toString(), {
        method: 'PUT',
        headers: {
          ...authHeaders(),
          'content-type': input.contentType,
          'content-length': String(input.body.length),
          'x-checksum-sha256': input.sha256,
        },
        body: input.body,
      });
      if (!response.ok) {
        throw new Error(`WebDAV PUT 失敗（${response.status}）`);
      }
      return { remoteKey: input.remoteKey };
    },
    async headObject(remoteKey) {
      const response = await fetchImpl(urlFor(remoteKey), {
        method: 'GET',
        headers: authHeaders(),
      });
      if (response.status === 404) return { exists: false };
      if (!response.ok) throw new Error(`WebDAV GET 失敗（${response.status}）`);
      const bytes = Buffer.from(await response.arrayBuffer());
      return {
        exists: true,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      };
    },
  };
}
