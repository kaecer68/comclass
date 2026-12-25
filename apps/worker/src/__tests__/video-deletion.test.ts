import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { access, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createDb,
  lessons,
  organizations,
  sessions,
  users,
  videoDeletionAssets,
  videoRecordings,
  withTenantContext,
} from '@comclass/db';
import { deletionRetryDelayMs, processPendingDeletionAssets } from '../video-deletion.js';

const ORG_ID = '0193f900-0000-7000-8000-000000000001';
const USER_ID = '0193f900-0000-7000-8000-000000000002';
const LESSON_ID = '0193f900-0000-7000-8000-000000000003';
const SESSION_ID = '0193f900-0000-7000-8000-000000000004';
const RECORDING_ID = '0193f900-0000-7000-8000-000000000005';
const ASSET_OK = '0193f900-0000-7000-8000-000000000006';
const ASSET_FAIL = '0193f900-0000-7000-8000-000000000007';
const ZERO_RECORDING_ID = '0193f900-0000-7000-8000-000000000008';
const READY_CAPTIONED_ID = '0193f900-0000-7000-8000-000000000009';
const READY_PENDING_ID = '0193f900-0000-7000-8000-000000000010';
const EXPIRED_ID = '0193f900-0000-7000-8000-000000000011';

describe('video deletion queue', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  let shouldFail = true;
  let localRoot = '';
  const deleted: string[] = [];

  beforeAll(async () => {
    await db
      .insert(organizations)
      .values({
        id: ORG_ID,
        slug: 'video-deletion-org',
        name: 'Video Deletion',
        plan: 'free_edu',
      })
      .onConflictDoNothing();
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.delete(videoRecordings).where(eq(videoRecordings.sessionId, SESSION_ID));
      await tx.delete(sessions).where(eq(sessions.id, SESSION_ID));
      await tx.delete(lessons).where(eq(lessons.id, LESSON_ID));
      await tx.delete(users).where(eq(users.id, USER_ID));
      await tx.insert(users).values({
        id: USER_ID,
        orgId: ORG_ID,
        email: 'deletion-teacher@edu.tw',
        displayName: '刪除老師',
        role: 'teacher',
      });
      await tx.insert(lessons).values({
        id: LESSON_ID,
        orgId: ORG_ID,
        authorId: USER_ID,
        title: '刪除測試',
        subject: '資訊',
        gradeBand: '高中',
        astJson: { schemaVersion: 1, blocks: [] },
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
      });
      await tx.insert(sessions).values({
        id: SESSION_ID,
        orgId: ORG_ID,
        lessonId: LESSON_ID,
        lessonSnapshotJson: { schemaVersion: 1, blocks: [] },
        leadTeacherId: USER_ID,
        status: 'ended',
        joinCode: 'DEL001',
        pairingCode: 'DEL002',
        pairingExpiresAt: new Date(Date.now() + 60_000),
      });
      await tx.insert(videoRecordings).values({
        id: RECORDING_ID,
        orgId: ORG_ID,
        sessionId: SESSION_ID,
        createdBy: USER_ID,
        title: '待刪除錄影',
        status: 'withdrawn',
        withdrawnAt: new Date(),
        hlsPrefix: 'recordings/test/hls/',
      });
      await tx.insert(videoDeletionAssets).values([
        {
          id: ASSET_OK,
          orgId: ORG_ID,
          recordingId: RECORDING_ID,
          objectKey: 'recordings/test/hls/ok.ts',
          kind: 'hls',
        },
        {
          id: ASSET_FAIL,
          orgId: ORG_ID,
          recordingId: RECORDING_ID,
          objectKey: 'recordings/test/hls/fail.ts',
          kind: 'hls',
        },
      ]);
    });
  });

  afterAll(async () => {
    if (localRoot) await rm(localRoot, { recursive: true, force: true });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await pool.end();
  });

  it('重試失敗資產，全部刪除後才標 deleted', async () => {
    const store = {
      async deleteObject(key: string) {
        if (shouldFail && key.includes('fail')) throw new Error('S3 暫時失敗');
        deleted.push(key);
      },
    };
    const first = await processPendingDeletionAssets({ db, store });
    expect(first.failed).toBeGreaterThanOrEqual(1);
    expect(first.deleted).toBeGreaterThanOrEqual(1);
    let recording = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx.select().from(videoRecordings).where(eq(videoRecordings.id, RECORDING_ID)),
    );
    expect(recording[0]?.status).toBe('withdrawn');

    shouldFail = false;
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx
        .update(videoDeletionAssets)
        .set({ nextAttemptAt: new Date(Date.now() - 1000) })
        .where(eq(videoDeletionAssets.id, ASSET_FAIL));
    });
    const second = await processPendingDeletionAssets({ db, store });
    expect(second.deleted).toBeGreaterThanOrEqual(1);
    recording = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx.select().from(videoRecordings).where(eq(videoRecordings.id, RECORDING_ID)),
    );
    expect(recording[0]?.status).toBe('deleted');
    const assets = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx.select().from(videoDeletionAssets).where(eq(videoDeletionAssets.recordingId, RECORDING_ID)),
    );
    expect(assets.every((asset) => asset.status === 'deleted')).toBe(true);
    expect(deleted).toEqual(
      expect.arrayContaining(['recordings/test/hls/ok.ts', 'recordings/test/hls/fail.ts']),
    );
  });

  it('24 小時 SLA：首次失敗維持 withdrawn，退避後重試成功才標 deleted', async () => {
    const recordingId = randomUUID();
    const okAsset = randomUUID();
    const failAsset = randomUUID();
    const preDeletedAsset = randomUUID();
    const okKey = 'recordings/sla/hls/ok.ts';
    const failKey = 'recordings/sla/hls/fail.ts';
    const preDeletedKey = 'recordings/sla/hls/already.ts';
    const preDeletedAt = new Date('2026-12-01T00:00:00.000Z');
    const withdrawnAt = new Date(Date.now() - 60_000);
    const deletionDueAt = new Date(withdrawnAt.getTime() + 24 * 60 * 60 * 1000);
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(videoRecordings).values({
        id: recordingId,
        orgId: ORG_ID,
        sessionId: SESSION_ID,
        createdBy: USER_ID,
        title: 'SLA 退避',
        status: 'withdrawn',
        withdrawnAt,
        hlsPrefix: `recordings/${recordingId}/hls/`,
        deleteReceiptJson: {
          queuedAt: withdrawnAt.toISOString(),
          deletionDueAt: deletionDueAt.toISOString(),
          assets: [],
        },
      });
      await tx.insert(videoDeletionAssets).values([
        {
          id: okAsset,
          orgId: ORG_ID,
          recordingId,
          objectKey: okKey,
          kind: 'hls',
        },
        {
          id: failAsset,
          orgId: ORG_ID,
          recordingId,
          objectKey: failKey,
          kind: 'hls',
        },
        {
          id: preDeletedAsset,
          orgId: ORG_ID,
          recordingId,
          objectKey: preDeletedKey,
          kind: 'hls',
          status: 'deleted',
          attempts: 2,
          deletedAt: preDeletedAt,
        },
      ]);
    });

    const calls: string[] = [];
    let failing = true;
    const store = {
      async deleteObject(key: string) {
        calls.push(key);
        if (failing && key === failKey) throw new Error('S3 timeout');
      },
    };
    const readRecording = () =>
      withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
        tx.select().from(videoRecordings).where(eq(videoRecordings.id, recordingId)),
      );
    const readAssets = () =>
      withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
        tx.select().from(videoDeletionAssets).where(eq(videoDeletionAssets.recordingId, recordingId)),
      );

    const first = await processPendingDeletionAssets({ db, store });
    expect(first.deleted).toBeGreaterThanOrEqual(1);
    expect(first.failed).toBeGreaterThanOrEqual(1);
    let recording = (await readRecording())[0];
    expect(recording?.status).toBe('withdrawn');
    expect(recording?.deletedAt).toBeNull();

    let assets = await readAssets();
    const failed = assets.find((asset) => asset.id === failAsset);
    expect(failed?.status).toBe('failed');
    expect(failed?.attempts).toBe(1);
    expect(failed?.lastError).toContain('S3 timeout');
    const backoffMs = (failed?.nextAttemptAt.getTime() ?? 0) - Date.now();
    expect(backoffMs).toBeGreaterThan(90_000);
    expect(backoffMs).toBeLessThan(150_000);
    expect(assets.find((asset) => asset.id === preDeletedAsset)?.deletedAt?.toISOString()).toBe(
      preDeletedAt.toISOString(),
    );

    // 退避時間未到，重跑不得再嘗試，也不會把錄影標 deleted。
    const callsBefore = calls.length;
    const second = await processPendingDeletionAssets({ db, store });
    expect(second.deleted).toBe(0);
    expect(calls.length).toBe(callsBefore);
    assets = await readAssets();
    expect(assets.find((asset) => asset.id === failAsset)?.attempts).toBe(1);
    recording = (await readRecording())[0];
    expect(recording?.status).toBe('withdrawn');

    failing = false;
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx
        .update(videoDeletionAssets)
        .set({ nextAttemptAt: new Date(Date.now() - 1000) })
        .where(eq(videoDeletionAssets.id, failAsset)),
    );
    const retry = await processPendingDeletionAssets({ db, store });
    expect(retry.deleted).toBeGreaterThanOrEqual(1);
    recording = (await readRecording())[0];
    expect(recording?.status).toBe('deleted');
    expect(recording?.deletedAt).toBeTruthy();
    expect(recording!.deletedAt!.getTime()).toBeLessThanOrEqual(deletionDueAt.getTime());
    const receipt = recording?.deleteReceiptJson as Record<string, unknown>;
    expect(receipt.deletionDueAt).toBe(deletionDueAt.toISOString());
    expect(receipt.completedAt).toBeTruthy();

    assets = await readAssets();
    expect(assets.every((asset) => asset.status === 'deleted')).toBe(true);
    expect(assets.find((asset) => asset.id === preDeletedAsset)?.deletedAt?.toISOString()).toBe(
      preDeletedAt.toISOString(),
    );
    expect(assets.find((asset) => asset.id === preDeletedAsset)?.attempts).toBe(2);

    // 已完成的錄影再跑一輪，不得重設任何已刪資產。
    const completedAt = recording?.deletedAt?.toISOString();
    await processPendingDeletionAssets({ db, store });
    assets = await readAssets();
    expect(assets.find((asset) => asset.id === preDeletedAsset)?.deletedAt?.toISOString()).toBe(
      preDeletedAt.toISOString(),
    );
    recording = (await readRecording())[0];
    expect(recording?.deletedAt?.toISOString()).toBe(completedAt);
  });

  it('零資產撤回仍會完成，並清除本機 HLS', async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(videoRecordings).values({
        id: ZERO_RECORDING_ID,
        orgId: ORG_ID,
        sessionId: SESSION_ID,
        createdBy: USER_ID,
        title: '零資產撤回',
        status: 'withdrawn',
        withdrawnAt: new Date(Date.now() - 16 * 60 * 1000),
        hlsPrefix: 'recordings/test/zero/',
        deleteReceiptJson: { queuedAt: new Date().toISOString(), assets: [] },
      });
    });
    localRoot = await mkdtemp(path.join(os.tmpdir(), 'comclass-deletion-'));
    const directory = path.join(localRoot, ORG_ID, ZERO_RECORDING_ID);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'index.m3u8'), '#EXTM3U\n');
    await processPendingDeletionAssets({ db, store: { async deleteObject() {} }, localRootDir: localRoot });
    const recording = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx.select().from(videoRecordings).where(eq(videoRecordings.id, ZERO_RECORDING_ID)),
    );
    expect(recording[0]?.status).toBe('deleted');
    expect(recording[0]?.deletedAt).toBeTruthy();
    await expect(access(directory)).rejects.toThrow();
  });

  it('ready 錄影在字幕完成後清本機；STT 待產時保留', async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(videoRecordings).values([
        {
          id: READY_CAPTIONED_ID,
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          createdBy: USER_ID,
          title: '字幕完成',
          status: 'ready',
          captionsStatus: 'ready',
        },
        {
          id: READY_PENDING_ID,
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          createdBy: USER_ID,
          title: '字幕待產',
          status: 'ready',
          captionsStatus: 'pending',
        },
      ]);
    });
    const root = await mkdtemp(path.join(os.tmpdir(), 'comclass-local-cleanup-'));
    const doneDir = path.join(root, ORG_ID, READY_CAPTIONED_ID);
    const pendingDir = path.join(root, ORG_ID, READY_PENDING_ID);
    await mkdir(doneDir, { recursive: true });
    await mkdir(pendingDir, { recursive: true });
    await processPendingDeletionAssets({
      db,
      store: { async deleteObject() {} },
      localRootDir: root,
      sttEnabled: true,
    });
    await expect(access(doneDir)).rejects.toThrow();
    await expect(access(pendingDir)).resolves.toBeUndefined();
    const afterFirst = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx
        .select({
          id: videoRecordings.id,
          localCleanedAt: videoRecordings.localCleanedAt,
        })
        .from(videoRecordings)
        .where(eq(videoRecordings.id, READY_CAPTIONED_ID)),
    );
    expect(afterFirst[0]?.localCleanedAt).toBeTruthy();
    await processPendingDeletionAssets({
      db,
      store: { async deleteObject() {} },
      localRootDir: root,
      sttEnabled: false,
    });
    await expect(access(pendingDir)).rejects.toThrow();
    const afterSecond = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx
        .select({ localCleanedAt: videoRecordings.localCleanedAt })
        .from(videoRecordings)
        .where(eq(videoRecordings.id, READY_PENDING_ID)),
    );
    expect(afterSecond[0]?.localCleanedAt).toBeTruthy();
    await rm(root, { recursive: true, force: true });
  });

  it('清理窗口超過 100 筆仍會前進', async () => {
    const ids = Array.from(
      { length: 101 },
      (_, index) => `0193fa00-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
    );
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(videoRecordings).values(
        ids.map((id) => ({
          id,
          orgId: ORG_ID,
          sessionId: SESSION_ID,
          createdBy: USER_ID,
          title: '清理窗口',
          status: 'failed' as const,
        })),
      );
    });
    const root = await mkdtemp(path.join(os.tmpdir(), 'comclass-cleanup-window-'));
    for (const id of ids) await mkdir(path.join(root, ORG_ID, id), { recursive: true });
    await processPendingDeletionAssets({
      db,
      store: { async deleteObject() {} },
      localRootDir: root,
    });
    await processPendingDeletionAssets({
      db,
      store: { async deleteObject() {} },
      localRootDir: root,
    });
    const remaining = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx
        .select({ id: videoRecordings.id })
        .from(videoRecordings)
        .where(
          and(
            inArray(videoRecordings.id, ids),
            isNull(videoRecordings.localCleanedAt),
          ),
        ),
    );
    expect(remaining).toHaveLength(0);
    await rm(root, { recursive: true, force: true });
  });

  it('保留期到期會排入刪除並完成', async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(videoRecordings).values({
        id: EXPIRED_ID,
        orgId: ORG_ID,
        sessionId: SESSION_ID,
        createdBy: USER_ID,
        title: '到期錄影',
        status: 'ready',
        hlsPrefix: `recordings/${ORG_ID}/${EXPIRED_ID}/hls/`,
        expiresAt: new Date(Date.now() - 60_000),
      });
    });
    const hlsKey = `recordings/${ORG_ID}/${EXPIRED_ID}/hls/index.m3u8`;
    const captionKey = `recordings/${ORG_ID}/${EXPIRED_ID}/captions/zh-TW.vtt`;
    const deletedKeys: string[] = [];
    await processPendingDeletionAssets({
      db,
      store: {
        async deleteObject(key) {
          deletedKeys.push(key);
        },
        async listKeys(prefix) {
          return [hlsKey, captionKey].filter((key) => key.startsWith(prefix));
        },
      },
    });
    const recording = await withTenantContext(db, { orgId: ORG_ID, userId: null }, (tx) =>
      tx.select().from(videoRecordings).where(eq(videoRecordings.id, EXPIRED_ID)),
    );
    expect(recording[0]?.status).toBe('deleted');
    expect(deletedKeys).toEqual(expect.arrayContaining([hlsKey, captionKey]));
  });

  it('退避時間遞增且不超過 30 分鐘', () => {
    expect(deletionRetryDelayMs(1)).toBe(2 * 60 * 1000);
    expect(deletionRetryDelayMs(2)).toBe(4 * 60 * 1000);
    expect(deletionRetryDelayMs(20)).toBe(30 * 60 * 1000);
  });
});
