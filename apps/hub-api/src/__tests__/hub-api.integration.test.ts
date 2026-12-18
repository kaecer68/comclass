import { afterAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { SignJWT } from 'jose';
import { createHmac } from 'node:crypto';
import { canonicalHubJson } from '@comclass/contracts';
import { buildHubApiApp } from '../app.js';

const HUB_SECRET = 'hub-jwt-secret-at-least-32-chars-1234';
const BRIDGE_SECRET = 'hub-bridge-hmac-secret-at-least-32-1234';

describe('M9 Hub-Free API：認證、資源、NotebookLM、避風港與聯盟', () => {
  const pool = new Pool({
    connectionString:
      process.env.HUB_TEST_DATABASE_URL ??
      'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test',
  });
  const uploadedObjects = new Map<string, { body: Uint8Array; contentType: string }>();
  const app = buildHubApiApp({
    db: pool,
    jwtSecret: HUB_SECRET,
    bridgeHmacSecret: BRIDGE_SECRET,
    mediaStore: {
      async putObject({ key, body, contentType }) {
        uploadedObjects.set(key, { body, contentType });
      },
      async objectExists(key) {
        return uploadedObjects.has(key);
      },
    },
  });
  const createdUserIds: string[] = [];
  const createdEmails: string[] = [];
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  async function register(label: string, role = 'creator') {
    const email = `hub-${label}-${stamp}@example.tw`;
    const publicRole = role === 'learner' ? 'learner' : 'creator';
    const res = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/auth/register',
      payload: { email, password: 'Password123!', displayName: `${label} 老師`, role: publicRole },
    });
    expect(res.statusCode).toBe(201);
    let body = res.json() as { token: string; user: { id: string; email: string; role: string } };
    if (role !== publicRole) {
      // 管理員／把關員僅由種子或 DB 直接設定，不可公開自註冊
      await pool.query('UPDATE hub_users SET role = $2 WHERE id = $1', [body.user.id, role]);
      const login = await app.inject({
        method: 'POST',
        url: '/hub-api/v1/auth/login',
        payload: { email, password: 'Password123!' },
      });
      body = login.json() as typeof body;
    }
    createdUserIds.push(body.user.id);
    createdEmails.push(email);
    return body;
  }

  function auth(token: string) {
    return { authorization: `Bearer ${token}` };
  }

  const declarations = {
    originalWork: true,
    noTextbookScans: true,
    noStudentPii: true,
    embedSourceAuthorized: true,
  };

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await pool.query('DELETE FROM hub_partner_applications WHERE contact_email = ANY($1)', [createdEmails]);
      await pool.query('DELETE FROM hub_users WHERE id = ANY($1::uuid[])', [createdUserIds]);
    }
    await app.close();
    await pool.end();
  });

  it('獨立帳號註冊／登入／me，校內 JWT 打 Hub API 回 401', async () => {
    const user = await register('auth');
    const login = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/auth/login',
      payload: { email: user.user.email, password: 'Password123!' },
    });
    expect(login.statusCode).toBe(200);
    const me = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/auth/me',
      headers: auth(user.token),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(user.user.email);

    const schoolToken = await new SignJWT({ sub: 'school', role: 'teacher', scope: 'school' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('school-jwt-secret-at-least-32-chars-1234'));
    const denied = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/auth/me',
      headers: auth(schoolToken),
    });
    expect(denied.statusCode).toBe(401);
  });

  it('P0-1：公開註冊不得自註冊 admin／moderator', async () => {
    for (const role of ['admin', 'moderator', 'super_admin']) {
      const res = await app.inject({
        method: 'POST',
        url: '/hub-api/v1/auth/register',
        payload: {
          email: `self-${role}-${stamp}@example.tw`,
          password: 'Password123!',
          displayName: '提權測試',
          role,
        },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('私人草稿免聲明、公開需聲明、白名單與搜尋，以及私有不可被探索', async () => {
    const author = await register('author');
    const privateRes = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '私人草稿微課',
        resourceType: 'interactive_video',
        licenseType: 'cc_by',
        visibility: 'private',
        snapshot: { blocks: [] },
      },
    });
    expect(privateRes.statusCode).toBe(201);

    const publicMissing = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '公開缺聲明',
        resourceType: 'interactive_video',
        licenseType: 'cc_by',
        visibility: 'public',
      },
    });
    expect(publicMissing.statusCode).toBe(400);

    const badEmbed = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '非法嵌入',
        resourceType: 'interactive_video',
        licenseType: 'cc_by',
        visibility: 'public',
        embedUrl: 'https://evil.example.com/embed/abc',
        copyrightDeclarations: declarations,
      },
    });
    expect(badEmbed.statusCode).toBe(400);

    const yt = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '溪流溶氧互動影片',
        summary: '用 YouTube 影片認識溶氧',
        subject: '自然科學',
        gradeBand: '國中',
        resourceType: 'interactive_video',
        licenseType: 'cc_by_nc_sa',
        visibility: 'public',
        embedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        copyrightDeclarations: declarations,
        checkpoints: [
          {
            triggerType: 'timestamp_sec',
            triggerValue: 30,
            promptType: 'single_choice',
            payload: { question: '水溫上升溶氧如何？', options: ['上升', '下降'], answer: 1 },
          },
        ],
      },
    });
    expect(yt.statusCode).toBe(201);
    const created = yt.json() as { resource: { id: string }; versionId: string };
    const detail = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/resources/${created.resource.id}`,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().latestVersion.embedUrl).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(detail.json().checkpoints.length).toBe(1);
    expect(Array.isArray(detail.json().versions)).toBe(true);
    expect(detail.json().versions.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(detail.json().taxonomy)).toBe(true);
    expect(detail.json().author?.displayName).toBe('author 老師');

    const list = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/resources?q=溶氧&gradeBand=國中&subject=自然科學',
    });
    expect(list.statusCode).toBe(200);
    const ids = (list.json().items as Array<{ id: string }>).map((item) => item.id);
    expect(ids).toContain(created.resource.id);
    expect(ids).not.toContain(privateRes.json().resource.id);
    expect(list.json().items[0]).not.toHaveProperty('snapshot');

    const privateAnon = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/resources/${privateRes.json().resource.id}`,
    });
    expect(privateAnon.statusCode).toBe(404);
  });

  it('檢核點 CRUD、自學進度、兩題回饋防灌水與信任等級', async () => {
    const author = await register('reviewauthor');
    const reviewer = await register('reviewer');
    const created = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '牛頓定律微課',
        resourceType: 'lesson_pack',
        licenseType: 'cc_by',
        visibility: 'public',
        copyrightDeclarations: declarations,
      },
    });
    const resourceId = created.json().resource.id as string;
    const cp = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/resources/${resourceId}/checkpoints`,
      headers: auth(author.token),
      payload: {
        triggerType: 'slide_index',
        triggerValue: 2,
        promptType: 'reflection',
        payload: { prompt: '你觀察到什麼？' },
      },
    });
    expect(cp.statusCode).toBe(201);
    const checkpointId = cp.json().checkpoint.id as string;
    const patched = await app.inject({
      method: 'PATCH',
      url: `/hub-api/v1/resources/${resourceId}/checkpoints/${checkpointId}`,
      headers: auth(author.token),
      payload: { triggerValue: 3 },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().checkpoint.triggerValue).toBe(3);

    const progress = await app.inject({
      method: 'PUT',
      url: `/hub-api/v1/resources/${resourceId}/progress`,
      headers: auth(reviewer.token),
      payload: { completedCheckpoints: [checkpointId], watchedSeconds: 120, notesText: '懂了' },
    });
    expect(progress.statusCode).toBe(200);
    expect(progress.json().progress.watchedSeconds).toBe(120);

    const review = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/resources/${resourceId}/reviews`,
      headers: auth(reviewer.token),
      payload: { easeScore: 5, fitLevel: 'general', classroomNote: '可以直接用', verifiedAdopted: true },
    });
    expect(review.statusCode).toBe(201);
    expect(review.json().trustTier).toBe('classroom_tested');
    const duplicate = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/resources/${resourceId}/reviews`,
      headers: auth(reviewer.token),
      payload: { easeScore: 1, fitLevel: 'remedial', classroomNote: '灌水' },
    });
    expect(duplicate.statusCode).toBe(409);
  });

  it('NotebookLM 匯出、閃卡 CSV、文字解析與媒體 ready 前 404', async () => {
    const author = await register('notebook');
    const created = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '光合作用教案',
        summary: '國中自然',
        resourceType: 'lesson_pack',
        licenseType: 'cc_by',
        visibility: 'public',
        copyrightDeclarations: declarations,
        embedUrl: 'https://phet.colorado.edu/sims/html/energy-skate-park/latest/energy-skate-park_zh_TW.html',
      },
    });
    const resourceId = created.json().resource.id as string;
    const versionId = created.json().versionId as string;
    const exported = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/resources/${resourceId}/notebooklm-export`,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.json().markdown).toContain('光合作用教案');
    expect(exported.json().referenceLinks.some((url: string) => url.includes('phet.colorado.edu'))).toBe(true);

    const flash = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/notebooklm/import-flashcards',
      payload: { csv: 'question,answer\n什麼是光反應？,發生在類囊體\n什麼是暗反應？,發生在基質' },
    });
    expect(flash.statusCode).toBe(200);
    expect(flash.json().cards.length).toBe(2);
    expect(flash.json().blocks[0].type).toBe('quiz');

    const parsed = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/notebooklm/parse-text',
      payload: {
        title: '學習指南',
        text: '# 重點\n光合作用需要光能。\n\n1. 葉綠體在哪裡？\nA. 細胞核\nB. 葉綠體\n答案：B',
      },
    });
    expect(parsed.statusCode).toBe(200);
    expect(parsed.json().source).toBe('deterministic');
    expect(parsed.json().blocks.some((block: { type: string }) => block.type === 'quiz')).toBe(true);
    expect(parsed.json().blocks.some((block: { type: string }) => block.type === 'presentation')).toBe(true);

    const mediaInit = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/init',
      headers: auth(author.token),
      payload: {
        versionId,
        assetType: 'audio_overview',
        filename: 'overview.mp3',
        contentType: 'audio/mpeg',
        sizeBytes: 1024,
      },
    });
    expect(mediaInit.statusCode).toBe(201);
    const assetId = mediaInit.json().assetId as string;
    const beforeReady = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/media/${assetId}/download`,
    });
    expect(beforeReady.statusCode).toBe(404);
    await pool.query(
      `UPDATE hub_media_assets SET scan_status = 'ready', clean_key = $2, exif_stripped = true WHERE id = $1`,
      [assetId, `hub-media/${assetId}/clean`],
    );
    const ready = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/media/${assetId}/download`,
    });
    expect(ready.statusCode).toBe(200);

    // P0-2：偽造 originalKey 回 400；私人資源媒體未登入 404、他人 403、作者 200；下架後 410。
    const other = await register('mediaother');
    const privateRes = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '私人媒體資源',
        resourceType: 'public_vod',
        licenseType: 'all_rights_reserved',
        visibility: 'private',
      },
    });
    expect(privateRes.statusCode).toBe(201);
    const privateVersionId = privateRes.json().versionId as string;
    const privateMedia = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/init',
      headers: auth(author.token),
      payload: {
        versionId: privateVersionId,
        assetType: 'audio_overview',
        filename: 'private.mp3',
        contentType: 'audio/mpeg',
      },
    });
    expect(privateMedia.statusCode).toBe(201);
    const privateAssetId = privateMedia.json().assetId as string;
    const originalKey = privateMedia.json().originalKey as string;
    const audioBytes = Buffer.from('ID3-fake-audio-bytes');
    const uploadRes = await app.inject({
      method: 'PUT',
      url: `/hub-api/v1/media/${privateAssetId}/upload`,
      headers: { ...auth(author.token), 'content-type': 'audio/mpeg' },
      payload: audioBytes,
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(Buffer.from(uploadedObjects.get(originalKey)!.body).equals(audioBytes)).toBe(true);
    expect(uploadedObjects.get(originalKey)?.contentType).toBe('audio/mpeg');
    const forgedFinalize = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/finalize',
      headers: auth(author.token),
      payload: { assetId: privateAssetId, originalKey: 'hub-media/attacker/override' },
    });
    expect(forgedFinalize.statusCode).toBe(400);
    const goodFinalize = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/finalize',
      headers: auth(author.token),
      payload: { assetId: privateAssetId, originalKey },
    });
    expect(goodFinalize.statusCode).toBe(200);
    await pool.query(
      `UPDATE hub_media_assets SET scan_status = 'ready', clean_key = $2 WHERE id = $1`,
      [privateAssetId, `hub-media/${privateAssetId}/clean`],
    );
    const anonPrivate = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/media/${privateAssetId}/download`,
    });
    expect([403, 404]).toContain(anonPrivate.statusCode);
    const otherPrivate = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/media/${privateAssetId}/download`,
      headers: auth(other.token),
    });
    expect([403, 404]).toContain(otherPrivate.statusCode);
    const ownerPrivate = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/media/${privateAssetId}/download`,
      headers: auth(author.token),
    });
    expect(ownerPrivate.statusCode).toBe(200);
    await pool.query("UPDATE hub_resources SET status = 'takedown' WHERE id = $1", [privateRes.json().resource.id]);
    const takenDownMedia = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/media/${privateAssetId}/download`,
      headers: auth(author.token),
    });
    expect([404, 410]).toContain(takenDownMedia.statusCode);
  });

  it('媒體位元組上傳：未登入 401、非作者 403、缺資產 404、空檔 400、未上傳不得 finalize', async () => {
    const author = await register('mediaupload');
    const other = await register('mediauploadother');
    const created = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '語音導覽上傳測試',
        resourceType: 'public_vod',
        licenseType: 'all_rights_reserved',
        visibility: 'private',
      },
    });
    expect(created.statusCode).toBe(201);
    const versionId = created.json().versionId as string;
    const init = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/init',
      headers: auth(author.token),
      payload: {
        versionId,
        assetType: 'audio_overview',
        filename: 'overview.mp3',
        contentType: 'audio/mpeg',
        sizeBytes: 6,
      },
    });
    expect(init.statusCode).toBe(201);
    const assetId = init.json().assetId as string;
    const originalKey = init.json().originalKey as string;
    expect(init.json().uploadUrl).toBe(`/hub-api/v1/media/${assetId}/upload`);

    const anon = await app.inject({
      method: 'PUT',
      url: `/hub-api/v1/media/${assetId}/upload`,
      headers: { 'content-type': 'audio/mpeg' },
      payload: Buffer.from('abcdef'),
    });
    expect(anon.statusCode).toBe(401);
    const notAuthor = await app.inject({
      method: 'PUT',
      url: `/hub-api/v1/media/${assetId}/upload`,
      headers: { ...auth(other.token), 'content-type': 'audio/mpeg' },
      payload: Buffer.from('abcdef'),
    });
    expect(notAuthor.statusCode).toBe(403);
    const missing = await app.inject({
      method: 'PUT',
      url: '/hub-api/v1/media/0194ffff-0000-7000-8000-000000000000/upload',
      headers: { ...auth(author.token), 'content-type': 'audio/mpeg' },
      payload: Buffer.from('abcdef'),
    });
    expect(missing.statusCode).toBe(404);
    const empty = await app.inject({
      method: 'PUT',
      url: `/hub-api/v1/media/${assetId}/upload`,
      headers: { ...auth(author.token), 'content-type': 'audio/mpeg' },
      payload: Buffer.alloc(0),
    });
    expect(empty.statusCode).toBe(400);
    const earlyFinalize = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/finalize',
      headers: auth(author.token),
      payload: { assetId, originalKey },
    });
    expect(earlyFinalize.statusCode).toBe(400);
    expect(uploadedObjects.has(originalKey)).toBe(false);

    const bytes = Buffer.from('abcdef');
    const uploaded = await app.inject({
      method: 'PUT',
      url: `/hub-api/v1/media/${assetId}/upload`,
      headers: { ...auth(author.token), 'content-type': 'audio/mpeg' },
      payload: bytes,
    });
    expect(uploaded.statusCode).toBe(200);
    expect(uploaded.json().uploaded).toBe(true);
    expect(Buffer.from(uploadedObjects.get(originalKey)!.body).equals(bytes)).toBe(true);
    const finalize = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/media/finalize',
      headers: auth(author.token),
      payload: { assetId, originalKey },
    });
    expect(finalize.statusCode).toBe(200);
    expect(finalize.json().asset.scanStatus).toBe('scanning');
  });

  it('便利貼、策展清單、佐證表與 Give-to-Get 點數', async () => {
    const author = await register('curator');
    const created = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '海洋酸化專題',
        resourceType: 'lesson_pack',
        licenseType: 'cc_by',
        visibility: 'public',
        copyrightDeclarations: declarations,
        plcName: '自然科共備社群',
        coAuthors: ['王老師', '陳老師'],
        linkedObservationCount: 2,
      },
    });
    const resourceId = created.json().resource.id as string;
    const bookmark = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bookmarks',
      headers: auth(author.token),
      payload: { resourceId, tagLabel: '期末用', tagColor: 'blue', personalNote: '適合複習' },
    });
    expect(bookmark.statusCode).toBe(201);
    const bookmarks = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/bookmarks',
      headers: auth(author.token),
    });
    expect(bookmarks.json().bookmarks.length).toBe(1);

    const collection = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/collections',
      headers: auth(author.token),
      payload: { title: '海洋主題策展', visibility: 'public' },
    });
    expect(collection.statusCode).toBe(201);
    const collectionId = collection.json().collection.id as string;
    const item = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/collections/${collectionId}/items`,
      headers: auth(author.token),
      payload: { resourceId, sortOrder: 1, curatorNote: '先看這份' },
    });
    expect(item.statusCode).toBe(201);
    const detail = await app.inject({ method: 'GET', url: `/hub-api/v1/collections/${collectionId}` });
    expect(detail.json().items.length).toBe(1);

    const report = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/creators/me/evidence-report',
      headers: auth(author.token),
    });
    expect(report.statusCode).toBe(200);
    expect(report.json().plcName).toBe('自然科共備社群');
    expect(report.json().linkedObservationCount).toBe(2);
    expect(report.json().markdown).toContain('108 課綱共備與公開授課佐證表');

    const credits = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/contributor-credits',
      headers: auth(author.token),
    });
    expect(credits.statusCode).toBe(200);
    expect(credits.json().total).toBeGreaterThanOrEqual(10);
  });

  it('第 90-4 條通知／取下／410／三次侵權停權／反通知與聯盟申請', async () => {
    const author = await register('takedownauthor');
    const admin = await register('admin', 'admin');
    const teacher = await register('teacher');
    const resourceIds: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/hub-api/v1/resources',
        headers: auth(author.token),
        payload: {
          title: `侵權測試資源 ${index}`,
          resourceType: 'lesson_pack',
          licenseType: 'cc_by',
          visibility: 'public',
          copyrightDeclarations: declarations,
        },
      });
      expect(res.statusCode).toBe(201);
      resourceIds.push(res.json().resource.id as string);
    }

    const notice = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/takedown-notices',
      payload: {
        resourceId: resourceIds[0],
        caseType: 'copyright',
        reporterEmail: 'rights@example.tw',
        reporterName: '權利人',
        claimDetail: '未經授權使用課本圖片',
      },
    });
    expect(notice.statusCode).toBe(201);
    const caseId = notice.json().case.id as string;

    const teacherList = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/admin/takedown-cases',
      headers: auth(teacher.token),
    });
    expect(teacherList.statusCode).toBe(403);

    const takenDown = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/admin/takedown-cases/${caseId}/take-down`,
      headers: auth(admin.token),
    });
    expect(takenDown.statusCode).toBe(200);
    expect(takenDown.json().author.infringementStrikes).toBe(1);
    const duplicateTakedown = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/admin/takedown-cases/${caseId}/take-down`,
      headers: auth(admin.token),
    });
    expect(duplicateTakedown.statusCode).toBe(409);
    const authorAfterDuplicate = await pool.query(
      'SELECT infringement_strikes FROM hub_users WHERE id = $1',
      [author.user.id],
    );
    expect(authorAfterDuplicate.rows[0]?.infringement_strikes).toBe(1);

    const detailGone = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/resources/${resourceIds[0]}`,
    });
    expect(detailGone.statusCode).toBe(410);
    const listAfter = await app.inject({ method: 'GET', url: '/hub-api/v1/resources?q=侵權測試資源' });
    expect((listAfter.json().items as Array<{ id: string }>).map((item) => item.id)).not.toContain(
      resourceIds[0],
    );

    const counter = await app.inject({
      method: 'POST',
      url: `/hub-api/v1/takedown-cases/${caseId}/counter-notice`,
      headers: auth(author.token),
      payload: { counterDetail: '此為自行繪製，未使用課本圖片' },
    });
    expect(counter.statusCode).toBe(200);
    expect(counter.json().case.status).toBe('counter_noticed');

    for (const resourceId of resourceIds.slice(1)) {
      const notice2 = await app.inject({
        method: 'POST',
        url: '/hub-api/v1/takedown-notices',
        payload: {
          resourceId,
          caseType: 'copyright',
          reporterEmail: 'rights@example.tw',
          reporterName: '權利人',
          claimDetail: '第二次與第三次通知',
        },
      });
      await app.inject({
        method: 'POST',
        url: `/hub-api/v1/admin/takedown-cases/${notice2.json().case.id}/take-down`,
        headers: auth(admin.token),
      });
    }
    const suspended = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '停權後公開',
        resourceType: 'lesson_pack',
        licenseType: 'cc_by',
        visibility: 'public',
        copyrightDeclarations: declarations,
      },
    });
    expect(suspended.statusCode).toBe(403);

    const partner = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/partner-applications',
      payload: {
        partnerType: 'county_node',
        orgName: '臺北市教網中心',
        countyCode: 'TPE',
        contactName: '林主任',
        contactEmail: `partner-${stamp}@example.tw`,
        subjectFocus: '自然科學',
      },
    });
    expect(partner.statusCode).toBe(201);
    const adminPartners = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/admin/partner-applications',
      headers: auth(admin.token),
    });
    expect(adminPartners.statusCode).toBe(200);
    expect(adminPartners.json().applications.length).toBeGreaterThan(0);
    const teacherPartners = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/admin/partner-applications',
      headers: auth(teacher.token),
    });
    expect(teacherPartners.statusCode).toBe(403);
  });

  it('P1-1：已斷鏈資源即使 trust_tier 較高也沉到底部', async () => {
    const author = await register('sortauthor');
    const healthy = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '排序測試健康資源',
        summary: 'sort-unique-key',
        resourceType: 'lesson_pack',
        licenseType: 'cc_by',
        visibility: 'public',
        copyrightDeclarations: declarations,
      },
    });
    const broken = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/resources',
      headers: auth(author.token),
      payload: {
        title: '排序測試斷鏈資源',
        summary: 'sort-unique-key',
        resourceType: 'interactive_video',
        licenseType: 'cc_by',
        visibility: 'public',
        embedUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        copyrightDeclarations: declarations,
      },
    });
    const brokenId = broken.json().resource.id as string;
    await pool.query("UPDATE hub_resources SET trust_tier = 'peer_verified' WHERE id = $1", [brokenId]);
    await pool.query("UPDATE hub_content_versions SET link_status = 'broken' WHERE resource_id = $1", [brokenId]);
    const list = await app.inject({
      method: 'GET',
      url: '/hub-api/v1/resources?q=sort-unique-key',
    });
    const ids = (list.json().items as Array<{ id: string }>).map((item) => item.id);
    expect(ids.indexOf(healthy.json().resource.id)).toBeLessThan(ids.indexOf(brokenId));
  });

  it('內部簽章橋接：驗簽、建立快照、版本讀取與 Fork 統計', async () => {
    const snapshot = {
      schemaVersion: 1,
      blocks: [{ id: 'b1', type: 'presentation', phase: 'in_class', order: 0, title: '橋接單元', curriculumCodes: [], payload: { slides: [{ title: '開場', markdown: '內容' }] } }],
    };
    const snapshotSignature = createHmac('sha256', BRIDGE_SECRET)
      .update(canonicalHubJson(snapshot))
      .digest('hex');
    const publishPayload = {
      authorEmail: `bridge-ok-${stamp}@example.tw`,
      authorDisplayName: '橋接老師',
      linkedSchoolOrgHash: 'hash-org-1',
      countyCode: 'TPE',
      title: '校內公開橋接單元',
      subject: '自然科學',
      gradeBand: '國中',
      resourceType: 'lesson_pack',
      licenseType: 'cc_by_nc_sa',
      snapshot,
      copyrightDeclarations: declarations,
    };
    const requestSignature = createHmac('sha256', BRIDGE_SECRET)
      .update(canonicalHubJson(publishPayload))
      .digest('hex');
    const bad = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bridge/publish',
      headers: { 'x-hub-signature': 'wrong' },
      payload: publishPayload,
    });
    expect(bad.statusCode).toBe(401);
    const tampered = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bridge/publish',
      headers: { 'x-hub-signature': requestSignature },
      payload: { ...publishPayload, licenseType: 'cc0' },
    });
    expect(tampered.statusCode).toBe(401);

    const published = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bridge/publish',
      headers: { 'x-hub-signature': requestSignature },
      payload: publishPayload,
    });
    expect(published.statusCode).toBe(201);
    const body = published.json() as { resourceId: string; versionId: string; provenanceSignature: string };
    expect(body.provenanceSignature).toBe(snapshotSignature);
    await pool.query(
      `INSERT INTO hub_users (id, email, password_hash, display_name, role)
       VALUES (gen_random_uuid(), $1, 'x', '橋接老師', 'creator') ON CONFLICT (email) DO NOTHING`,
      [`bridge-ok-${stamp}@example.tw`],
    );
    const versionIdSig = createHmac('sha256', BRIDGE_SECRET).update(canonicalHubJson(body.versionId)).digest('hex');
    const fetched = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/bridge/versions/${body.versionId}`,
      headers: { 'x-hub-signature': versionIdSig },
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json().version.provenanceSignature).toBe(snapshotSignature);

    const statsPayload = { versionId: body.versionId, linkedSchoolOrgHash: 'hash-org-1', countyCode: 'TPE' };
    const statsSig = createHmac('sha256', BRIDGE_SECRET).update(canonicalHubJson(statsPayload)).digest('hex');
    const stats = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bridge/fork-stats',
      headers: { 'x-hub-signature': statsSig },
      payload: statsPayload,
    });
    expect(stats.statusCode).toBe(200);
    expect(stats.json().forkCount).toBe(1);
    expect(stats.json().adoptedSchoolsCount).toBe(1);
    expect(stats.json().adoptedCountiesCount).toBe(1);
    const statsAgain = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bridge/fork-stats',
      headers: { 'x-hub-signature': statsSig },
      payload: statsPayload,
    });
    expect(statsAgain.statusCode).toBe(200);
    expect(statsAgain.json().forkCount).toBe(2);
    expect(statsAgain.json().adoptedSchoolsCount).toBe(1);
    expect(statsAgain.json().adoptedCountiesCount).toBe(1);

    // 已停權作者不可透過橋接繞過封鎖
    await pool.query('UPDATE hub_users SET publishing_suspended = true WHERE email = $1', [
      publishPayload.authorEmail,
    ]);
    const suspendedPayload = { ...publishPayload, title: '停權後橋接' };
    const suspendedSig = createHmac('sha256', BRIDGE_SECRET)
      .update(canonicalHubJson(suspendedPayload))
      .digest('hex');
    const suspended = await app.inject({
      method: 'POST',
      url: '/hub-api/v1/bridge/publish',
      headers: { 'x-hub-signature': suspendedSig },
      payload: suspendedPayload,
    });
    expect(suspended.statusCode).toBe(403);

    // 已下架版本禁止再被讀取／Fork
    await pool.query("UPDATE hub_content_versions SET status = 'takedown' WHERE id = $1", [body.versionId]);
    const gone = await app.inject({
      method: 'GET',
      url: `/hub-api/v1/bridge/versions/${body.versionId}`,
      headers: { 'x-hub-signature': versionIdSig },
    });
    expect(gone.statusCode).toBe(410);

    const authorRow = await pool.query('SELECT id FROM hub_users WHERE email = $1', [`bridge-ok-${stamp}@example.tw`]);
    if (authorRow.rows[0]) createdUserIds.push(authorRow.rows[0].id as string);
    createdEmails.push(`bridge-ok-${stamp}@example.tw`);
  });
});
