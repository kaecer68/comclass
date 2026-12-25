import { afterAll, describe, expect, it, vi } from 'vitest';
import { createHmac, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { SignJWT } from 'jose';
import { buildApiApp } from '../app.js';
import { createDb, lessons, organizations, withTenantContext } from '@comclass/db';
import { canonicalHubJson } from '@comclass/contracts';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const BRIDGE_SECRET = 'bridge-hmac-secret-at-least-32-chars-1234';

function signBridge(value: unknown): string {
  return createHmac('sha256', BRIDGE_SECRET).update(canonicalHubJson(value)).digest('hex');
}

describe('M9 Hub bridge：校內簽章快照、PII 剝除、release 閘門與 Fork 授權繼承', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const hubFetch = vi.fn();
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    hubApiUrl: 'http://hub.local',
    hubBridgeHmacSecret: BRIDGE_SECRET,
    hubFetch: hubFetch as unknown as typeof fetch,
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  async function registerOrg(label: string) {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `${label}學校`,
        orgSlug: `${label}-${stamp}`,
        email: `${label}-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `${label}老師`,
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { token: string; user: { id: string; orgId: string } };
  }

  async function setHubMode(orgId: string, userId: string, mode: string) {
    await withTenantContext(db, { orgId, userId }, async (tx) => {
      await tx
        .update(organizations)
        .set({ settingsJson: { hubPublishMode: mode } })
        .where(eq(organizations.id, orgId));
    });
  }

  const declarations = {
    originalWork: true,
    noTextbookScans: true,
    noStudentPii: true,
    embedSourceAuthorized: true,
  };

  it('機構 all_closed、學生影像未 release、缺聲明皆阻擋，成功快照剝除 teacherOnlyNotes 並簽章', async () => {
    const host = await registerOrg('bridgehost');
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${host.token}` },
      payload: {
        title: '公開教案草稿',
        subject: '自然科學',
        gradeBand: '國中',
        visibility: 'private',
        contentLicense: 'cc_by_nc_sa',
        ast: {
          schemaVersion: 1,
          blocks: [
            {
              id: 'b1',
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '水循環',
              curriculumCodes: [],
              teacherOnlyNotes: '教師機密備註不可外流',
              payload: {
                slides: [{ title: '開場', markdown: '一起觀察水循環' }],
              },
            },
          ],
        },
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    const lessonId = lessonRes.json().id as string;

    await setHubMode(host.user.orgId, host.user.id, 'all_closed');
    const closed = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/publish',
      headers: { authorization: `Bearer ${host.token}` },
      payload: {
        lessonId,
        resourceType: 'lesson_pack',
        licenseType: 'cc_by_nc_sa',
        copyrightDeclarations: declarations,
      },
    });
    expect(closed.statusCode).toBe(403);

    await setHubMode(host.user.orgId, host.user.id, 'teacher_decides');
    const unreleased = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/publish',
      headers: { authorization: `Bearer ${host.token}` },
      payload: {
        lessonId,
        resourceType: 'public_vod',
        licenseType: 'cc_by',
        containsStudentMedia: true,
        studentMediaRelease: false,
        copyrightDeclarations: declarations,
      },
    });
    expect(unreleased.statusCode).toBe(403);

    const missingDeclarations = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/publish',
      headers: { authorization: `Bearer ${host.token}` },
      payload: { lessonId, resourceType: 'lesson_pack', licenseType: 'cc_by' },
    });
    expect(missingDeclarations.statusCode).toBe(422);

    hubFetch.mockReset();
    hubFetch.mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        resourceId: randomUUID(),
        versionId: randomUUID(),
        versionNum: 1,
        provenanceSignature: 'hub-returned',
      }),
      text: async () => '',
    });
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/publish',
      headers: { authorization: `Bearer ${host.token}` },
      payload: {
        lessonId,
        resourceType: 'interactive_video',
        licenseType: 'cc_by_nc_sa',
        snapshot: {
          clipRange: { startSeconds: 0, endSeconds: 60 },
          recordingId: 'rec-private-001',
          sessionId: 'sess-private-001',
          blocks: [
            {
              id: 'b1',
              type: 'media_intro',
              phase: 'in_class',
              order: 0,
              title: '水循環',
              curriculumCodes: [],
              payload: {
                provider: 'upload',
                assetId: 'asset-001',
                recording_id: 'rec-private-001',
                session_id: 'sess-private-001',
                checkpoints: [{ atSeconds: 15, label: '說說看水去哪裡了' }],
              },
            },
          ],
        },
        checkpoints: [
          {
            triggerType: 'timestamp_sec',
            triggerValue: 15,
            promptType: 'reflection',
            payload: { prompt: '說說看水去哪裡了' },
          },
        ],
        copyrightDeclarations: declarations,
      },
    });
    expect(ok.statusCode).toBe(201);
    expect(hubFetch).toHaveBeenCalledTimes(1);
    const [url, init] = hubFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://hub.local/hub-api/v1/bridge/publish');
    const body = JSON.parse(String(init.body)) as {
      snapshot: Record<string, unknown>;
      checkpoints: Array<{ triggerValue: number; promptType: string; payload: Record<string, unknown> }>;
      copyrightDeclarations: Record<string, boolean>;
      authorEmail: string;
    };
    expect(JSON.stringify(body.snapshot)).not.toContain('teacherOnlyNotes');
    expect(JSON.stringify(body.snapshot)).not.toContain('教師機密備註不可外流');
    expect(JSON.stringify(body.snapshot)).not.toContain('recordingId');
    expect(JSON.stringify(body.snapshot)).not.toContain('sessionId');
    expect(JSON.stringify(body.snapshot)).not.toContain('rec-private-001');
    expect(JSON.stringify(body.snapshot)).not.toContain('sess-private-001');
    expect(JSON.stringify(body.snapshot)).not.toContain('assetId');
    expect(JSON.stringify(body.snapshot)).not.toContain('asset-001');
    expect(body.checkpoints).toHaveLength(1);
    expect(body.checkpoints[0]).toMatchObject({
      triggerValue: 15,
      promptType: 'reflection',
      payload: { prompt: '說說看水去哪裡了' },
    });
    const headers = init.headers as Record<string, string>;
    expect(headers['x-hub-signature']).toBe(signBridge(body));
    expect(body.authorEmail).toContain('@edu.tw');
  });

  it('Fork 驗證簽章、阻擋 SA/NC 改為 all_rights_reserved，成功寫回校內草稿與來源統計', async () => {
    const host = await registerOrg('forkhost');
    const versionId = randomUUID();
    const resourceId = randomUUID();
    const snapshot = {
      schemaVersion: 1,
      blocks: [
        {
          id: 'b1',
          type: 'presentation',
          phase: 'in_class',
          order: 0,
          title: '改編單元',
          curriculumCodes: [],
          payload: { slides: [{ title: '開場', markdown: '原始公開內容' }] },
        },
      ],
    };
    const provenanceSignature = signBridge(snapshot);

    hubFetch.mockReset();
    hubFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes(`/hub-api/v1/bridge/versions/${versionId}`)) {
        const valid = (init?.headers as Record<string, string>)['x-hub-signature'] === signBridge(versionId);
        return {
          ok: valid,
          status: valid ? 200 : 401,
          json: async () => ({
            version: { id: versionId, resourceId, snapshot, provenanceSignature, versionNum: 1 },
            resource: {
              id: resourceId,
              title: '公開改編單元',
              subject: '自然科學',
              gradeBand: '國中',
              licenseType: 'cc_by_nc_sa',
            },
            author: { id: 'hub-author', displayName: '原作者老師' },
          }),
          text: async () => '',
        };
      }
      if (String(url).includes('/hub-api/v1/bridge/fork-stats')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ forkCount: 1, adoptedSchoolsCount: 1, adoptedCountiesCount: 1 }),
          text: async () => '',
        };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
    });

    const incompatible = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/fork',
      headers: { authorization: `Bearer ${host.token}` },
      payload: { hubVersionId: versionId, licenseType: 'all_rights_reserved' },
    });
    expect(incompatible.statusCode).toBe(422);

    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/fork',
      headers: { authorization: `Bearer ${host.token}` },
      payload: { hubVersionId: versionId, countyCode: 'TPE' },
    });
    expect(ok.statusCode).toBe(201);
    const body = ok.json() as {
      lessonId: string;
      forkedFromHubVersionId: string;
      licenseType: string;
      attribution: { authorName: string };
    };
    expect(body.forkedFromHubVersionId).toBe(versionId);
    expect(body.licenseType).toBe('cc_by_nc_sa');
    expect(body.attribution.authorName).toBe('原作者老師');
    const rows = await withTenantContext(db, { orgId: host.user.orgId, userId: host.user.id }, async (tx) =>
      tx.select().from(lessons).where(eq(lessons.id, body.lessonId)),
    );
    expect(rows[0]?.forkedFromHubVersionId).toBe(versionId);
    expect(rows[0]?.forkedFromHubAttribution).toMatchObject({ hubVersionId: versionId });

    const statsCall = hubFetch.mock.calls.find(([url]) => String(url).includes('/bridge/fork-stats'));
    expect(statsCall).toBeTruthy();

    // 簽章被竄改時拒絕
    hubFetch.mockImplementation(async (url: string) => {
      if (String(url).includes(`/hub-api/v1/bridge/versions/${versionId}`)) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: { id: versionId, resourceId, snapshot, provenanceSignature: 'tampered', versionNum: 1 },
            resource: { id: resourceId, title: '公開改編單元', licenseType: 'cc_by_nc_sa' },
            author: { displayName: '原作者老師' },
          }),
          text: async () => '',
        };
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
    });
    const tampered = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/fork',
      headers: { authorization: `Bearer ${host.token}` },
      payload: { hubVersionId: versionId },
    });
    expect(tampered.statusCode).toBe(403);

    // 已下架版本：Hub 回 410 時校內 Fork 亦阻斷
    hubFetch.mockImplementation(async (url: string) => {
      if (String(url).includes(`/hub-api/v1/bridge/versions/${versionId}`)) {
        return { ok: false, status: 410, json: async () => ({}), text: async () => '' };
      }
      return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
    });
    const gone = await app.inject({
      method: 'POST',
      url: '/api/v1/hub-bridge/fork',
      headers: { authorization: `Bearer ${host.token}` },
      payload: { hubVersionId: versionId },
    });
    expect(gone.statusCode).toBe(410);
  });

  it('Hub 簽發的 JWT 打校內 API 回 401', async () => {
    const hubToken = await new SignJWT({ sub: 'hub-user', role: 'creator', scope: 'hub' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('hub-jwt-secret-at-least-32-chars-1234'));
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${hubToken}` },
    });
    expect(res.statusCode).toBe(401);
  });
});
