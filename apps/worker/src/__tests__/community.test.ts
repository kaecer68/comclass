import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import {
  communityAttachments,
  communityGroups,
  createDb,
  organizations,
  users,
  withTenantContext,
} from '@comclass/db';
import type { MediaObjectStore } from '../processor.js';
import {
  cleanupExpiredCommunityAttachments,
  processCommunityAttachment,
} from '../community.js';

describe('M8.2 社群附件 Worker：ClamAV 掃描、圖片去 EXIF、保留期限清理', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const orgId = randomUUID();
  const userId = randomUUID();
  const groupId = randomUUID();
  const imageId = randomUUID();
  const voiceId = randomUUID();
  const virusId = randomUUID();
  const objects = new Map<string, Uint8Array>();
  const putKeys: string[] = [];
  const deletedKeys: string[] = [];
  let scanCalls = 0;
  const store: MediaObjectStore = {
    async getObject(key) {
      const value = objects.get(key);
      if (!value) throw new Error('object missing');
      return value;
    },
    async putObject(input) {
      putKeys.push(input.key);
      objects.set(input.key, input.body);
    },
    async deleteObject(key) {
      deletedKeys.push(key);
      objects.delete(key);
    },
    async listKeys() {
      return [...objects.keys()];
    },
  };

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: orgId,
      slug: `community-worker-${orgId.slice(0, 8)}`,
      name: '社群 Worker 學校',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId, userId }, async (tx) => {
      await tx.insert(users).values({
        id: userId,
        orgId,
        email: `${userId}@worker.test`,
        displayName: '測試教師',
        role: 'teacher',
      });
      await tx.insert(communityGroups).values({
        id: groupId,
        orgId,
        kind: 'custom',
        name: '附件測試群',
        createdBy: userId,
      });
      const jpeg = await sharp({
        create: { width: 64, height: 48, channels: 3, background: { r: 255, g: 255, b: 255 } },
      })
        .jpeg()
        .withMetadata({ exif: { IFD0: { Copyright: 'community-secret' } } })
        .toBuffer();
      const audio = Buffer.from('webm-audio-bytes');
      const virus = Buffer.from('eicar-test-signature');
      objects.set('quarantine/community/img', jpeg);
      objects.set('quarantine/community/voice', audio);
      objects.set('quarantine/community/virus', virus);
      await tx.insert(communityAttachments).values([
        {
          id: imageId,
          orgId,
          groupId,
          uploaderUserId: userId,
          kind: 'file',
          fileName: 'photo.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: jpeg.byteLength,
          originalKey: 'quarantine/community/img',
          status: 'scanning',
        },
        {
          id: voiceId,
          orgId,
          groupId,
          uploaderUserId: userId,
          kind: 'voice',
          fileName: 'voice.webm',
          mimeType: 'audio/webm',
          sizeBytes: audio.byteLength,
          durationMs: 1500,
          originalKey: 'quarantine/community/voice',
          status: 'scanning',
        },
        {
          id: virusId,
          orgId,
          groupId,
          uploaderUserId: userId,
          kind: 'file',
          fileName: 'bad.txt',
          mimeType: 'text/plain',
          sizeBytes: virus.byteLength,
          originalKey: 'quarantine/community/virus',
          status: 'scanning',
        },
      ]);
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.delete(organizations).where(eq(organizations.id, orgId));
    }).catch(() => undefined);
    await pool.end();
  });

  it('乾淨圖片去 EXIF 並轉 ready；語音可通過；惡意檔 quarantine', async () => {
    const cleanScanner = {
      async scan(buffer: Buffer) {
        scanCalls += 1;
        return {
          clean: !buffer.toString('utf8').includes('eicar'),
          reason: buffer.toString('utf8').includes('eicar') ? 'Eicar-Test-Signature' : null,
          scanner: 'clamav-test',
        };
      },
    };
    const imageResult = await processCommunityAttachment(
      db,
      store,
      { orgId, attachmentId: imageId },
      cleanScanner,
    );
    expect(imageResult).toBe('ready');
    expect(putKeys).toContain(`community/${orgId}/${imageId}`);
    const processed = objects.get(`community/${orgId}/${imageId}`)!;
    const metadata = await sharp(Buffer.from(processed)).metadata();
    expect(metadata.exif).toBeUndefined();

    const voiceResult = await processCommunityAttachment(
      db,
      store,
      { orgId, attachmentId: voiceId },
      cleanScanner,
    );
    expect(voiceResult).toBe('ready');

    const virusResult = await processCommunityAttachment(
      db,
      store,
      { orgId, attachmentId: virusId },
      cleanScanner,
    );
    expect(virusResult).toBe('quarantined');
    expect(scanCalls).toBe(3);

    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(communityAttachments).where(eq(communityAttachments.groupId, groupId)),
    );
    const image = rows.find((row) => row.id === imageId)!;
    expect(image.status).toBe('ready');
    expect(image.exifStripped).toBe(true);
    expect(image.scanResult).toBe('clamav-test');
    expect(image.s3Key).toBe(`community/${orgId}/${imageId}`);
    expect(image.expiresAt).not.toBeNull();
    const voice = rows.find((row) => row.id === voiceId)!;
    expect(voice.status).toBe('ready');
    expect(voice.exifStripped).toBe(false);
    const virus = rows.find((row) => row.id === virusId)!;
    expect(virus.status).toBe('quarantined');
    expect(virus.scanResult).toBe('Eicar-Test-Signature');
    // 原始檔（可能含 EXIF／病毒）在 ready／quarantined 後刪除
    expect(deletedKeys).toContain('quarantine/community/img');
    expect(deletedKeys).toContain('quarantine/community/voice');
    expect(deletedKeys).toContain('quarantine/community/virus');
  });

  it('到期附件清理標記 deleted 並刪除 S3 物件', async () => {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(communityAttachments)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(communityAttachments.id, imageId));
    });
    const deleted = await cleanupExpiredCommunityAttachments(db, store);
    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(deletedKeys).toContain(`community/${orgId}/${imageId}`);
    expect(deletedKeys).toContain('quarantine/community/img');
    const rows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(communityAttachments).where(eq(communityAttachments.id, imageId)),
    );
    expect(rows[0]?.status).toBe('deleted');
  });
});
