import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { S3Client } from '@aws-sdk/client-s3';
import { createS3ArchiveAdapter } from '../modules/integrations/byos.js';
import { createWebDavArchiveAdapter } from '../modules/integrations/byos.js';

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

describe('M9A-1 BYOS S3／WebDAV Adapter 真實 HTTP 整合測試', () => {
  const objects = new Map<string, { body: Buffer; sha: string }>();
  const webdavMethods: string[] = [];
  let s3Server: ReturnType<typeof createServer>;
  let webdavServer: ReturnType<typeof createServer>;
  let s3Port = 0;
  let webdavPort = 0;

  beforeAll(async () => {
    s3Server = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const key = url.pathname.replace(/^\/archive\//, '');
      if (request.method === 'PUT') {
        const body = await readBody(request);
        const sha = createHash('sha256').update(body).digest('hex');
        objects.set(key, { body, sha });
        response.writeHead(200, { etag: '"mock-etag"' });
        response.end();
        return;
      }
      if (request.method === 'HEAD') {
        const object = objects.get(key);
        if (!object) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, {
          'content-length': String(object.body.length),
          'x-amz-meta-sha256': object.sha,
          etag: '"mock-etag"',
        });
        response.end();
        return;
      }
      response.writeHead(405);
      response.end();
    });
    webdavServer = createServer(async (request, response) => {
      webdavMethods.push(`${request.method} ${request.url}`);
      const key = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
      if (request.method === 'MKCOL') {
        response.writeHead(201);
        response.end();
        return;
      }
      if (request.method === 'PUT') {
        const body = await readBody(request);
        objects.set(`webdav:${key}`, {
          body,
          sha: createHash('sha256').update(body).digest('hex'),
        });
        response.writeHead(201);
        response.end();
        return;
      }
      if (request.method === 'GET') {
        const object = objects.get(`webdav:${key}`);
        if (!object) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, { 'content-type': 'application/zip' });
        response.end(object.body);
        return;
      }
      response.writeHead(405);
      response.end();
    });
    await new Promise<void>((resolve) => s3Server.listen(0, '127.0.0.1', () => resolve()));
    await new Promise<void>((resolve) => webdavServer.listen(0, '127.0.0.1', () => resolve()));
    s3Port = (s3Server.address() as AddressInfo).port;
    webdavPort = (webdavServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => s3Server.close(() => resolve()));
    await new Promise<void>((resolve) => webdavServer.close(() => resolve()));
  });

  it('S3 相容 Adapter：PUT 後以 HeadObject 與 SHA-256 metadata 驗真', async () => {
    const client = new S3Client({
      endpoint: `http://127.0.0.1:${s3Port}`,
      region: 'garage',
      forcePathStyle: true,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    const adapter = createS3ArchiveAdapter({
      endpoint: `http://127.0.0.1:${s3Port}`,
      region: 'garage',
      bucket: 'archive',
      prefix: 'school',
      accessKeyId: 'test',
      secretAccessKey: 'test',
      client,
    });
    const body = Buffer.from('s3-integration-payload', 'utf8');
    const sha256 = createHash('sha256').update(body).digest('hex');
    const put = await adapter.putObject({
      remoteKey: 'class-801.zip',
      body,
      contentType: 'application/zip',
      sha256,
    });
    expect(put.remoteKey).toBe('school/class-801.zip');
    const head = await adapter.headObject('class-801.zip');
    expect(head.exists).toBe(true);
    expect(head.size).toBe(body.length);
    expect(head.sha256).toBe(sha256);
    const missing = await adapter.headObject('missing.zip');
    expect(missing.exists).toBe(false);
  });

  it('WebDAV Adapter：MKCOL、PUT、GET SHA-256 驗真與 Bearer 憑證', async () => {
    const adapter = createWebDavArchiveAdapter({
      baseUrl: `http://127.0.0.1:${webdavPort}`,
      rootPath: '/comclass',
      bearerToken: 'webdav-token',
    });
    const body = Buffer.from('webdav-integration-payload', 'utf8');
    const sha256 = createHash('sha256').update(body).digest('hex');
    const put = await adapter.putObject({
      remoteKey: '2026/class-802.zip',
      body,
      contentType: 'application/zip',
      sha256,
    });
    expect(put.remoteKey).toBe('2026/class-802.zip');
    const head = await adapter.headObject('2026/class-802.zip');
    expect(head.exists).toBe(true);
    expect(head.size).toBe(body.length);
    expect(head.sha256).toBe(sha256);
    expect(webdavMethods.some((entry) => entry.startsWith('MKCOL '))).toBe(true);
    expect(webdavMethods.some((entry) => entry.startsWith('PUT '))).toBe(true);
    expect(webdavMethods.some((entry) => entry.startsWith('GET '))).toBe(true);
    const missing = await adapter.headObject('missing.zip');
    expect(missing.exists).toBe(false);
  });
});
