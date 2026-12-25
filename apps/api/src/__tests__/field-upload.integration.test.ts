import { describe, expect, it, afterAll } from 'vitest';
import { buildApiApp } from '../app.js';
import { createDb } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function makeLessonPayload() {
  return {
    title: '水循環探究',
    subject: '自然',
    gradeBand: '國中',
    ast: {
      schemaVersion: 1,
      blocks: [
        {
          id: '0193f000-0000-7000-8000-000000000051',
          type: 'presentation',
          phase: 'in_class',
          order: 0,
          title: '外景任務',
          curriculumCodes: [],
          payload: { slides: [{ title: '尋找水循環', markdown: '觀察' }] },
        },
      ],
    },
  };
}

describe('M4 field resumable upload and asset list', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const putObjects: Array<{ key: string; body: Buffer; mimeType: string }> = [];
  const enqueued: Array<{ orgId: string; assetId: string; action?: string }> = [];
  const signals: Array<Record<string, unknown>> = [];
  const tempObjects = new Map<string, Buffer>();
  const media = {
    async putObject(input: { key: string; body: Buffer; mimeType: string }) {
      putObjects.push(input);
    },
    async putTempObject(input: { key: string; body: Buffer }) {
      tempObjects.set(input.key, input.body);
    },
    async getTempObject(key: string) {
      return tempObjects.get(key) ?? Buffer.alloc(0);
    },
    async deleteTempObjects(prefix: string) {
      for (const key of [...tempObjects.keys()]) {
        if (key.startsWith(prefix)) tempObjects.delete(key);
      }
    },
    async createUpload() {
      return { key: 'k', uploadUrl: 'http://x', expiresInSeconds: 300 };
    },
    async createDownload(key: string) {
      return `http://download.test/${key}`;
    },
    async enqueue(input: { orgId: string; assetId: string; action?: string }) {
      enqueued.push(input);
    },
    async close() {},
  };
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    media: media as never,
    publishExternalSignal: async (signal) => {
      signals.push(signal as Record<string, unknown>);
    },
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('resumable chunk flow: idempotent resend, ordered chunks, GPS rounding, signal publish', async () => {
    const stamp = Date.now();
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '外景國中',
        orgSlug: `field-${stamp}`,
        email: `f-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '帶隊老師',
      },
    });
    const { token: teacherToken, user: teacher } = reg.json();
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: makeLessonPayload(),
    });
    const sessRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { lessonId: lessonRes.json().id, startMode: 'live' },
    });
    expect(sessRes.statusCode).toBe(201);
    const session = sessRes.json();
    const enter = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${session.sessionId}/enter`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(enter.statusCode).toBe(200);

    // 外景 wsToken（nodeRole field 語意以 sessionId claim 為邊界）
    const fieldToken = await signToken(
      {
        sub: teacher.id,
        orgId: teacher.orgId,
        role: 'teacher',
        sessionId: session.sessionId,
        participantId: enter.json().participantId,
        nodeRole: 'field',
      },
      SECRET,
    );

    const payload = Buffer.alloc(600 * 1024, 7); // >512KB → 2 chunks
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/field-uploads',
      headers: { authorization: `Bearer ${fieldToken}` },
      payload: {
        sessionId: session.sessionId,
        mimeType: 'image/jpeg',
        totalBytes: payload.length,
        caption: '  水生植物  ',
        lat: 25.032963456,
        lng: 121.565488888,
      },
    });
    expect(init.statusCode).toBe(201);
    const { assetId, chunkSize } = init.json();
    expect(chunkSize).toBe(512 * 1024);

    // wrong session token rejected
    const otherToken = await signToken(
      { sub: teacher.id, orgId: teacher.orgId, role: 'teacher', sessionId: session.sessionId },
      SECRET,
    );
    const wrongSession = await app.inject({
      method: 'POST',
      url: '/api/v1/field-uploads',
      headers: { authorization: `Bearer ${otherToken}` },
      payload: { sessionId: '0193f000-0000-7000-8000-000000000099', mimeType: 'image/jpeg', totalBytes: 1 },
    });
    // sessionId 與 token claim 不符 → 403
    expect([400, 403]).toContain(wrongSession.statusCode);

    const headers = { authorization: `Bearer ${fieldToken}`, 'content-type': 'application/octet-stream' };
    const c1 = payload.subarray(0, chunkSize);
    const c2 = payload.subarray(chunkSize);

    // out-of-order chunk → 409
    const ooo = await app.inject({
      method: 'PUT',
      url: `/api/v1/field-uploads/${assetId}/chunks/${chunkSize}`,
      headers,
      payload: c2,
    });
    expect(ooo.statusCode).toBe(409);

    const r1 = await app.inject({
      method: 'PUT',
      url: `/api/v1/field-uploads/${assetId}/chunks/0`,
      headers,
      payload: c1,
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().receivedBytes).toBe(chunkSize);

    // idempotent resend of chunk 1 → ignored, receivedBytes unchanged
    const r1again = await app.inject({
      method: 'PUT',
      url: `/api/v1/field-uploads/${assetId}/chunks/0`,
      headers,
      payload: c1,
    });
    expect(r1again.statusCode).toBe(200);
    expect(r1again.json().receivedBytes).toBe(chunkSize);

    const r2 = await app.inject({
      method: 'PUT',
      url: `/api/v1/field-uploads/${assetId}/chunks/${chunkSize}`,
      headers,
      payload: c2,
    });
    expect(r2.json().receivedBytes).toBe(payload.length);

    // 全部 chunk 送達後 finalize 成功（組裝 → S3 → worker 管線）
    const finalize = await app.inject({
      method: 'POST',
      url: `/api/v1/field-uploads/${assetId}/finalize`,
      headers: { authorization: `Bearer ${fieldToken}` },
    });
    expect(finalize.statusCode).toBe(200);
    expect(putObjects).toHaveLength(1);
    expect(putObjects[0]!.body.length).toBe(payload.length);
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]!.assetId).toBe(assetId);

    // 外部訊號帶 3 位小數 GPS 與 trim 後 caption
    expect(signals).toHaveLength(1);
    const sig = signals[0]! as { fieldAsset?: { lat: number; lng: number; caption: string } };
    expect(sig.fieldAsset?.lat).toBe(25.033);
    expect(sig.fieldAsset?.lng).toBe(121.565);
    expect(sig.fieldAsset?.caption).toBe('水生植物');

    // status endpoint idempotent
    const status = await app.inject({
      method: 'GET',
      url: `/api/v1/field-uploads/${assetId}`,
      headers: { authorization: `Bearer ${fieldToken}` },
    });
    expect(status.statusCode).toBe(200);

    // MIME 白名單：pdf 直接 400
    const badMime = await app.inject({
      method: 'POST',
      url: '/api/v1/field-uploads',
      headers: { authorization: `Bearer ${fieldToken}` },
      payload: { sessionId: session.sessionId, mimeType: 'application/pdf', totalBytes: 10 },
    });
    expect(badMime.statusCode).toBe(400);

    // 瀏覽器 MediaRecorder 常帶 codecs 參數：audio/webm;codecs=opus 應正規化放行
    const codecInit = await app.inject({
      method: 'POST',
      url: '/api/v1/field-uploads',
      headers: { authorization: `Bearer ${fieldToken}` },
      payload: {
        sessionId: session.sessionId,
        mimeType: 'audio/webm;codecs=opus',
        totalBytes: 1024,
      },
    });
    expect(codecInit.statusCode).toBe(201);
    const codecAsset = codecInit.json().assetId;
    const codecEcho = await app.inject({
      method: 'GET',
      url: `/api/v1/field-uploads/${codecAsset}`,
      headers: { authorization: `Bearer ${fieldToken}` },
    });
    expect(codecEcho.statusCode).toBe(200);

    // 分片超出素材總量 → 400
    const smallInit = await app.inject({
      method: 'POST',
      url: '/api/v1/field-uploads',
      headers: { authorization: `Bearer ${fieldToken}` },
      payload: { sessionId: session.sessionId, mimeType: 'image/jpeg', totalBytes: 100 },
    });
    const smallAsset = smallInit.json().assetId;
    const oversize = await app.inject({
      method: 'PUT',
      url: `/api/v1/field-uploads/${smallAsset}/chunks/0`,
      headers,
      payload: Buffer.alloc(200, 3),
    });
    expect(oversize.statusCode).toBe(400);

    // 跨課堂：他班憑證讀取本素材 → 統一 404
    const crossToken = await signToken(
      {
        sub: teacher.id,
        orgId: teacher.orgId,
        role: 'teacher',
        sessionId: '0193f000-0000-7000-8000-0000000000aa',
        participantId: '0193f000-0000-7000-8000-0000000000ab',
        nodeRole: 'field',
      },
      SECRET,
    );
    const crossGet = await app.inject({
      method: 'GET',
      url: `/api/v1/field-uploads/${assetId}`,
      headers: { authorization: `Bearer ${crossToken}` },
    });
    expect(crossGet.statusCode).toBe(404);

    // 非管理者一般 JWT 檢視他班外景 → 403
    const studentJwt = await signToken(
      { sub: `student-${stamp}`, orgId: teacher.orgId, role: 'student' },
      SECRET,
    );
    const forbiddenList = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${session.sessionId}/field-assets`,
      headers: { authorization: `Bearer ${studentJwt}` },
    });
    expect([403, 404]).toContain(forbiddenList.statusCode);
  });
});
