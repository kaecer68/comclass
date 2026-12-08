import { afterAll, describe, expect, it } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';

const JWT_SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('Media upload lifecycle', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const enqueued: Array<{ orgId: string; assetId: string }> = [];
  const media = {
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
    async enqueue(input: { orgId: string; assetId: string }) {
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

    const finalize = await app.inject({
      method: 'POST',
      url: `/api/v1/media/${ticket.assetId}/finalize`,
      headers: { authorization: `Bearer ${session.wsToken}` },
    });
    expect(finalize.statusCode).toBe(202);
    expect(enqueued).toContainEqual({
      orgId: expect.any(String),
      assetId: ticket.assetId,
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
  });
});
