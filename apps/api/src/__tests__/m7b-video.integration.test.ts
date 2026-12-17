import { afterAll, describe, expect, it, vi } from 'vitest';
import { jwtVerify, SignJWT } from 'jose';
import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  courseEnrollments,
  createDb,
  users,
  videoCaptions,
  videoDeletionAssets,
  videoMakeupAssignments,
  videoRecordings,
  withTenantContext,
} from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';
import type { EgressClient } from '../modules/video/egress.js';
import type { VideoStore } from '../modules/video/storage.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

describe('M7B 錄影、播放與補課後端', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const objects = new Map<string, Uint8Array>();
  const deleted: string[] = [];
  const getCounts = new Map<string, number>();

  const store: VideoStore = {
    async getObject(key) {
      getCounts.set(key, (getCounts.get(key) ?? 0) + 1);
      const body = objects.get(key);
      return body ? { body, contentType: null } : null;
    },
    async putObject({ key, body }) {
      objects.set(key, body);
    },
    async listKeys(prefix) {
      return [...objects.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({ key, sizeBytes: objects.get(key)?.byteLength ?? 0 }));
    },
    async deleteObject(key) {
      deleted.push(key);
      objects.delete(key);
    },
  };
  const startedEgress: string[] = [];
  const egress: EgressClient = {
    async startRoomComposite() {
      const id = `EG_${Date.now()}_${startedEgress.length + 1}`;
      startedEgress.push(id);
      return { egressId: id };
    },
    async stop() {},
  };
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    videoStore: store,
    egress,
    egressWebhook: {
      apiKey: 'test-livekit-key',
      apiSecret: 'test-livekit-secret-32-chars-long',
    },
    livekit: {
      url: 'wss://media.example.test/livekit',
      apiKey: 'test-livekit-key',
      apiSecret: 'test-livekit-secret-32-chars-long',
    },
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function fixture() {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '錄影高中',
        orgSlug: `video-${stamp}`,
        email: `teacher-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '錄影老師',
      },
    });
    expect(reg.statusCode).toBe(201);
    const { token: teacherToken, user: teacher } = reg.json();
    const inserted = await withTenantContext(
      db,
      { orgId: teacher.orgId, userId: teacher.id },
      (tx) =>
        tx
          .insert(users)
          .values([
            {
              orgId: teacher.orgId,
              email: `s1-${stamp}@edu.tw`,
              displayName: '甲生',
              role: 'student',
            },
            {
              orgId: teacher.orgId,
              email: `s2-${stamp}@edu.tw`,
              displayName: '乙生',
              role: 'student',
            },
          ])
          .returning(),
    );
    const [s1, s2] = inserted;
    if (!s1 || !s2) throw new Error('建立學生失敗');

    const courseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { name: '高一甲', subject: '物理', gradeBand: '高中', academicTerm: '115上' },
    });
    const course = courseRes.json();
    await withTenantContext(
      db,
      { orgId: teacher.orgId, userId: teacher.id },
      (tx) =>
        tx.insert(courseEnrollments).values([
          { orgId: teacher.orgId, courseId: course.id, userId: s1.id, courseRole: 'student' },
          { orgId: teacher.orgId, courseId: course.id, userId: s2.id, courseRole: 'student' },
        ]),
    );

    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: {
        title: '錄影課',
        subject: '物理',
        gradeBand: '高中',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: '0193f000-0000-7000-8000-000000000051',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '開場',
              curriculumCodes: [],
              payload: { slides: [{ title: '開始', markdown: '內容' }] },
            },
          ],
        },
      },
    });
    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${teacherToken}` },
      payload: { lessonId: lessonRes.json().id, courseId: course.id, startMode: 'live' },
    });
    expect(sessionRes.statusCode).toBe(201);

    const tokenFor = (id: string) =>
      signToken({ sub: id, orgId: teacher.orgId, role: 'student' }, SECRET);
    return {
      teacher: { id: teacher.id, orgId: teacher.orgId },
      teacherToken,
      sessionId: sessionRes.json().sessionId as string,
      joinCode: sessionRes.json().joinCode as string,
      students: [
        { id: s1.id, token: await tokenFor(s1.id) },
        { id: s2.id, token: await tokenFor(s2.id) },
      ],
    };
  }

  it('政策、錄影啟停、發布、播放、補課與撤回刪除', async () => {
    const f = await fixture();
    const adminHeaders = { authorization: `Bearer ${f.teacherToken}` };

    const off = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/recordings`,
      headers: adminHeaders,
      payload: {},
    });
    expect(off.statusCode).toBe(409);

    const policy = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/video-policy',
      headers: adminHeaders,
      payload: {
        recordingDefault: 'on',
        recordingRetentionDays: 30,
        storageTarget: 'byos',
      },
    });
    expect(policy.statusCode).toBe(200);
    expect(policy.json().policy.recordingDefault).toBe('on');
    expect(policy.json().policy.recordingRetentionDays).toBe(30);

    const partial = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/video-policy',
      headers: adminHeaders,
      payload: { recordingDefault: 'on' },
    });
    expect(partial.statusCode).toBe(200);
    expect(partial.json().policy.recordingRetentionDays).toBe(30);
    expect(partial.json().policy.storageTarget).toBe('byos');

    const start = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/recordings`,
      headers: adminHeaders,
      payload: {},
    });
    expect(start.statusCode).toBe(201);
    const recording = start.json();
    expect(recording.status).toBe('recording');

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/recordings`,
      headers: adminHeaders,
      payload: {},
    });
    expect(duplicate.statusCode).toBe(409);

    const stopped = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recording.id}/stop`,
      headers: adminHeaders,
      payload: {},
    });
    expect(stopped.statusCode).toBe(200);
    expect(stopped.json().status).toBe('processing');

    const absence = await app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${f.sessionId}/attendance/${f.students[1]!.id}`,
      headers: adminHeaders,
      payload: { mode: 'absent', reason: '未進班' },
    });
    expect(absence.statusCode).toBe(200);

    // 準備播放版與缺席補課資料
    await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: f.teacher.id },
      async (tx) => {
        await tx
          .update(videoRecordings)
          .set({
            status: 'ready',
            durationSeconds: 600,
            playlistKey: `${recording.id ? `recordings/${f.teacher.orgId}/${recording.id}/hls/` : ''}index.m3u8`,
            readyAt: new Date(),
            hlsPrefix: `recordings/${f.teacher.orgId}/${recording.id}/hls/`,
            expiresAt: new Date(Date.now() + 86_400_000),
          })
          .where(eq(videoRecordings.id, recording.id));
        await tx.insert(videoCaptions).values({
          orgId: f.teacher.orgId,
          recordingId: recording.id,
          language: 'zh-TW',
          status: 'ready',
          vttKey: `recordings/${f.teacher.orgId}/${recording.id}/hls/zh-TW.vtt`,
        });
      },
    );
    const prefix = `recordings/${f.teacher.orgId}/${recording.id}/hls/`;
    objects.set(`${prefix}index.m3u8`, Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\nsegment-1.ts\n'));
    objects.set(`${prefix}segment-1.ts`, Buffer.from('TS'));
    objects.set(`${prefix}zh-TW.vtt`, Buffer.from('WEBVTT\n\n00:00.000 --> 00:01.000\n你好\n'));

    const captionSource = await app.inject({
      method: 'GET',
      url: `/api/v1/videos/${recording.id}/captions/zh-TW/source`,
      headers: adminHeaders,
    });
    expect(captionSource.statusCode).toBe(200);
    expect(captionSource.json().vtt).toContain('你好');

    const captionEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/videos/${recording.id}/captions/zh-TW`,
      headers: adminHeaders,
      payload: { vtt: 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n校訂字幕\n' },
    });
    expect(captionEdit.statusCode).toBe(200);

    const published = await app.inject({
      method: 'PATCH',
      url: `/api/v1/videos/${recording.id}`,
      headers: adminHeaders,
      payload: { publishedSchool: true },
    });
    expect(published.statusCode).toBe(200);

    const makeup = await app.inject({
      method: 'GET',
      url: '/api/v1/me/makeup',
      headers: { authorization: `Bearer ${f.students[1]!.token}` },
    });
    expect(makeup.statusCode).toBe(200);
    expect(makeup.json().assignments).toHaveLength(1);
    expect(makeup.json().assignments[0].requiredSeconds).toBe(540);

    const cheat = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recording.id}/progress`,
      headers: { authorization: `Bearer ${f.students[1]!.token}` },
      payload: { watchedSeconds: 600 },
    });
    expect(cheat.statusCode).toBe(200);
    expect(cheat.json().status).not.toBe('completed');
    expect(cheat.json().watchedSeconds).toBeLessThanOrEqual(1);

    await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: null },
      (tx) =>
        tx
          .update(videoMakeupAssignments)
          .set({ watchedSeconds: 0, lastPositionSeconds: 0, status: 'assigned' })
          .where(eq(videoMakeupAssignments.recordingId, recording.id)),
    );
    let progress;
    for (let position = 30; position <= 540; position += 30) {
      await withTenantContext(
        db,
        { orgId: f.teacher.orgId, userId: null },
        (tx) =>
          tx
            .update(videoMakeupAssignments)
            .set({ updatedAt: new Date(Date.now() - 31_000) })
            .where(eq(videoMakeupAssignments.recordingId, recording.id)),
      );
      progress = await app.inject({
        method: 'POST',
        url: `/api/v1/videos/${recording.id}/progress`,
        headers: { authorization: `Bearer ${f.students[1]!.token}` },
        payload: { watchedSeconds: position },
      });
      expect(progress.statusCode).toBe(200);
    }
    expect(progress?.json().status).toBe('completed');

    const playback = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recording.id}/playback-session`,
      headers: { authorization: `Bearer ${f.students[0]!.token}` },
      payload: {},
    });
    expect(playback.statusCode).toBe(200);
    const session = playback.json() as { url: string; captions: Array<{ url: string }> };
    expect(session.captions[0]?.url).toBeTruthy();

    const manifest = await app.inject({ method: 'GET', url: session.url });
    expect(manifest.statusCode).toBe(200);
    expect(manifest.body).toContain('segment-1.ts?token=');
    const manifestKey = `recordings/${f.teacher.orgId}/${recording.id}/hls/index.m3u8`;
    const manifestLoads = getCounts.get(manifestKey);
    const manifestAgain = await app.inject({ method: 'GET', url: session.url });
    expect(manifestAgain.statusCode).toBe(200);
    expect(getCounts.get(manifestKey)).toBe(manifestLoads);

    const caption = await app.inject({ method: 'GET', url: session.captions[0]!.url });
    expect(caption.statusCode).toBe(200);
    expect(caption.body).toContain('校訂字幕');

    const badToken = await app.inject({
      method: 'GET',
      url: `/api/v1/videos/${recording.id}/hls/index.m3u8?token=bad`,
    });
    expect(badToken.statusCode).toBe(401);

    const stored = await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: null },
      (tx) =>
        tx
          .select({ egressId: videoRecordings.egressId })
          .from(videoRecordings)
          .where(eq(videoRecordings.id, recording.id)),
    );
    const webhookBody = JSON.stringify({
      event: 'egress_ended',
      egressInfo: { egressId: stored[0]!.egressId, status: 'EGRESS_COMPLETE' },
    });
    const webhookToken = await new SignJWT({
      sha256: createHash('sha256').update(webhookBody).digest('base64'),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('test-livekit-key')
      .setSubject('test-livekit-key')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('test-livekit-secret-32-chars-long'));
    const webhook = await app.inject({
      method: 'POST',
      url: '/api/v1/videos/egress/webhook',
      headers: {
        authorization: webhookToken,
        'content-type': 'application/webhook+json',
      },
      payload: webhookBody,
    });
    expect(webhook.statusCode).toBe(200);
    const afterWebhook = await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: null },
      (tx) =>
        tx
          .select({ status: videoRecordings.status })
          .from(videoRecordings)
          .where(eq(videoRecordings.id, recording.id)),
    );
    expect(afterWebhook[0]?.status).toBe('ready');

    const withdrawn = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recording.id}/withdraw`,
      headers: adminHeaders,
      payload: {},
    });
    expect(withdrawn.statusCode).toBe(200);
    expect(withdrawn.json().status).toBe('withdrawn');
    expect(withdrawn.json().deletionDueAt).toBeTruthy();
    expect(
      withdrawn.json().assets.every((asset: { status: string }) => asset.status === 'pending'),
    ).toBe(true);
    expect(deleted.length).toBe(0);

    const deletedAt = new Date('2026-12-10T00:00:00.000Z');
    await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: null },
      async (tx) => {
        const first = await tx
          .select({ id: videoDeletionAssets.id })
          .from(videoDeletionAssets)
          .where(eq(videoDeletionAssets.recordingId, recording.id))
          .limit(1);
        await tx
          .update(videoDeletionAssets)
          .set({ status: 'deleted', deletedAt })
          .where(eq(videoDeletionAssets.id, first[0]!.id));
      },
    );
    const retry = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recording.id}/delete-retry`,
      headers: adminHeaders,
      payload: {},
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().status).toBe('withdrawn');
    const retriedAssets = await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: null },
      (tx) =>
        tx
          .select()
          .from(videoDeletionAssets)
          .where(eq(videoDeletionAssets.recordingId, recording.id)),
    );
    expect(
      retriedAssets.find((asset) => asset.status === 'deleted')?.deletedAt?.toISOString(),
    ).toBe(deletedAt.toISOString());

    const afterWithdraw = await app.inject({ method: 'GET', url: session.url });
    expect(afterWithdraw.statusCode).toBe(404);

    const crossOrg = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recording.id}/playback-session`,
      headers: {
        authorization: `Bearer ${await signToken(
          { sub: '01940000-0000-7000-8000-00000000ffff', orgId: '01940000-0000-7000-8000-00000000eeee', role: 'teacher' },
          SECRET,
        )}`,
      },
      payload: {},
    });
    expect(crossOrg.statusCode).toBe(404);
  });
  it('撤回時清除本副本 HLS 快取，且不影響其他錄影', async () => {
    const f = await fixture();
    const adminHeaders = { authorization: `Bearer ${f.teacherToken}` };
    const recordings = [
      { id: randomUUID(), title: '快取撤回 A' },
      { id: randomUUID(), title: '快取保留 B' },
    ];
    const prefixOf = (id: string) => `recordings/${f.teacher.orgId}/${id}/hls/`;
    await withTenantContext(
      db,
      { orgId: f.teacher.orgId, userId: f.teacher.id },
      async (tx) => {
        await tx.insert(videoRecordings).values(
          recordings.map((recording) => ({
            id: recording.id,
            orgId: f.teacher.orgId,
            sessionId: f.sessionId,
            createdBy: f.teacher.id,
            title: recording.title,
            status: 'ready' as const,
            hlsPrefix: prefixOf(recording.id),
            playlistKey: `${prefixOf(recording.id)}index.m3u8`,
            durationSeconds: 60,
            publishedSchool: true,
            expiresAt: new Date(Date.now() + 86_400_000),
          })),
        );
      },
    );
    for (const recording of recordings) {
      const prefix = prefixOf(recording.id);
      objects.set(`${prefix}index.m3u8`, Buffer.from('#EXTM3U\nsegment-1.ts\n'));
      objects.set(`${prefix}segment-1.ts`, Buffer.from('TS'));
    }

    async function playbackUrl(id: string): Promise<string> {
      const session = await app.inject({
        method: 'POST',
        url: `/api/v1/videos/${id}/playback-session`,
        headers: adminHeaders,
        payload: {},
      });
      expect(session.statusCode).toBe(200);
      return (session.json() as { url: string }).url;
    }

    const urlA = await playbackUrl(recordings[0]!.id);
    const urlB = await playbackUrl(recordings[1]!.id);
    expect((await app.inject({ method: 'GET', url: urlA })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: urlB })).statusCode).toBe(200);
    const keyA = `${prefixOf(recordings[0]!.id)}index.m3u8`;
    const keyB = `${prefixOf(recordings[1]!.id)}index.m3u8`;
    const loadsA = getCounts.get(keyA);
    const loadsB = getCounts.get(keyB);
    expect(loadsA).toBe(1);
    expect(loadsB).toBe(1);

    const withdrawn = await app.inject({
      method: 'POST',
      url: `/api/v1/videos/${recordings[0]!.id}/withdraw`,
      headers: adminHeaders,
      payload: {},
    });
    expect(withdrawn.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: urlA })).statusCode).toBe(404);

    // 測試探針：暫時恢復狀態，若快取已被清除，manifest 必須重新向 store 讀取。
    await withTenantContext(db, { orgId: f.teacher.orgId, userId: null }, (tx) =>
      tx
        .update(videoRecordings)
        .set({ status: 'ready', publishedSchool: true })
        .where(eq(videoRecordings.id, recordings[0]!.id)),
    );
    expect((await app.inject({ method: 'GET', url: urlA })).statusCode).toBe(200);
    expect(getCounts.get(keyA)).toBe((loadsA ?? 0) + 1);
    expect((await app.inject({ method: 'GET', url: urlB })).statusCode).toBe(200);
    expect(getCounts.get(keyB)).toBe(loadsB);
  });

  it('教師結束課堂時刪除 LiveKit 房間', async () => {
    const f = await fixture();
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/api/v1/sessions/${f.sessionId}/end`,
        headers: { authorization: `Bearer ${f.teacherToken}` },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe('ended');
      const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
      expect(calls[0]![0]).toBe('https://media.example.test/livekit/twirp/livekit.RoomService/DeleteRoom');
      expect(JSON.parse(calls[0]![1].body as string)).toEqual({ room: `comclass-${f.sessionId}` });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('只在已進班時簽發 LiveKit token，且學生未獲發言權不可發布', async () => {
    const f = await fixture();
    const adminHeaders = { authorization: `Bearer ${f.teacherToken}` };

    const entered = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/enter`,
      headers: adminHeaders,
      payload: {},
    });
    expect(entered.statusCode).toBe(200);

    const teacherToken = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/livekit-token`,
      headers: adminHeaders,
      payload: {},
    });
    expect(teacherToken.statusCode).toBe(200);
    const teacherBody = teacherToken.json() as { token: string; roomName: string; canPublish: boolean };
    expect(teacherBody.roomName).toBe(`comclass-${f.sessionId}`);
    expect(teacherBody.canPublish).toBe(true);
    expect(teacherToken.json().turnTlsEnabled).toBe(false);
    const verified = await jwtVerify(
      teacherBody.token,
      new TextEncoder().encode('test-livekit-secret-32-chars-long'),
      { issuer: 'test-livekit-key' },
    );
    expect((verified.payload.video as { room: string }).room).toBe(`comclass-${f.sessionId}`);

    const studentEntered = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/enter`,
      headers: { authorization: `Bearer ${f.students[0]!.token}` },
      payload: {},
    });
    expect(studentEntered.statusCode).toBe(200);
    const studentToken = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/livekit-token`,
      headers: { authorization: `Bearer ${f.students[0]!.token}` },
      payload: {},
    });
    expect(studentToken.statusCode).toBe(200);
    expect(studentToken.json().canPublish).toBe(false);
    const studentClaims = await jwtVerify(
      studentToken.json().token,
      new TextEncoder().encode('test-livekit-secret-32-chars-long'),
      { issuer: 'test-livekit-key' },
    );
    expect(studentClaims.payload.name).toMatch(/^S-/);

    const guestJoin = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions/join',
      payload: { joinCode: f.joinCode, displayName: '訪客學生' },
    });
    expect(guestJoin.statusCode).toBe(200);
    const guestToken = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/livekit-token`,
      payload: { sessionToken: guestJoin.json().wsToken },
    });
    expect(guestToken.statusCode).toBe(200);
    expect(guestToken.json().canPublish).toBe(false);

    const noCredentials = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/livekit-token`,
      payload: {},
    });
    expect(noCredentials.statusCode).toBe(401);

    const wrongSessionToken = await signToken(
      {
        sub: 'someone-else',
        orgId: f.teacher.orgId,
        role: 'student',
        sessionId: '01940000-0000-7000-8000-000000000000',
        participantId: guestJoin.json().participantId,
      },
      SECRET,
    );
    const mismatched = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${f.sessionId}/livekit-token`,
      headers: { authorization: `Bearer ${f.students[0]!.token}` },
      payload: { sessionToken: wrongSessionToken },
    });
    expect(mismatched.statusCode).toBe(403);
  });

});
