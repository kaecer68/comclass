import { afterAll, describe, expect, it } from 'vitest';
import { buildApiApp } from '../app.js';
import { auditLogs, createDb, mediaAssets, withTenantContext } from '@comclass/db';
import { eq } from 'drizzle-orm';

const JWT_SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('Media upload lifecycle', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const enqueued: Array<{ orgId: string; assetId: string; action?: string }> = [];
  const media = {
    async putObject(_input: { key: string; body: Buffer; mimeType: string }) {
      return undefined;
    },
    async createUpload({ assetId }: { assetId: string }) {
      return {
        key: `uploads/test/${assetId}`,
        uploadUrl: `http://s3.test/${assetId}`,
        expiresInSeconds: 300,
      };
    },
    async createDownload() {
      return 'http://s3.test/download';
    },
    async putTempObject() {
      return undefined;
    },
    async getTempObject() {
      return Buffer.alloc(0);
    },
    async deleteTempObjects() {
      return undefined;
    },
    async listTempKeys() {
      return [];
    },
    async enqueue(input: { orgId: string; assetId: string; action?: string }) {
      enqueued.push(input);
    },
    async close() {},
  };
  const app = buildApiApp({ db, jwtSecret: JWT_SECRET, media });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('creates a pending asset, accepts finalize, and returns a signed URL when ready', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `媒體 ${stamp}`,
        orgSlug: `media-${stamp}`,
        email: `media-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '媒體老師',
      },
    });
    const loginToken = reg.json().token as string;
    const lesson = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${loginToken}` },
      payload: {
        title: '媒體測試',
        subject: '測試',
        gradeBand: '國中',
        ast: { schemaVersion: 1, blocks: [] },
      },
    });
    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${loginToken}` },
      payload: { lessonId: lesson.json().id },
    });
    const session = sessionRes.json();

    const upload = await app.inject({
      method: 'POST',
      url: '/api/v1/media/uploads',
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: {
        sessionId: session.sessionId,
        fileName: 'photo.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
      },
    });
    expect(upload.statusCode).toBe(201);
    const ticket = upload.json();
    expect(ticket.uploadUrl).toContain('s3.test');

    const pending = await app.inject({
      method: 'GET',
      url: `/api/v1/media/${ticket.assetId}`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(pending.statusCode).toBe(200);
    expect(pending.json().status).toBe('pending');
    expect(pending.json().url).toBeNull();

    const tooEarlyModeration = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/moderation`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: { decision: 'approved' },
    });
    expect(tooEarlyModeration.statusCode).toBe(409);
    const tooEarlyRetention = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/retention`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: { policy: 'legal_hold' },
    });
    expect(tooEarlyRetention.statusCode).toBe(409);

    const finalize = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/finalize`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(finalize.statusCode).toBe(202);
    const duplicateFinalize = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/finalize`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(duplicateFinalize.statusCode).toBe(409);
    expect(enqueued).toContainEqual({
      orgId: expect.any(String),
      assetId: ticket.assetId,
    });

    await withTenantContext(
      db,
      { orgId: reg.json().user.orgId, userId: null },
      async (tx) => {
        await tx
          .update(mediaAssets)
          .set({
            status: 'ready',
            s3Key: `media/${ticket.assetId}.jpg`,
            moderationStatus: 'approved',
            retentionPolicy: 'standard',
            expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          })
          .where(eq(mediaAssets.id, ticket.assetId));
      },
    );

    const ready = await app.inject({
      method: 'GET',
      url: `/api/v1/media/${ticket.assetId}`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(ready.json().url).toBe('http://s3.test/download');
    expect(ready.json().moderationStatus).toBe('approved');

    const rejected = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/moderation`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: { decision: 'rejected', reason: '不適合課堂' },
    });
    expect(rejected.statusCode).toBe(200);
    const hidden = await app.inject({
      method: 'GET',
      url: `/api/v1/media/${ticket.assetId}`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(hidden.json().moderationStatus).toBe('rejected');
    expect(hidden.json().url).toBeNull();

    const approved = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/moderation`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: { decision: 'approved' },
    });
    expect(approved.statusCode).toBe(200);

    const legalHold = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/retention`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: { policy: 'legal_hold' },
    });
    expect(legalHold.statusCode).toBe(200);
    expect(legalHold.json().expiresAt).toBeNull();

    const held = await app.inject({
      method: 'DELETE',
      url: `/api/v1/media/${ticket.assetId}`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(held.statusCode).toBe(409);

    await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/retention`,
      headers: { authorization: `Bearer ${session.wsToken}` },
      payload: { policy: 'standard' },
    });

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/media/${ticket.assetId}`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(deleted.statusCode).toBe(202);
    expect(enqueued).toContainEqual({
      orgId: expect.any(String),
      assetId: ticket.assetId,
      action: 'delete',
    });

    const audits = await withTenantContext(
      db,
      { orgId: reg.json().user.orgId, userId: null },
      async (tx) =>
        tx.select().from(auditLogs).where(eq(auditLogs.targetId, ticket.assetId)),
    );
    expect(audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['media.moderation', 'media.retention', 'media.delete']),
    );
  });
});
