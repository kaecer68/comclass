import { afterAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import { createDb, mediaAssets, users, withTenantContext } from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function presentationAst(blockId: string, title: string) {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id: blockId,
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title,
        curriculumCodes: [],
        payload: { slides: [{ title, markdown: '內容' }] },
      },
    ],
  };
}

describe('M7.8 R2：共用白板、旁聽唯讀、匯出歸檔與推薦公開課', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const media = {
    async putObject(_input: { key: string; body: Buffer; mimeType: string }) {
      return undefined;
    },
    async createUpload({ assetId }: { assetId: string }) {
      return {
        key: `uploads/test/${assetId}`,
        uploadUrl: `https://s3.test/${assetId}`,
        expiresInSeconds: 300,
      };
    },
    async createDownload(key: string) {
      return `https://s3.test/${key}?signed=1`;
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
    async enqueue() {
      return undefined;
    },
    async close() {},
  };
  const app = buildApiApp({ db, jwtSecret: SECRET, media });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('跑完 R2 後端整合閉環', async () => {
    const stamp = Date.now();
    const regA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'R2 甲校',
        orgSlug: `r2-a-${stamp}`,
        email: `r2-a-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '甲校老師',
      },
    });
    expect(regA.statusCode).toBe(201);
    const a = regA.json();
    const ha = { authorization: `Bearer ${a.token}` };

    const regB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: 'R2 乙校',
        orgSlug: `r2-b-${stamp}`,
        email: `r2-b-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: '乙校老師',
      },
    });
    const b = regB.json();
    const hb = { authorization: `Bearer ${b.token}` };

    const courseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: ha,
      payload: { name: '國一仁班', subject: '自然科學', gradeBand: '國中', academicTerm: '115上' },
    });
    const course = courseRes.json();

    const stuRows = await withTenantContext(db, { orgId: a.user.orgId, userId: a.user.id }, (tx) =>
      tx
        .insert(users)
        .values({
          orgId: a.user.orgId,
          email: `r2-stu-${stamp}@edu.tw`,
          displayName: '甲校學生',
          role: 'student',
        })
        .returning(),
    );
    const stu = stuRows[0]!;
    const stuToken = await signToken({ sub: stu.id, orgId: a.user.orgId, role: 'student' }, SECRET);
    const hs = { authorization: `Bearer ${stuToken}` };
    const enroll = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: hs,
      payload: { enrollCode: course.enrollCode },
    });
    expect(enroll.statusCode).toBe(200);

    // 純簡報教案（無 whiteboard 區塊）也必須能從工具列開啟課堂共用白板
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: ha,
      payload: {
        title: '純簡報公開課',
        subject: '自然科學',
        gradeBand: '國中',
        visibility: 'public',
        ast: presentationAst('01940000-0000-7000-8000-0000000000b1', '簡報'),
      },
    });
    const lesson = lessonRes.json();
    const liveRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: ha,
      payload: {
        lessonId: lesson.id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'online',
        auditPolicy: 'code_required',
      },
    });
    expect(liveRes.statusCode).toBe(201);
    const live = liveRes.json();
    expect(live.deliveryMode).toBe('online');
    expect(live.auditPolicy).toBe('code_required');

    const teacherBoards = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/whiteboards`,
      headers: { authorization: `Bearer ${live.wsToken}` },
    });
    expect(teacherBoards.statusCode).toBe(200);
    const sharedDoc = teacherBoards
      .json()
      .documents.find((doc: { blockId: string }) => doc.blockId === 'session');
    expect(sharedDoc).toMatchObject({ scope: 'class', scopeId: '', readOnly: false });
    expect(sharedDoc.documentName).toBe(`wb:${live.sessionId}:session:class:`);

    const auditRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/audit`,
      payload: { code: live.auditCode, displayName: '外校旁聽' },
    });
    expect(auditRes.statusCode).toBe(200);
    const observerBoards = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/whiteboards`,
      headers: { authorization: `Bearer ${auditRes.json().wsToken}` },
    });
    expect(observerBoards.statusCode).toBe(200);
    expect(observerBoards.json().groups).toEqual([]);
    expect(observerBoards.json().documents).toHaveLength(1);
    expect(observerBoards.json().documents[0]).toMatchObject({
      blockId: 'session',
      scope: 'class',
      readOnly: true,
    });

    // 登入學生 JWT 也可讀取全班白板目錄（供歷史板書回顧）
    const studentBoards = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/whiteboards`,
      headers: hs,
    });
    expect(studentBoards.statusCode).toBe(200);
    expect(studentBoards.json().documents.some((doc: { scope: string }) => doc.scope === 'class')).toBe(true);

    // 白板匯出：學生不可匯出；PDF 必須標記 whiteboard_export；完成後可在課堂紀錄查到
    const stuEnter = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${live.sessionId}/enter`,
      headers: hs,
    });
    expect(stuEnter.statusCode).toBe(200);
    const stuExport = await app.inject({
      method: 'POST',
      url: '/api/v1/media/uploads',
      headers: { authorization: `Bearer ${stuEnter.json().wsToken}` },
      payload: {
        sessionId: live.sessionId,
        fileName: 'board.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        purpose: 'whiteboard_export',
      },
    });
    expect(stuExport.statusCode).toBe(403);

    const pdfAsAttachment = await app.inject({
      method: 'POST',
      url: '/api/v1/media/uploads',
      headers: { authorization: `Bearer ${live.wsToken}` },
      payload: {
        sessionId: live.sessionId,
        fileName: 'board.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        purpose: 'attachment',
      },
    });
    expect(pdfAsAttachment.statusCode).toBe(400);

    const pdfExport = await app.inject({
      method: 'POST',
      url: '/api/v1/media/uploads',
      headers: { authorization: `Bearer ${live.wsToken}` },
      payload: {
        sessionId: live.sessionId,
        fileName: 'board.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
        purpose: 'whiteboard_export',
        caption: '第 1–2 頁板書 PDF',
      },
    });
    expect(pdfExport.statusCode).toBe(201);
    const pdfAssetId = pdfExport.json().assetId;
    await withTenantContext(db, { orgId: a.user.orgId, userId: null }, (tx) =>
      tx
        .update(mediaAssets)
        .set({ status: 'ready', s3Key: `whiteboard/${pdfAssetId}.pdf`, sizeBytes: 2048 })
        .where(and(eq(mediaAssets.id, pdfAssetId), eq(mediaAssets.orgId, a.user.orgId))),
    );
    const exportsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${live.sessionId}/whiteboard-exports`,
      headers: ha,
    });
    expect(exportsRes.statusCode).toBe(200);
    expect(exportsRes.json().exports).toHaveLength(1);
    expect(exportsRes.json().exports[0]).toMatchObject({
      id: pdfAssetId,
      mimeType: 'application/pdf',
      title: '第 1–2 頁板書 PDF',
    });
    expect(exportsRes.json().exports[0].downloadUrl).toContain('signed=1');

    // 乙校公開教案：同學科＋同學段＋受限旁聽線上課，應排在推薦第一筆
    const bCourse = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: hb,
      payload: { name: '乙校國一班', subject: '自然科學', gradeBand: '國中', academicTerm: '115上' },
    });
    const bArt = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: hb,
      payload: {
        title: '乙校美術公開課',
        subject: '美術',
        gradeBand: '高中',
        visibility: 'public',
        ast: presentationAst('01940000-0000-7000-8000-0000000000b2', '美術'),
      },
    });
    expect(bArt.statusCode).toBe(201);
    const bScience = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: hb,
      payload: {
        title: '乙校自然公開課：電與磁',
        subject: '自然科學',
        gradeBand: '國中',
        visibility: 'public',
        ast: presentationAst('01940000-0000-7000-8000-0000000000b3', '電與磁'),
      },
    });
    const bScienceLesson = bScience.json();
    const bLive = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: hb,
      payload: {
        lessonId: bScienceLesson.id,
        courseId: bCourse.json().id,
        startMode: 'live',
        deliveryMode: 'online',
        auditPolicy: 'code_required',
      },
    });
    expect(bLive.statusCode).toBe(201);

    const rec = await app.inject({
      method: 'GET',
      url: '/api/v1/me/recommended-lessons?limit=5',
      headers: hs,
    });
    expect(rec.statusCode).toBe(200);
    const items = rec.json().items;
    expect(items[0]).toMatchObject({
      lessonId: bScienceLesson.id,
      matchReason: 'same_subject',
      matchLabel: '同學科推薦・自然科學',
      liveSession: {
        sessionId: bLive.json().sessionId,
        status: 'live',
        deliveryMode: 'online',
        auditPolicy: 'code_required',
        auditRequired: true,
      },
    });
    // 已參與過的甲校教案不重複推薦
    expect(items.some((item: { lessonId: string }) => item.lessonId === lesson.id)).toBe(false);

    // 關閉 ai_tutor 模組開關後，推薦端點回空清單
    const disableAi = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: ha,
      payload: { defaultModuleFlags: { ai_tutor: false } },
    });
    expect(disableAi.statusCode).toBe(200);
    const recOff = await app.inject({
      method: 'GET',
      url: '/api/v1/me/recommended-lessons',
      headers: hs,
    });
    expect(recOff.statusCode).toBe(200);
    expect(recOff.json().items).toEqual([]);
  });
});
