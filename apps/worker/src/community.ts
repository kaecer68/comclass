import { and, eq, inArray, lte, ne } from 'drizzle-orm';
import {
  communityAttachments,
  organizations,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { COMMUNITY_ATTACHMENT_LIMITS } from '@comclass/contracts';
import { processMediaBuffer } from './media.js';
import {
  createAllowAllScanner,
  type MediaScanner,
} from './scanner.js';
import type { MediaObjectStore } from './processor.js';

export async function processCommunityAttachment(
  db: Database,
  store: MediaObjectStore,
  input: { orgId: string; attachmentId: string },
  scanner: MediaScanner = createAllowAllScanner(),
): Promise<'ready' | 'quarantined' | 'failed'> {
  try {
    const attachment = await withTenantContext(
      db,
      { orgId: input.orgId, userId: null },
      async (tx) => {
        const rows = await tx
          .select()
          .from(communityAttachments)
          .where(eq(communityAttachments.id, input.attachmentId));
        const row = rows[0];
        if (!row) throw new Error('找不到社群附件');
        if (row.status === 'deleted') return null;
        await tx
          .update(communityAttachments)
          .set({ status: 'scanning', updatedAt: new Date() })
          .where(
            and(
              eq(communityAttachments.id, input.attachmentId),
              ne(communityAttachments.status, 'deleted'),
            ),
          );
        return row;
      },
    );
    if (!attachment) return 'failed';

    const original = Buffer.from(await store.getObject(attachment.originalKey));
    const scan = await scanner.scan(original);
    if (!scan.clean) {
      await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
        await tx
          .update(communityAttachments)
          .set({
            status: 'quarantined',
            scanResult: scan.reason ?? scan.scanner,
            updatedAt: new Date(),
          })
          .where(eq(communityAttachments.id, input.attachmentId));
      });
      await store.deleteObject(attachment.originalKey).catch(() => undefined);
      return 'quarantined';
    }

    let outputBuffer: Uint8Array = original;
    let outputMime = attachment.mimeType;
    let exifStripped = false;
    if (attachment.mimeType.startsWith('image/')) {
      const processed = await processMediaBuffer(original, attachment.mimeType);
      outputBuffer = processed.buffer;
      outputMime = processed.mimeType;
      exifStripped = processed.exifStripped;
    }

    const s3Key = `community/${input.orgId}/${input.attachmentId}`;
    await store.putObject({
      key: s3Key,
      body: outputBuffer,
      contentType: outputMime,
    });

    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(communityAttachments)
        .set({
          status: 'ready',
          s3Key,
          sizeBytes: outputBuffer.byteLength,
          exifStripped,
          scanResult: scan.scanner,
          expiresAt: new Date(
            Date.now() + COMMUNITY_ATTACHMENT_LIMITS.retentionDays * 24 * 60 * 60 * 1000,
          ),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(communityAttachments.id, input.attachmentId),
            ne(communityAttachments.status, 'deleted'),
          ),
        );
    });
    await store.deleteObject(attachment.originalKey).catch(() => undefined);
    return 'ready';
  } catch (error) {
    await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
      await tx
        .update(communityAttachments)
        .set({
          status: 'failed',
          scanResult: error instanceof Error ? error.message : 'unknown',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(communityAttachments.id, input.attachmentId),
            ne(communityAttachments.status, 'deleted'),
          ),
        );
    });
    throw error;
  }
}

export async function cleanupExpiredCommunityAttachments(
  db: Database,
  store: MediaObjectStore,
  now = new Date(),
): Promise<number> {
  const orgRows = await db.select({ id: organizations.id }).from(organizations);
  let deleted = 0;
  for (const org of orgRows) {
    const expired = await withTenantContext(
      db,
      { orgId: org.id, userId: null },
      async (tx) =>
        tx
          .select({
            id: communityAttachments.id,
            s3Key: communityAttachments.s3Key,
            originalKey: communityAttachments.originalKey,
          })
          .from(communityAttachments)
          .where(
            and(
              inArray(communityAttachments.status, ['ready', 'quarantined', 'failed']),
              lte(communityAttachments.expiresAt, now),
            ),
          )
          .limit(100),
    );
    for (const attachment of expired) {
      await withTenantContext(db, { orgId: org.id, userId: null }, async (tx) => {
        await tx
          .update(communityAttachments)
          .set({ status: 'deleted', updatedAt: new Date() })
          .where(eq(communityAttachments.id, attachment.id));
      });
      const keys = new Set(
        [attachment.s3Key, attachment.originalKey].filter(
          (key): key is string => Boolean(key),
        ),
      );
      for (const key of keys) {
        await store.deleteObject(key).catch(() => undefined);
      }
      deleted += 1;
    }
  }
  return deleted;
}
