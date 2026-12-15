import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  aiArtifactExports,
  aiArtifacts,
  auditLogs,
  createDb,
  moduleFlags,
  organizations,
  parentStudentLinks,
  users,
  withTenantContext,
} from '@comclass/db';
import { buildApiApp } from '../app.js';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function lessonAst() {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id: '01971000-0000-7000-8000-0000000000b1',
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: '電與磁導入',
        curriculumCodes: ['Je-Ⅳ-1'],
        payload: { slides: [{ title: '電與磁', markdown: '內容' }] },
      },
    ],
  };
}

const portfolioContent = {
  version: 1,
  title: '電與磁 學習歷程',
  lessonTitle: '電與磁',
  subject: '自然科學',
  gradeBand: '國中',
  curriculumCodes: ['Je-Ⅳ-1'],
  summary: '本堂課完成電與磁探究。',
  inquiryTopics: ['磁場觀察'],
  representativeWorks: [
    { kind: 'reflection', blockId: 'b3', title: '觀察反思', excerpt: '我觀察到磁場。' },
  ],
  sharedClassWorks: [],
  reflectionExcerpts: ['我觀察到磁場。'],
  makeupCompletion: [],
};

const rubricContent = {
  version: 1,
  criteria: [
    {
      code: 'Je-Ⅳ-1',
      label: '磁場觀察',
      evidence: '完成反思紀錄',
      descriptiveLevel: 'developing',
    },
  ],
  summary: '完成一項觀察整理。',
};

const transparency = {
  policyVersion: 'transparency-v1',
  aiDialogueCount: 2,
  guidedCount: 1,
  selfRevisionCount: 1,
  explanations: {
    dialogue: '本堂課與 AI 助教對話 2 次。',
    guided: '其中 1 次由 AI 引導思考步驟。',
    revision: '你自主修改答案 1 次。',
  },
};

function parentContent(childDisplayName: string) {
  return {
    version: 1,
    childDisplayName,
    periodLabel: '2026-12-15 課堂',
    weekTheme: '電與磁探究',
    inquiryTopics: ['磁場觀察'],
    representativeWorks: [
      { kind: 'reflection', title: '觀察反思', excerpt: '我觀察到磁場。' },
    ],
    growthHighlights: ['完成 1 則反思記錄'],
    transparency,
  };
}

describe('M8A 學習歷程硬閘門 API（Task 5）', () => {
  const dbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgres://comclass_app:comclass_app@localhost:5432/comclass_test';
  const { db, pool } = createDb(dbUrl);
  const enqueuedArtifacts: Array<{ orgId: string; sessionId: string }> = [];
  const enqueuedExports: Array<{ orgId: string; exportId: string }> = [];
  const media = {
    async putObject() {},
    async createUpload({ assetId }: { assetId: string }) {
      return { key: `uploads/test/${assetId}`, uploadUrl: `https://s3.test/${assetId}`, expiresInSeconds: 300 };
    },
    async createDownload(key: string) {
      return `https://s3.test/${key}?signed=1`;
    },
    async putTempObject() {},
    async getTempObject() {
      return Buffer.alloc(0);
    },
    async deleteTempObjects() {},
    async listTempKeys() {
      return [];
    },
    async enqueue() {},
    async close() {},
  };
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    media,
    enqueueArtifacts: async (input) => {
      enqueuedArtifacts.push(input);
    },
    enqueueArtifactExport: async (input) => {
      enqueuedExports.push(input);
    },
  });
  const createdOrgIds: string[] = [];
  afterAll(async () => {
    for (const orgId of createdOrgIds) {
      await withTenantContext(db, { orgId, userId: null }, async (tx) => {
        await tx.delete(organizations).where(eq(organizations.id, orgId));
      }).catch(() => undefined);
    }
    await app.close();
    await pool.end();
  });

  async function registerOrg(suffix: string) {
    const stamp = `${Date.now()}-${suffix}-${Math.random().toString(36).slice(2, 6)}`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `M8A 學校 ${suffix}`,
        orgSlug: `m8a-${stamp.toLowerCase()}`,
        email: `m8a-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `老師-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    createdOrgIds.push(body.user.orgId as string);
    return { token: body.token as string, orgId: body.user.orgId as string, userId: body.user.id as string };
  }

  async function createUser(orgId: string, role: 'student' | 'parent', name: string) {
    const id = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.insert(users).values({
        id,
        orgId,
        email: `${id}@m8a.api`,
        displayName: name,
        role,
      }),
    );
    const token = await signToken({ sub: id, orgId, role }, SECRET);
    return { id, token };
  }

  async function createEndedSession(teacher: { token: string; orgId: string }, title: string) {
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: { authorization: `Bearer ${teacher.token}` },
      payload: {
        title,
        subject: '自然科學',
        gradeBand: '國中',
        ast: lessonAst(),
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    const lessonId = lessonRes.json().id as string;
    const sessRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { authorization: `Bearer ${teacher.token}` },
      payload: { lessonId, startMode: 'live' },
    });
    expect(sessRes.statusCode).toBe(201);
    const sessionId = sessRes.json().sessionId as string;
    const endRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/end`,
      headers: { authorization: `Bearer ${teacher.token}` },
    });
    expect(endRes.statusCode).toBe(200);
    return { sessionId, lessonId };
  }

  async function seedArtifacts(
    orgId: string,
    teacherId: string,
    sessionId: string,
    studentId: string,
    studentDisplayName: string,
  ) {
    const rows = await withTenantContext(db, { orgId, userId: teacherId }, (tx) =>
      tx
        .insert(aiArtifacts)
        .values([
          {
            orgId,
            sessionId,
            studentUserId: studentId,
            artifactType: 'portfolio_draft',
            status: 'draft',
            contentJson: portfolioContent,
          },
          {
            orgId,
            sessionId,
            studentUserId: studentId,
            artifactType: 'rubric_assessment',
            status: 'draft',
            contentJson: rubricContent,
          },
          {
            orgId,
            sessionId,
            studentUserId: studentId,
            artifactType: 'parent_report',
            status: 'draft',
            contentJson: parentContent(studentDisplayName),
            transparencyJson: transparency,
          },
        ])
        .returning(),
    );
    const byType = new Map(rows.map((row) => [row.artifactType, row]));
    return {
      portfolio: byType.get('portfolio_draft')!,
      rubric: byType.get('rubric_assessment')!,
      parent: byType.get('parent_report')!,
    };
  }

  it('完整硬閘門流程：0 洩漏→核准→編輯重置→發布→家長/學生→透明度隱藏→跨租戶→匯出→學校總覽', async () => {
    const teacher = await registerOrg('A');
    const teacherH = { authorization: `Bearer ${teacher.token}` };
    const student = await createUser(teacher.orgId, 'student', '小華');
    const studentH = { authorization: `Bearer ${student.token}` };
    const parent = await createUser(teacher.orgId, 'parent', '小華家長');
    const parentH = { authorization: `Bearer ${parent.token}` };
    const parent2 = await createUser(teacher.orgId, 'parent', '另一位家長');
    const parent2H = { authorization: `Bearer ${parent2.token}` };
    const otherTeacher = await registerOrg('B');
    const otherH = { authorization: `Bearer ${otherTeacher.token}` };

    await withTenantContext(db, { orgId: teacher.orgId, userId: null }, async (tx) => {
      await tx.insert(parentStudentLinks).values([
        {
          orgId: teacher.orgId,
          parentUserId: parent.id,
          studentUserId: student.id,
          status: 'approved',
          approvedBy: teacher.userId,
          approvedAt: new Date(),
        },
      ]);
      await tx.insert(moduleFlags).values({
        orgId: teacher.orgId,
        scope: 'org',
        flags: { portfolio_draft: true, parent_digest: true },
      });
    });

    const { sessionId } = await createEndedSession(teacher, '電與磁');
    expect(enqueuedArtifacts.some((item) => item.sessionId === sessionId)).toBe(true);
    const generate = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/portfolio/generate`,
      headers: teacherH,
    });
    expect(generate.statusCode).toBe(202);
    const generateByStudent = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/portfolio/generate`,
      headers: studentH,
    });
    expect(generateByStudent.statusCode).toBe(403);

    const seeded = await seedArtifacts(
      teacher.orgId,
      teacher.userId,
      sessionId,
      student.id,
      '小華',
    );

    // 教師清單
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/sessions/${sessionId}/artifacts`,
      headers: teacherH,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().artifacts).toHaveLength(3);
    expect(listRes.json().artifacts[0]).not.toHaveProperty('content');

    // 別人看不到
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/sessions/${sessionId}/artifacts`,
          headers: studentH,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/artifacts/${seeded.parent.id}`,
          headers: otherH,
        })
      ).statusCode,
    ).toBe(404);

    // 未核准 0 洩漏：家長與學生
    const parentBefore = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports?studentUserId=${student.id}`,
      headers: parentH,
    });
    expect(parentBefore.statusCode).toBe(200);
    expect(parentBefore.json().items).toEqual([]);
    const parentDetailBefore = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports/${seeded.parent.id}`,
      headers: parentH,
    });
    expect(parentDetailBefore.statusCode).toBe(404);
    const studentBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/me/portfolio',
      headers: studentH,
    });
    expect(studentBefore.statusCode).toBe(200);
    expect(studentBefore.json().items).toEqual([]);
    const studentDraftExport = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.portfolio.id}/exports`,
      headers: studentH,
      payload: { format: 'pdf' },
    });
    expect(studentDraftExport.statusCode).toBe(404);
    // 未核准親子連結
    const unlinked = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports?studentUserId=${student.id}`,
      headers: parent2H,
    });
    expect(unlinked.statusCode).toBe(403);

    // 核准 parent_report：仍不外洩
    const approveParent = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/approve`,
      headers: teacherH,
    });
    expect(approveParent.statusCode).toBe(200);
    expect(approveParent.json().status).toBe('teacher_approved');
    const approveAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/approve`,
      headers: teacherH,
    });
    expect(approveAgain.statusCode).toBe(409);
    const parentApprovedOnly = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports?studentUserId=${student.id}`,
      headers: parentH,
    });
    expect(parentApprovedOnly.json().items).toEqual([]);

    // 編輯 teacher_approved 內容 → 同交易重置 draft
    const edit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/artifacts/${seeded.parent.id}`,
      headers: teacherH,
      payload: {
        content: {
          ...parentContent('小華'),
          growthHighlights: ['完成 2 則反思記錄'],
        },
      },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json().status).toBe('draft');
    expect(edit.json().approvedAt).toBeNull();
    // 壞內容驗證
    const badEdit = await app.inject({
      method: 'PATCH',
      url: `/api/v1/artifacts/${seeded.parent.id}`,
      headers: teacherH,
      payload: {
        content: { ...parentContent('小華'), weekTheme: '表現優秀' },
      },
    });
    expect(badEdit.statusCode).toBe(400);

    // 再次核准 → 發布
    const reApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/approve`,
      headers: teacherH,
    });
    expect(reApprove.statusCode).toBe(200);
    const publish = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/publish`,
      headers: teacherH,
    });
    expect(publish.statusCode).toBe(200);
    expect(publish.json().status).toBe('published');

    // 家長看到已發布、投影 DTO 不含 generationMode/model
    const parentAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports?studentUserId=${student.id}`,
      headers: parentH,
    });
    expect(parentAfter.statusCode).toBe(200);
    expect(parentAfter.json().items).toHaveLength(1);
    const item = parentAfter.json().items[0];
    expect(item).toMatchObject({
      id: seeded.parent.id,
      childDisplayName: '小華',
      weekTheme: '電與磁探究',
      growthHighlights: ['完成 2 則反思記錄'],
    });
    expect(item).not.toHaveProperty('generationMode');
    expect(item).not.toHaveProperty('model');
    expect(item.transparency).toMatchObject({ aiDialogueCount: 2, guidedCount: 1, selfRevisionCount: 1 });
    expect(JSON.stringify(parentAfter.json())).not.toContain('依賴');

    // 已發布不可編輯、不可退回
    const editPublished = await app.inject({
      method: 'PATCH',
      url: `/api/v1/artifacts/${seeded.parent.id}`,
      headers: teacherH,
      payload: { transparencyHidden: true },
    });
    expect(editPublished.statusCode).toBe(403);
    const returnPublished = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/return`,
      headers: teacherH,
      payload: { note: '試退回' },
    });
    expect(returnPublished.statusCode).toBe(409);

    // 學生歷程發布流程
    for (const artifact of [seeded.portfolio, seeded.rubric]) {
      const approve = await app.inject({
        method: 'POST',
        url: `/api/v1/artifacts/${artifact.id}/approve`,
        headers: teacherH,
      });
      expect(approve.statusCode).toBe(200);
      const pub = await app.inject({
        method: 'POST',
        url: `/api/v1/artifacts/${artifact.id}/publish`,
        headers: teacherH,
      });
      expect(pub.statusCode).toBe(200);
    }
    const studentAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/me/portfolio',
      headers: studentH,
    });
    expect(studentAfter.statusCode).toBe(200);
    expect(studentAfter.json().items).toHaveLength(1);
    expect(studentAfter.json().items[0]).toMatchObject({
      id: seeded.portfolio.id,
      lessonTitle: '電與磁',
    });
    expect(studentAfter.json().items[0].rubric).toMatchObject({ summary: '完成一項觀察整理。' });

    // 匯出：教師可、已發布家長可
    const teacherExport = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/exports`,
      headers: teacherH,
      payload: { format: 'pdf' },
    });
    expect(teacherExport.statusCode).toBe(202);
    expect(teacherExport.json().status).toBe('queued');
    expect(enqueuedExports.length).toBe(1);
    const parentExport = await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded.parent.id}/exports`,
      headers: parentH,
      payload: { format: 'moe_summary' },
    });
    expect(parentExport.statusCode).toBe(202);

    // 模擬 worker 完成匯出
    const exportId = teacherExport.json().id as string;
    await withTenantContext(db, { orgId: teacher.orgId, userId: null }, (tx) =>
      tx
        .update(aiArtifactExports)
        .set({ status: 'ready', s3Key: `artifacts/${exportId}.pdf`, sizeBytes: 1024 })
        .where(eq(aiArtifactExports.id, exportId)),
    );
    const exportsList = await app.inject({
      method: 'GET',
      url: `/api/v1/artifacts/${seeded.parent.id}/exports`,
      headers: teacherH,
    });
    expect(exportsList.statusCode).toBe(200);
    const readyExp = exportsList.json().exports.find((e: { id: string }) => e.id === exportId);
    expect(readyExp.status).toBe('ready');
    expect(readyExp.downloadUrl).toContain('signed=1');
    const download = await app.inject({
      method: 'GET',
      url: `/api/v1/artifact-exports/${exportId}/download`,
      headers: parentH,
    });
    expect(download.statusCode).toBe(200);
    expect(download.json().url).toContain('signed=1');

    // 學校治理總覽
    const overview = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/portfolios/overview',
      headers: teacherH,
    });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().totals.published).toBeGreaterThanOrEqual(3);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/admin/portfolios/overview',
          headers: studentH,
        })
      ).statusCode,
    ).toBe(403);

    // 審計軌跡存在
    const audits = await withTenantContext(db, { orgId: teacher.orgId, userId: teacher.userId }, (tx) =>
      tx
        .select({ action: auditLogs.action })
        .from(auditLogs)
        .where(and(eq(auditLogs.orgId, teacher.orgId), eq(auditLogs.targetType, 'ai_artifact'))),
    );
    const actions = new Set(audits.map((row) => row.action));
    expect(actions.has('artifact.approved')).toBe(true);
    expect(actions.has('artifact.published')).toBe(true);
    expect(actions.has('artifact.edited')).toBe(true);

    // 透明度隱藏（用第二位學生建立獨立報告）
    const student2 = await createUser(teacher.orgId, 'student', '小明');
    const { sessionId: session2 } = await createEndedSession(teacher, '電與磁二');
    const seeded2 = await seedArtifacts(
      teacher.orgId,
      teacher.userId,
      session2,
      student2.id,
      '小明',
    );
    const hide = await app.inject({
      method: 'PATCH',
      url: `/api/v1/artifacts/${seeded2.parent.id}`,
      headers: teacherH,
      payload: { transparencyHidden: true },
    });
    expect(hide.statusCode).toBe(200);
    expect(hide.json().transparencyHidden).toBe(true);
    await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded2.parent.id}/approve`,
      headers: teacherH,
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/artifacts/${seeded2.parent.id}/publish`,
      headers: teacherH,
    });
    // 需要把 parent2 連結到 student2 才能查
    await withTenantContext(db, { orgId: teacher.orgId, userId: null }, (tx) =>
      tx.insert(parentStudentLinks).values({
        orgId: teacher.orgId,
        parentUserId: parent2.id,
        studentUserId: student2.id,
        status: 'approved',
        approvedBy: teacher.userId,
        approvedAt: new Date(),
      }),
    );
    const parentHidden = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports?studentUserId=${student2.id}`,
      headers: parent2H,
    });
    expect(parentHidden.statusCode).toBe(200);
    expect(parentHidden.json().items).toHaveLength(1);
    expect(parentHidden.json().items[0]).not.toHaveProperty('transparency');
    expect(JSON.stringify(parentHidden.json().items[0])).not.toContain('AI 助教');

    // 模組開關關閉 → 學生與家長都拿不到 items
    const disableFlags = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: teacherH,
      payload: { defaultModuleFlags: { portfolio_draft: false, parent_digest: false } },
    });
    expect(disableFlags.statusCode).toBe(200);
    const studentOff = await app.inject({
      method: 'GET',
      url: '/api/v1/me/portfolio',
      headers: studentH,
    });
    expect(studentOff.statusCode).toBe(200);
    expect(studentOff.json().items).toEqual([]);
    expect(studentOff.json().enabled).toBe(false);
    const parentOff = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/reports?studentUserId=${student.id}`,
      headers: parentH,
    });
    expect(parentOff.statusCode).toBe(200);
    expect(parentOff.json().items).toEqual([]);
  });
});
