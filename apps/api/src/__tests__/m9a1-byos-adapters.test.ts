import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { S3Client } from '@aws-sdk/client-s3';
import { createS3ArchiveAdapter } from '../modules/integrations/byos.js';
import { createIntegrationTempPurger } from '../modules/integrations/purge.js';
import { archiveToByos } from '../modules/integrations/service.js';
import {
  createDb,
  integrationEndpoints,
  organizations,
  users,
  withTenantContext,
} from '@comclass/db';
import { randomUUID } from 'node:crypto';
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
  const deleted: string[] = [];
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
      if (request.method === 'DELETE') {
        deleted.push(key);
        objects.delete(key);
        response.writeHead(204);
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
    s3Server.closeAllConnections();
    webdavServer.closeAllConnections();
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


describe('M9A-1 BYOS prefix 與暫存清理整合', () => {
  it('archiveToByos 帶 config.prefix 時寫入與 headObject 皆為單次 prefix/remoteKey 且 delivered', async () => {
    const { db, pool } = createDb(
      process.env.TEST_DATABASE_URL ??
        'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
    );
    const store = new Map<string, { body: Buffer; sha: string }>();
    const server = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const key = url.pathname.replace(/^\/archive\//, '');
      if (request.method === 'PUT') {
        const body = await readBody(request);
        store.set(key, { body, sha: createHash('sha256').update(body).digest('hex') });
        response.writeHead(200, { etag: '"e"' });
        response.end();
        return;
      }
      if (request.method === 'HEAD') {
        const object = store.get(key);
        if (!object) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, {
          'content-length': String(object.body.length),
          'x-amz-meta-sha256': object.sha,
        });
        response.end();
        return;
      }
      response.writeHead(405);
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    try {
      const orgRows = await db
        .insert(organizations)
        .values({ slug: `m9a1-prefix-${stamp}`, name: 'Prefix 測試', plan: 'free_edu', settingsJson: {} })
        .returning({ id: organizations.id });
      const orgId = orgRows[0]!.id;
      const userId = randomUUID();
      await withTenantContext(db, { orgId, userId: null }, (tx) =>
        tx.insert(users).values({
          id: userId,
          orgId,
          email: `m9a1-prefix-${stamp}@edu.tw`,
          displayName: 'Prefix 管理員',
          role: 'org_admin',
        }),
      );
      const endpointRows = await withTenantContext(db, { orgId, userId }, (tx) =>
        tx
          .insert(integrationEndpoints)
          .values({
            orgId,
            kind: 'byos_s3',
            name: 'Prefix NAS',
            configJson: {
              endpoint: `http://127.0.0.1:${port}`,
              bucket: 'archive',
              prefix: 'school',
              region: 'garage',
            },
            enabled: true,
            purgeAfterArchive: false,
            createdBy: userId,
          })
          .returning(),
      );
      const adapter = createS3ArchiveAdapter({
        endpoint: `http://127.0.0.1:${port}`,
        region: 'garage',
        bucket: 'archive',
        prefix: 'school',
        accessKeyId: 'test',
        secretAccessKey: 'test',
      });
      const body = Buffer.from('prefix-archive-payload', 'utf8');
      const result = await archiveToByos({
        db,
        orgId,
        userId,
        endpoint: endpointRows[0]!,
        body,
        remoteKey: 'class-901.zip',
        contentType: 'application/zip',
        idempotencyKey: 'prefix-archive-key',
        adapter,
      });
      expect(result.status).toBe('delivered');
      expect(result.remoteKey).toBe('school/class-901.zip');
      expect(store.has('school/class-901.zip')).toBe(true);
      expect(store.has('school/school/class-901.zip')).toBe(false);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
    }
  });

  it('createIntegrationTempPurger 呼叫 S3 DeleteObject 刪除指定暫存鍵', async () => {
    const deleted: string[] = [];
    const server = createServer((request, response) => {
      if (request.method === 'DELETE') {
        deleted.push(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(405);
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    try {
      const purger = createIntegrationTempPurger({
        endpoint: `http://127.0.0.1:${port}`,
        region: 'garage',
        bucket: 'comclass',
        accessKeyId: 'test',
        secretAccessKey: 'test',
      });
      await purger.purge('integrations/org-1/tmp/archive.zip');
      expect(deleted).toEqual(['/comclass/integrations/org-1/tmp/archive.zip']);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
