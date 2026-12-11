import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { VideoObject, VideoStore } from '@comclass/api/src/modules/video/storage.js';

/**
 * 本地檔案系統版的 VideoStore。
 *
 * 這是 harness 專用的測試替身：生產走 Garage S3（createS3VideoStore），
 * 但 API 只依賴 VideoStore 介面，因此同一個 Fastify app 可直接接到本地目錄。
 * 不新增任何 API 端點，也不改產品行為。
 */
export interface FsVideoStore extends VideoStore {
  readonly rootDir: string;
}

function resolveKey(rootDir: string, key: string): string {
  const absolute = path.resolve(rootDir, key);
  const prefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  if (!absolute.startsWith(prefix)) {
    throw new Error(`非法的物件鍵：${key}`);
  }
  return absolute;
}

async function listFiles(rootDir: string, relative: string): Promise<string[]> {
  const absolute = resolveKey(rootDir, relative);
  let entries;
  try {
    entries = await readdir(absolute, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const keys: string[] = [];
  for (const entry of entries) {
    const child = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) keys.push(...(await listFiles(rootDir, child)));
    else if (entry.isFile()) keys.push(child);
  }
  return keys;
}

export function createFsVideoStore(rootDir: string): FsVideoStore {
  const absoluteRoot = path.resolve(rootDir);
  return {
    rootDir: absoluteRoot,
    async getObject(key): Promise<VideoObject | null> {
      const absolute = resolveKey(absoluteRoot, key);
      try {
        const body = await readFile(absolute);
        return { body, contentType: null };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
    },
    async putObject({ key, body }) {
      const absolute = resolveKey(absoluteRoot, key);
      await mkdir(path.dirname(absolute), { recursive: true });
      await writeFile(absolute, body);
    },
    async listKeys(prefix) {
      const keys = await listFiles(absoluteRoot, prefix);
      const rows: Array<{ key: string; sizeBytes: number }> = [];
      for (const key of keys) {
        const info = await stat(resolveKey(absoluteRoot, key));
        rows.push({ key, sizeBytes: info.size });
      }
      return rows.sort((a, b) => a.key.localeCompare(b.key));
    },
    async deleteObject(key) {
      await rm(resolveKey(absoluteRoot, key), { force: true });
    },
  };
}

/** worker 的 DeletionStore 只要求 deleteObject 與（可選）回傳字串鍵的 listKeys。 */
export function createDeletionStore(store: FsVideoStore) {
  return {
    async deleteObject(key: string): Promise<void> {
      await store.deleteObject(key);
    },
    async listKeys(prefix: string): Promise<string[]> {
      return (await store.listKeys(prefix)).map((row) => row.key);
    },
  };
}
