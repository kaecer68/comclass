import { createHash, randomBytes } from 'node:crypto';
import type { ByosArchiveAdapter } from './byos.js';

export interface GoogleDriveAdapterConfig {
  apiBaseUrl?: string;
  folderId?: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
}

export function createGoogleDriveArchiveAdapter(config: GoogleDriveAdapterConfig): ByosArchiveAdapter {
  const base = (config.apiBaseUrl ?? 'https://www.googleapis.com').replace(/\/$/, '');
  const fetchImpl = config.fetchImpl ?? fetch;
  const auth = { authorization: `Bearer ${config.accessToken}` };
  return {
    kind: 'byos_google_drive',
    async putObject(input) {
      const boundary = `----comclass${randomBytes(8).toString('hex')}`;
      const metadata = JSON.stringify({
        name: input.remoteKey.split('/').pop() ?? input.remoteKey,
        parents: config.folderId ? [config.folderId] : [],
        appProperties: { sha256: input.sha256 },
      });
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${input.contentType}\r\n\r\n`,
        ),
        input.body,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const response = await fetchImpl(
        `${base}/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,appProperties`,
        {
          method: 'POST',
          headers: {
            ...auth,
            'content-type': `multipart/related; boundary=${boundary}`,
          },
          body,
          signal: AbortSignal.timeout(20_000),
        },
      );
      if (!response.ok) throw new Error(`Google Drive 上傳失敗（${response.status}）`);
      const json = (await response.json()) as { id?: string };
      if (!json.id) throw new Error('Google Drive 回應缺少檔案 id');
      return { remoteKey: json.id };
    },
    async headObject(remoteKey) {
      const response = await fetchImpl(
        `${base}/drive/v3/files/${encodeURIComponent(remoteKey)}?fields=id,name,size,appProperties`,
        { headers: auth, signal: AbortSignal.timeout(15_000) },
      );
      if (response.status === 404) return { exists: false };
      if (!response.ok) throw new Error(`Google Drive 檢核失敗（${response.status}）`);
      const json = (await response.json()) as {
        size?: string | number;
        appProperties?: Record<string, string>;
      };
      return {
        exists: true,
        size: json.size !== undefined ? Number(json.size) : undefined,
        sha256: json.appProperties?.sha256 ?? null,
      };
    },
  };
}

export interface OneDriveAdapterConfig {
  apiBaseUrl?: string;
  driveId?: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
}

function encodeDrivePath(remoteKey: string): string {
  return remoteKey
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function createOneDriveArchiveAdapter(config: OneDriveAdapterConfig): ByosArchiveAdapter {
  const base = (config.apiBaseUrl ?? 'https://graph.microsoft.com/v1.0').replace(/\/$/, '');
  const drivePart = config.driveId
    ? `/drives/${encodeURIComponent(config.driveId)}`
    : '/me/drive';
  const fetchImpl = config.fetchImpl ?? fetch;
  const auth = { authorization: `Bearer ${config.accessToken}` };
  return {
    kind: 'byos_onedrive',
    async putObject(input) {
      const path = encodeDrivePath(input.remoteKey);
      const response = await fetchImpl(`${base}${drivePart}/root:/${path}:/content`, {
        method: 'PUT',
        headers: { ...auth, 'content-type': input.contentType },
        body: input.body,
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`OneDrive 上傳失敗（${response.status}）`);
      return { remoteKey: input.remoteKey };
    },
    async headObject(remoteKey) {
      const path = encodeDrivePath(remoteKey);
      const response = await fetchImpl(
        `${base}${drivePart}/root:/${path}?$select=id,name,size,file`,
        { headers: auth, signal: AbortSignal.timeout(15_000) },
      );
      if (response.status === 404) return { exists: false };
      if (!response.ok) throw new Error(`OneDrive metadata 檢核失敗（${response.status}）`);
      const json = (await response.json()) as {
        size?: number;
        file?: { hashes?: { sha256?: string } };
      };
      let sha256 = json.file?.hashes?.sha256 ?? null;
      if (!sha256) {
        const contentResponse = await fetchImpl(`${base}${drivePart}/root:/${path}:/content`, {
          headers: auth,
          signal: AbortSignal.timeout(20_000),
        });
        if (!contentResponse.ok) throw new Error(`OneDrive 內容檢核失敗（${contentResponse.status}）`);
        const bytes = Buffer.from(await contentResponse.arrayBuffer());
        sha256 = createHash('sha256').update(bytes).digest('hex');
      }
      return { exists: true, size: json.size, sha256 };
    },
  };
}
