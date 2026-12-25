import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createDb,
  integrationEndpoints,
  organizations,
  users,
  withTenantContext,
} from '@comclass/db';
import {
  createGoogleDriveArchiveAdapter,
  createOneDriveArchiveAdapter,
} from '../modules/integrations/cloud-drive.js';
import { archiveToByos } from '../modules/integrations/service.js';

function readBody(request: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

describe('M9A-2 Google Drive／OneDrive BYOS Adapter 與失敗保留', () => {
  const driveFiles = new Map<string, { name: string; size: number; sha256: string }>();
  const oneDriveFiles = new Map<string, { size: number; sha256: string }>();
  let driveServer: ReturnType<typeof createServer>;
  let oneDriveServer: ReturnType<typeof createServer>;
  let drivePort = 0;
  let oneDrivePort = 0;
  let driveFail = false;

  beforeAll(async () => {
    driveServer = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (request.method === 'POST' && url.pathname === '/upload/drive/v3/files') {
        if (driveFail) {
          response.writeHead(500);
          response.end();
          return;
        }
        const body = await readBody(request);
        const contentType = request.headers['content-type'] ?? '';
        const boundary = /boundary=([^;]+)/.exec(contentType)?.[1];
        if (!boundary) {
          response.writeHead(400);
          response.end();
          return;
        }
        const text = body.toString('latin1');
        const metadataStart = text.indexOf('{');
        const metadataEnd = text.indexOf(`\r\n--${boundary}`, metadataStart);
        const metadata = JSON.parse(text.slice(metadataStart, metadataEnd)) as {
          name: string;
          appProperties?: Record<string, string>;
        };
        const fileStart = text.indexOf('\r\n\r\n', metadataEnd) + 4;
        const fileEnd = text.lastIndexOf(`\r\n--${boundary}--`);
        const fileBytes = body.subarray(fileStart, fileEnd);
        const id = `drive-${randomUUID()}`;
        const sha256 = createHash('sha256').update(fileBytes).digest('hex');
        driveFiles.set(id, { name: metadata.name, size: fileBytes.length, sha256 });
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            id,
            name: metadata.name,
            size: String(fileBytes.length),
            appProperties: metadata.appProperties ?? { sha256 },
          }),
        );
        return;
      }
      const getMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (request.method === 'GET' && getMatch) {
        const id = decodeURIComponent(getMatch[1]!);
        const file = driveFiles.get(id);
        if (!file) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            id,
            name: file.name,
            size: String(file.size),
            appProperties: { sha256: file.sha256 },
          }),
        );
        return;
      }
      response.writeHead(404);
      response.end();
    });
    oneDriveServer = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const prefix = '/v1.0/me/drive/root:/';
      if (!url.pathname.startsWith(prefix)) {
        response.writeHead(404);
        response.end();
        return;
      }
      const rest = decodeURIComponent(url.pathname.slice(prefix.length));
      if (request.method === 'PUT' && rest.endsWith(':/content')) {
        const path = rest.slice(0, -':/content'.length);
        const body = await readBody(request);
        oneDriveFiles.set(path, {
          size: body.length,
          sha256: createHash('sha256').update(body).digest('hex'),
        });
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ id: `od-${path}`, name: path, size: body.length }));
        return;
      }
      if (request.method === 'GET') {
        const path = rest.replace(/^\//, '');
        const file = oneDriveFiles.get(path);
        if (!file) {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            id: `od-${path}`,
            name: path,
            size: file.size,
            file: { hashes: { sha256: file.sha256 } },
          }),
        );
        return;
      }
      response.writeHead(405);
      response.end();
    });
    await new Promise<void>((resolve) => driveServer.listen(0, '127.0.0.1', () => resolve()));
    await new Promise<void>((resolve) => oneDriveServer.listen(0, '127.0.0.1', () => resolve()));
    drivePort = (driveServer.address() as AddressInfo).port;
    oneDrivePort = (oneDriveServer.address() as AddressInfo).port;
  });

  afterAll(async () => {
    driveServer.closeAllConnections();
    oneDriveServer.closeAllConnections();
    await new Promise<void>((resolve) => driveServer.close(() => resolve()));
    await new Promise<void>((resolve) => oneDriveServer.close(() => resolve()));
  });

  it('Google Drive multipart upload 與 files.get metadata 檢核', async () => {
    const adapter = createGoogleDriveArchiveAdapter({
      apiBaseUrl: `http://127.0.0.1:${drivePort}`,
      folderId: 'folder-1',
      accessToken: 'drive-token',
    });
    const body = Buffer.from('google-drive-payload', 'utf8');
    const sha256 = createHash('sha256').update(body).digest('hex');
    const put = await adapter.putObject({
      remoteKey: 'archive/class-1.zip',
      body,
      contentType: 'application/zip',
      sha256,
    });
    const head = await adapter.headObject(put.remoteKey);
    expect(head.exists).toBe(true);
    expect(head.size).toBe(body.length);
    expect(head.sha256).toBe(sha256);
  });

  it('OneDrive PUT upload 與 metadata 檢核', async () => {
    const adapter = createOneDriveArchiveAdapter({
      apiBaseUrl: `http://127.0.0.1:${oneDrivePort}/v1.0`,
      accessToken: 'onedrive-token',
    });
    const body = Buffer.from('onedrive-payload', 'utf8');
    const sha256 = createHash('sha256').update(body).digest('hex');
    const put = await adapter.putObject({
      remoteKey: 'comclass/class-2.zip',
      body,
      contentType: 'application/zip',
      sha256,
    });
    const head = await adapter.headObject(put.remoteKey);
    expect(head.exists).toBe(true);
    expect(head.size).toBe(body.length);
    expect(head.sha256).toBe(sha256);
  });

  it('雲端 BYOS 歸檔失敗時不觸發暫存清理；成功才清理', async () => {
    const { db, pool } = createDb(
      process.env.TEST_DATABASE_URL ??
        'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
    );
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    try {
      const orgRows = await db
        .insert(organizations)
        .values({ slug: `m9a2-cloud-${stamp}`, name: '雲端 BYOS 測試', plan: 'free_edu', settingsJson: {} })
        .returning({ id: organizations.id });
      const orgId = orgRows[0]!.id;
      const userId = randomUUID();
      await withTenantContext(db, { orgId, userId: null }, (tx) =>
        tx.insert(users).values({
          id: userId,
          orgId,
          email: `m9a2-cloud-${stamp}@edu.tw`,
          displayName: '雲端管理員',
          role: 'org_admin',
        }),
      );
      const endpointRows = await withTenantContext(db, { orgId, userId }, (tx) =>
        tx
          .insert(integrationEndpoints)
          .values({
            orgId,
            kind: 'byos_google_drive',
            name: 'Google Drive',
            configJson: { apiBaseUrl: `http://127.0.0.1:${drivePort}`, folderId: 'folder-1' },
            enabled: true,
            purgeAfterArchive: true,
            createdBy: userId,
          })
          .returning(),
      );
      const adapter = createGoogleDriveArchiveAdapter({
        apiBaseUrl: `http://127.0.0.1:${drivePort}`,
        folderId: 'folder-1',
        accessToken: 'drive-token',
      });
      const purgeSpy = vi.fn(async () => undefined);
      const body = Buffer.from('cloud-archive', 'utf8');
      const tempKey = `integrations/${orgId}/tmp/class.zip`;
      driveFail = true;
      const failed = await archiveToByos({
        db,
        orgId,
        userId,
        endpoint: endpointRows[0]!,
        body,
        remoteKey: 'class-fail.zip',
        contentType: 'application/zip',
        idempotencyKey: 'cloud-fail-key',
        tempKey,
        adapter,
        purgeTemp: purgeSpy,
      });
      expect(failed.status).toBe('failed');
      expect(purgeSpy).not.toHaveBeenCalled();
      driveFail = false;
      const success = await archiveToByos({
        db,
        orgId,
        userId,
        endpoint: endpointRows[0]!,
        body,
        remoteKey: 'class-success.zip',
        contentType: 'application/zip',
        idempotencyKey: 'cloud-success-key',
        tempKey,
        adapter,
        purgeTemp: purgeSpy,
      });
      expect(success.status).toBe('purged');
      expect(purgeSpy).toHaveBeenCalledTimes(1);
    } finally {
      await pool.end();
    }
  });
});
