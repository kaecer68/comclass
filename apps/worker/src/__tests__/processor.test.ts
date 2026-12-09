import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { createDb, mediaAssets, organizations, withTenantContext } from '@comclass/db';
import {
  cleanupExpiredAssets,
  deleteMediaAsset,
  processMediaAsset,
  type MediaObjectStore,
} from '../processor.js';

const ORG_ID = '0193f700-0000-7000-8000-000000000001';
const ASSET_ID = '0193f700-0000-7000-8000-000000000002';

describe('media asset processor', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  let source: Buffer;
  let stored: { key: string; body: Uint8Array; contentType: string } | null = null;
  const deletedKeys: string[] = [];
  const store: MediaObjectStore = {
    async getObject() {
      return source;
    },
    async putObject(input) {
      stored = input;
    },
    async deleteObject(key) {
      deletedKeys.push(key);
    },
    async listKeys() {
      return [];
    },
  };

  beforeAll(async () => {
    source = await sharp({
      create: { width: 80, height: 60, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'media-secret' } } })
      .toBuffer();
    await db.insert(organizations).values({
      id: ORG_ID,
      slug: 'media-processor-org',
      name: 'Media Processor',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.insert(mediaAssets).values({
        id: ASSET_ID,
        orgId: ORG_ID,
        sessionId: null,
        uploaderParticipantId: null,
        originalKey: 'uploads/test/original.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: source.byteLength,
      });
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx.delete(mediaAssets).where(eq(mediaAssets.id, ASSET_ID));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG_ID));
    await pool.end();
  });

  it('strips metadata, stores a processed object, and marks the asset ready', async () => {
    await processMediaAsset(db, store, { orgId: ORG_ID, assetId: ASSET_ID });

    expect(stored?.key.endsWith('.jpg')).toBe(true);
    expect(stored?.contentType).toBe('image/jpeg');
    const metadata = await sharp(Buffer.from(stored!.body)).metadata();
    expect(metadata.exif).toBeUndefined();

    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, ASSET_ID)),
    );
    expect(rows[0]?.status).toBe('ready');
    expect(rows[0]?.exifStripped).toBe(true);
    expect(rows[0]?.s3Key).toBe(stored?.key);
    expect(rows[0]?.coarseGpsJson).toBeNull();
  });

  it('marks a ready asset pending when content review is required', async () => {
    await processMediaAsset(
      db,
      store,
      { orgId: ORG_ID, assetId: ASSET_ID },
      undefined,
      30,
      true,
    );

    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, ASSET_ID)),
    );
    expect(rows[0]?.moderationStatus).toBe('pending');
    expect(rows[0]?.retentionPolicy).toBe('standard');
  });

  it('quarantines an asset when the scanner rejects it', async () => {
    await processMediaAsset(
      db,
      store,
      { orgId: ORG_ID, assetId: ASSET_ID },
      {
        async scan() {
          return { clean: false, reason: 'Eicar-Test-Signature', scanner: 'test' };
        },
      },
    );

    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, ASSET_ID)),
    );
    expect(rows[0]?.status).toBe('quarantined');
    expect(rows[0]?.scanResult).toBe('Eicar-Test-Signature');
  });

  it('deletes the original and processed objects and marks the asset deleted', async () => {
    await deleteMediaAsset(db, store, { orgId: ORG_ID, assetId: ASSET_ID });
    expect(deletedKeys).toContain('uploads/test/original.jpg');
    expect(deletedKeys.some((key) => key.startsWith(`media/${ORG_ID}/`))).toBe(true);

    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, ASSET_ID)),
    );
    expect(rows[0]?.status).toBe('deleted');
    expect(rows[0]?.deletedAt).not.toBeNull();
  });

  it('cleans up expired ready assets', async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx
        .update(mediaAssets)
        .set({
          status: 'ready',
          expiresAt: new Date(Date.now() - 60_000),
          s3Key: `media/${ORG_ID}/${ASSET_ID}.jpg`,
        })
        .where(eq(mediaAssets.id, ASSET_ID));
    });

    await expect(cleanupExpiredAssets(db, store)).resolves.toBeGreaterThanOrEqual(1);
    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, ASSET_ID)),
    );
    expect(rows[0]?.status).toBe('deleted');
  });

  it('does not resurrect a deleted asset during processing', async () => {
    await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) => {
      await tx
        .update(mediaAssets)
        .set({ status: 'deleted', deletedAt: new Date() })
        .where(eq(mediaAssets.id, ASSET_ID));
    });

    await processMediaAsset(db, store, { orgId: ORG_ID, assetId: ASSET_ID });

    const rows = await withTenantContext(db, { orgId: ORG_ID, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, ASSET_ID)),
    );
    expect(rows[0]?.status).toBe('deleted');
  });
});

describe('media asset processor — M4 video/audio and field GPS preservation', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const ORG = '0193f700-0000-7000-8000-0000000000c1';
  const VIDEO_ASSET = '0193f700-0000-7000-8000-0000000000c2';
  const GPS_ASSET = '0193f700-0000-7000-8000-0000000000c3';
  let source: Buffer = Buffer.alloc(0);
  let stored: { key: string; body: Uint8Array; contentType: string } | null = null;
  const store: MediaObjectStore = {
    async getObject() {
      return source;
    },
    async putObject(input) {
      stored = input;
    },
    async deleteObject() {},
    async listKeys() {
      return [];
    },
  };

  beforeAll(async () => {
    await db.insert(organizations).values({
      id: ORG,
      slug: 'media-processor-m4-org',
      name: 'Media Processor M4',
      plan: 'free_edu',
    });
    await withTenantContext(db, { orgId: ORG, userId: null }, async (tx) => {
      await tx.insert(mediaAssets).values({
        id: VIDEO_ASSET,
        orgId: ORG,
        sessionId: null,
        uploaderParticipantId: null,
        originalKey: 'uploads/test/clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
      });
      await tx.insert(mediaAssets).values({
        id: GPS_ASSET,
        orgId: ORG,
        sessionId: null,
        uploaderParticipantId: null,
        originalKey: 'uploads/test/field.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 0,
        coarseGpsJson: { lat: 25.033, lng: 121.565 },
        origin: 'field',
      });
    });
  });

  afterAll(async () => {
    await withTenantContext(db, { orgId: ORG, userId: null }, async (tx) => {
      await tx.delete(mediaAssets).where(eq(mediaAssets.id, VIDEO_ASSET));
      await tx.delete(mediaAssets).where(eq(mediaAssets.id, GPS_ASSET));
    });
    await db.delete(organizations).where(eq(organizations.id, ORG));
    await pool.end();
  });

  it('passes video through untranscoded and marks it ready', async () => {
    source = Buffer.alloc(1024, 5);
    await processMediaAsset(db, store, { orgId: ORG, assetId: VIDEO_ASSET });
    expect(stored?.key.endsWith('.mp4')).toBe(true);
    expect(stored?.contentType).toBe('video/mp4');
    expect(stored?.body.length).toBe(1024);
    const rows = await withTenantContext(db, { orgId: ORG, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, VIDEO_ASSET)),
    );
    expect(rows[0]?.status).toBe('ready');
    expect(rows[0]?.exifStripped).toBe(false);
  });

  it('keeps the field-sent coarse GPS when the photo has no EXIF GPS', async () => {
    source = await sharp({
      create: { width: 40, height: 40, channels: 3, background: { r: 200, g: 200, b: 200 } },
    })
      .jpeg()
      .toBuffer();
    await processMediaAsset(db, store, { orgId: ORG, assetId: GPS_ASSET });
    const rows = await withTenantContext(db, { orgId: ORG, userId: null }, async (tx) =>
      tx.select().from(mediaAssets).where(eq(mediaAssets.id, GPS_ASSET)),
    );
    expect(rows[0]?.coarseGpsJson).toEqual({ lat: 25.033, lng: 121.565 });
  });
});
