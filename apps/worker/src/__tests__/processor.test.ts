import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { createDb, mediaAssets, organizations, withTenantContext } from '@comclass/db';
import { processMediaAsset, type MediaObjectStore } from '../processor.js';

const ORG_ID = '0193f700-0000-7000-8000-000000000001';
const ASSET_ID = '0193f700-0000-7000-8000-000000000002';

describe('media asset processor', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  let source: Buffer;
  let stored: { key: string; body: Uint8Array; contentType: string } | null = null;
  const store: MediaObjectStore = {
    async getObject() {
      return source;
    },
    async putObject(input) {
      stored = input;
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
});
