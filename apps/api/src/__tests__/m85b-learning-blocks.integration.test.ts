import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  aiArtifacts,
  aiAuditEvents,
  courseEnrollments,
  courses,
  createDb,
  errorNotebookEntries,
  errorNotebookPrintExports,
  lessons,
  organizations,
  selfDirectedExports,
  selfDirectedLogs,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function lessonAst() {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id: '01971000-0000-7000-8000-0000000000d1',
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: 'M8.5-B 測試課',
        curriculumCodes: [],
        payload: { slides: [{ title: '測試', markdown: 'x' }] },
      },
    ],
  };
}

describe('M8.5-B 自主學習、錯題本、自我評測與隱私投影 API', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const photoJobs: Array<{ orgId: string; scope: string; recordId: string }> = [];
  const exportJobs: Array<{ orgId: string; exportId: string }> = [];
  const printJobs: Array<{ orgId: string; exportId: string }> = [];
  const downloadCalls: Array<{ key: string; fileName?: string }> = [];
  let llmEnabled = false;
  let llmResponse: string | null = null;
  let llmCalls = 0;
  const media = {
    async putObject() {},
    async createUpload({ assetId }: { assetId: string }) {
      return { key: `uploads/test/${assetId}`, uploadUrl: `https://s3.test/${assetId}`, expiresInSeconds: 300 };
    },
    async createLearningBlockUpload({
      orgId,
      scope,
      itemId,
    }: {
      orgId: string;
      scope: string;
      itemId: string;
    }) {
      return {
        key: `quarantine/learning-blocks/${orgId}/${scope}/${itemId}`,
        uploadUrl: `https://s3.test/learning-blocks/${itemId}`,
        expiresInSeconds: 300,
      };
    },
    async createDownload(key: string, fileName?: string) {
      downloadCalls.push({ key, fileName });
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
  const llm = {
    model: 'test-llm',
    async chat() {
      llmCalls += 1;
      return llmEnabled ? llmResponse : null;
    },
    async chatWithModel() {
      llmCalls += 1;
      return llmEnabled ? llmResponse : null;
    },
  };
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    media,
    llm,
    enqueueLearningBlockPhoto: async (input) => {
      photoJobs.push(input);
    },
    enqueueSelfDirectedExport: async (input) => {
      exportJobs.push(input);
    },
    enqueueErrorPrintExport: async (input) => {
      printJobs.push(input);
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
        orgName: `學習學校 ${suffix}`,
        orgSlug: `m85b-${stamp.toLowerCase()}`,
        email: `m85b-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `管理員-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    createdOrgIds.push(body.user.orgId as string);
    return {
      orgId: body.user.orgId as string,
      adminId: body.user.id as string,
      adminToken: body.token as string,
      adminHeaders: { authorization: `Bearer ${body.token}` },
    };
  }

  async function createUser(orgId: string, role: 'teacher' | 'student' | 'parent', name: string) {
    const id = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.insert(users).values({
        id,
        orgId,
        email: `${id}@m85b.test`,
        displayName: name,
        role,
      });
    });
    const token = await signToken({ sub: id, orgId, role }, SECRET);
    return { id, email: `${id}@m85b.test`, token, headers: { authorization: `Bearer ${token}` } };
  }

  async function setupWorld(prefix: string, studentCount = 2) {
    const org = await registerOrg(prefix);
    const teacher = await createUser(org.orgId, 'teacher', '林老師');
    const students: Array<{ id: string; email: string; token: string; headers: Record<string, string> }> = [];
    for (let i = 0; i < studentCount; i += 1) {
      students.push(await createUser(org.orgId, 'student', `學生${i + 1}`));
    }
    const parent = await createUser(org.orgId, 'parent', '家長一');
    const courseId = randomUUID();
    await withTenantContext(db, { orgId: org.orgId, userId: teacher.id }, async (tx) => {
      await tx.insert(courses).values({
        id: courseId,
        orgId: org.orgId,
        name: `高二乙班 ${prefix}`,
        subject: '數學',
        gradeBand: '高中',
        academicTerm: '115上',
        enrollCode: `M85B${courseId.slice(0, 6).toUpperCase()}`,
        createdBy: teacher.id,
      });
      await tx.insert(courseEnrollments).values([
        { orgId: org.orgId, courseId, userId: teacher.id, courseRole: 'teacher' },
        ...students.map((student) => ({
          orgId: org.orgId,
          courseId,
          userId: student.id,
          courseRole: 'student' as const,
        })),
      ]);
    });
    const flags = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: org.adminHeaders,
      payload: {
        defaultModuleFlags: {
          self_directed_plan: true,
          self_assessment_errorlog: true,
          ai_tutor: true,
          portfolio_draft: true,
          parent_digest: true,
        },
      },
    });
    expect(flags.statusCode).toBe(200);
    return { org, teacher, students, parent, course: { id: courseId } };
  }

  async function createPlan(
    student: { headers: Record<string, string> },
    courseId: string,
    extra: Record<string, unknown> = {},
  ) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/student/self-directed/plans',
      headers: student.headers,
      payload: {
        courseId,
        academicTerm: '115上',
        category: 'coding',
        title: '校園氣象資料小工具',
        motivation: '想看懂每天空氣品質變化',
        targetHours: 18,
        milestones: [
          { title: '階段一：起步準備', weeks: '第 1–3 週', hours: 3, description: '安裝工具' },
        ],
        submit: true,
        ...extra,
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  async function markLogReady(orgId: string, logId: string) {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(selfDirectedLogs)
        .set({
          scanStatus: 'ready',
          s3Key: `learning-blocks/${orgId}/self-directed/${logId}`,
          contentSha256: 'a'.repeat(64),
          exifStripped: true,
          scannedAt: new Date(),
          originalKey: null,
        })
        .where(eq(selfDirectedLogs.id, logId));
    });
  }

  async function markErrorReady(orgId: string, entryId: string) {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(errorNotebookEntries)
        .set({
          scanStatus: 'ready',
          s3Key: `learning-blocks/${orgId}/error-notebook/${entryId}`,
          contentSha256: 'b'.repeat(64),
          exifStripped: true,
          scannedAt: new Date(),
          originalKey: null,
        })
        .where(eq(errorNotebookEntries.id, entryId));
    });
  }

  it('自主學習計畫生命週期、AI 拆解降級、期中調整與教師指導雷達', async () => {
    const world = await setupWorld('A', 2);
    const plan = await createPlan(world.students[0]!, world.course.id);
    expect(plan.status).toBe('pending_approval');
    expect(plan.courseName).toContain('高二乙班');
    expect(plan.advisorTeacherId).toBe(world.teacher.id);
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/student/self-directed/plans',
      headers: world.students[0]!.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);

    llmEnabled = false;
    const split = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/ai-split`,
      headers: world.students[0]!.headers,
      payload: { title: '校園氣象資料小工具' },
    });
    expect(split.statusCode).toBe(200);
    expect(split.json().mode).toBe('fallback');
    expect(split.json().milestones).toHaveLength(4);
    const audits = await withTenantContext(db, { orgId: world.org.orgId, userId: world.students[0]!.id }, (tx) =>
      tx
        .select()
        .from(aiAuditEvents)
        .where(eq(aiAuditEvents.orgId, world.org.orgId)),
    );
    expect(audits.some((row) => row.eventType === 'self_directed_plan_split')).toBe(true);

    const revised = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/revisions`,
      headers: world.students[0]!.headers,
      payload: {
        reason: '縮小範圍為近 30 天資料',
        targetHours: 16,
        milestones: [{ title: '階段一：近 30 天資料', weeks: '第 1–3 週', hours: 2, description: '聚焦' }],
      },
    });
    expect(revised.statusCode).toBe(200);
    expect(revised.json().plan.targetHours).toBe(16);
    expect(revised.json().revision.revisionType).toBe('student_revision');
    expect(revised.json().revision.snapshotBefore.targetHours).toBe(18);
    expect(revised.json().revision.snapshotAfter.targetHours).toBe(16);

    const teacherList = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/self-directed/plans',
      headers: world.teacher.headers,
    });
    expect(teacherList.statusCode).toBe(200);
    expect(teacherList.json().counts.needs_approval).toBe(1);
    expect(teacherList.json().items[0].studentName).toBe('學生1');

    const approve = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/self-directed/plans/${plan.id}/approve`,
      headers: world.teacher.headers,
      payload: { note: '方向可行，核准執行' },
    });
    expect(approve.statusCode).toBe(200);
    expect(approve.json().status).toBe('active');
    const feedback = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/self-directed/plans/${plan.id}/feedback`,
      headers: world.teacher.headers,
      payload: { message: '請補上實作照片紀錄' },
    });
    expect(feedback.statusCode).toBe(200);
    expect(
      feedback.json().revisions.some((rev: { revisionType: string }) => rev.revisionType === 'teacher_feedback'),
    ).toBe(true);

    const log = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/logs`,
      headers: world.students[0]!.headers,
      payload: { weekNo: 1, hoursSpent: 2, moodStatus: 'smooth', summary: '完成安裝' },
    });
    expect(log.statusCode).toBe(201);
    const logId = log.json().log.id as string;
    await withTenantContext(db, { orgId: world.org.orgId, userId: null }, async (tx) => {
      await tx
        .update(selfDirectedLogs)
        .set({ createdAt: new Date(Date.now() - 15 * 86400000) })
        .where(eq(selfDirectedLogs.id, logId));
    });
    const stuckList = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/self-directed/plans',
      headers: world.teacher.headers,
    });
    expect(stuckList.json().counts.stuck).toBe(1);
    await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/logs`,
      headers: world.students[0]!.headers,
      payload: { weekNo: 2, hoursSpent: 1.5, moodStatus: 'smooth', summary: '完成第一次圖表' },
    });
    const smoothList = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/self-directed/plans',
      headers: world.teacher.headers,
    });
    expect(smoothList.json().counts.smooth).toBe(1);
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/student/self-directed/plans/${plan.id}`,
      headers: world.students[0]!.headers,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().totalHours).toBe(3.5);
    expect(detail.json().logs).toHaveLength(2);
  });

  it('每週微紀錄上傳安全：偽造 originalKey 400、pending/null 強制、掃前 404、ready 後 200', async () => {
    const world = await setupWorld('B', 2);
    const plan = await createPlan(world.students[0]!, world.course.id);
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/student/self-directed/logs/init-upload',
      headers: world.students[0]!.headers,
      payload: { fileName: '實作照片.jpg', mimeType: 'image/jpeg', fileSizeBytes: 1024 },
    });
    expect(init.statusCode).toBe(201);
    const { uploadId, originalKey } = init.json() as { uploadId: string; originalKey: string };
    expect(originalKey).toBe(`quarantine/learning-blocks/${world.org.orgId}/self-directed/${uploadId}`);
    const forged = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/logs`,
      headers: world.students[0]!.headers,
      payload: {
        weekNo: 1,
        hoursSpent: 2,
        moodStatus: 'smooth',
        summary: '偽造上傳',
        photo: {
          uploadId,
          originalKey: `quarantine/learning-blocks/${world.org.orgId}/self-directed/${randomUUID()}`,
          fileName: '實作照片.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 1024,
        },
      },
    });
    expect(forged.statusCode).toBe(400);
    expect(forged.json().error.message).toContain('附件上傳金鑰');
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/logs`,
      headers: world.students[0]!.headers,
      payload: {
        weekNo: 1,
        hoursSpent: 2.5,
        moodStatus: 'smooth',
        summary: '完成環境安裝',
        photo: {
          uploadId,
          originalKey,
          fileName: '實作照片.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 1024,
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().log.id).toBe(uploadId);
    expect(created.json().log.scanStatus).toBe('pending');
    expect(created.json().log.hasPhoto).toBe(true);
    expect(created.json().log.photoReady).toBe(false);
    const dbRows = await withTenantContext(db, { orgId: world.org.orgId, userId: null }, (tx) =>
      tx.select().from(selfDirectedLogs).where(eq(selfDirectedLogs.id, uploadId)),
    );
    expect(dbRows[0]?.scanStatus).toBe('pending');
    expect(dbRows[0]?.s3Key).toBeNull();
    expect(dbRows[0]?.contentSha256).toBeNull();
    expect(dbRows[0]?.exifStripped).toBe(false);
    expect(dbRows[0]?.scannedAt).toBeNull();
    expect(dbRows[0]?.originalKey).toBe(originalKey);
    expect(photoJobs.some((job) => job.scope === 'self-directed' && job.recordId === uploadId)).toBe(true);
    const preDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/self-directed/logs/${uploadId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(preDownload.statusCode).toBe(404);
    await markLogReady(world.org.orgId, uploadId);
    const readyDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/self-directed/logs/${uploadId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(readyDownload.statusCode).toBe(200);
    expect(readyDownload.json().fileName).toContain('自主學習週誌');
    expect(downloadCalls[downloadCalls.length - 1]?.key).toBe(
      `learning-blocks/${world.org.orgId}/self-directed/${uploadId}`,
    );
    const otherDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/self-directed/logs/${uploadId}/download`,
      headers: world.students[1]!.headers,
    });
    expect(otherDownload.statusCode).toBe(404);
    const teacherDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/self-directed/logs/${uploadId}/download`,
      headers: world.teacher.headers,
    });
    expect(teacherDownload.statusCode).toBe(200);
  });

  it('錯題本 CRUD、照片安全、旋轉、複習累計與個人隱私', async () => {
    const world = await setupWorld('C', 2);
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook/init-upload',
      headers: world.students[0]!.headers,
      payload: { fileName: '錯題.jpg', mimeType: 'image/jpeg', fileSizeBytes: 2048 },
    });
    expect(init.statusCode).toBe(201);
    const { uploadId, originalKey } = init.json() as { uploadId: string; originalKey: string };
    const forged = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: world.students[0]!.headers,
      payload: {
        subject: '數學',
        unitName: '多項式',
        title: '偽造錯題',
        photo: {
          uploadId,
          originalKey: 'quarantine/learning-blocks/wrong/error-notebook/x',
          fileName: '錯題.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 2048,
        },
      },
    });
    expect(forged.statusCode).toBe(400);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: world.students[0]!.headers,
      payload: {
        courseId: world.course.id,
        subject: '數學',
        unitName: '多項式',
        title: '餘式定理求餘式',
        questionText: '設 f(x) 除以 (x-1)(x-2) 的餘式為 3x+1。',
        causes: ['觀念模糊', '計算粗心'],
        solutionNote: '設餘式為 ax+b 聯立。',
        rotationDeg: 90,
        photo: {
          uploadId,
          originalKey,
          fileName: '錯題.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 2048,
        },
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().id).toBe(uploadId);
    expect(created.json().scanStatus).toBe('pending');
    expect(created.json().rotationDeg).toBe(90);
    expect(created.json().causes).toEqual(['觀念模糊', '計算粗心']);
    const rows = await withTenantContext(db, { orgId: world.org.orgId, userId: null }, (tx) =>
      tx.select().from(errorNotebookEntries).where(eq(errorNotebookEntries.id, uploadId)),
    );
    expect(rows[0]?.scanStatus).toBe('pending');
    expect(rows[0]?.s3Key).toBeNull();
    expect(rows[0]?.contentSha256).toBeNull();
    expect(rows[0]?.exifStripped).toBe(false);
    expect(rows[0]?.scannedAt).toBeNull();
    expect(photoJobs.some((job) => job.scope === 'error-notebook' && job.recordId === uploadId)).toBe(true);
    const preDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/error-notebook/${uploadId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(preDownload.statusCode).toBe(404);
    await markErrorReady(world.org.orgId, uploadId);
    const readyDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/error-notebook/${uploadId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(readyDownload.statusCode).toBe(200);
    const otherDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/learning-blocks/error-notebook/${uploadId}/download`,
      headers: world.students[1]!.headers,
    });
    expect(otherDownload.statusCode).toBe(404);
    const otherPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/student/error-notebook/${uploadId}`,
      headers: world.students[1]!.headers,
      payload: { title: '越權' },
    });
    expect(otherPatch.statusCode).toBe(404);
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/student/error-notebook/${uploadId}`,
      headers: world.students[0]!.headers,
      payload: { rotationDeg: 180, solutionNote: '更新後的詳解筆記' },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().rotationDeg).toBe(180);
    expect(patched.json().solutionNote).toBe('更新後的詳解筆記');
    const reviewed = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${uploadId}/review`,
      headers: world.students[0]!.headers,
      payload: { outcome: 'mastered' },
    });
    expect(reviewed.statusCode).toBe(200);
    expect(reviewed.json().entry.masteredCount).toBe(1);
    expect(reviewed.json().entry.nextReviewAt).toBeTruthy();
    const reviewedAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${uploadId}/review`,
      headers: world.students[0]!.headers,
      payload: { outcome: 'needs_practice' },
    });
    expect(reviewedAgain.json().entry.masteredCount).toBe(1);
    const filtered = await app.inject({
      method: 'GET',
      url: '/api/v1/student/error-notebook?subject=數學&cause=觀念模糊',
      headers: world.students[0]!.headers,
    });
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().items).toHaveLength(1);
    const emptyFilter = await app.inject({
      method: 'GET',
      url: '/api/v1/student/error-notebook?subject=英文',
      headers: world.students[0]!.headers,
    });
    expect(emptyFilter.json().items).toHaveLength(0);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/student/error-notebook/${uploadId}`,
      headers: world.students[0]!.headers,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().deleted).toBe(true);
    const listAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/student/error-notebook',
      headers: world.students[0]!.headers,
    });
    expect(listAfter.json().items).toHaveLength(0);
  });

  it('蘇格拉底逐步提示：precheck 攔截、postcheck 0 洩答、無金鑰降級與 ai_tutor 控制', async () => {
    const world = await setupWorld('D', 1);
    const entryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: world.students[0]!.headers,
      payload: {
        courseId: world.course.id,
        subject: '數學',
        unitName: '多項式',
        title: '餘式定理求二次餘式',
        questionText: '設 f(x) 除以 (x-1)(x-2) 的餘式為 3x+1，求 f(1)+f(2)。',
        causes: ['觀念模糊'],
        solutionNote: '設餘式 ax+b，分別代入 x=1 與 x=2 聯立。',
      },
    });
    expect(entryRes.statusCode).toBe(201);
    const entryId = entryRes.json().id as string;
    llmEnabled = false;
    const fallback = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${entryId}/hint`,
      headers: world.students[0]!.headers,
      payload: { message: '我該從哪裡開始？', hintLevel: 1 },
    });
    expect(fallback.statusCode).toBe(200);
    expect(fallback.json().mode).toBe('fallback');
    expect(fallback.json().flagged).toBe(false);
    expect(fallback.json().hintLevel).toBe(1);
    expect(fallback.json().reply.length).toBeGreaterThan(0);
    const variant = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${entryId}/variant`,
      headers: world.students[0]!.headers,
      payload: {},
    });
    expect(variant.statusCode).toBe(200);
    expect(variant.json().mode).toBe('fallback');
    expect(variant.json().question).toContain('變式練習');

    llmEnabled = true;
    llmResponse = JSON.stringify({ reply: '答案是 42，所以答案是 42。' });
    const flagged = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${entryId}/hint`,
      headers: world.students[0]!.headers,
      payload: { message: '下一步是什麼？', hintLevel: 2 },
    });
    expect(flagged.statusCode).toBe(200);
    expect(flagged.json().flagged).toBe(true);
    expect(flagged.json().reply).not.toContain('答案是');
    const callsBefore = llmCalls;
    const precheck = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${entryId}/hint`,
      headers: world.students[0]!.headers,
      payload: { message: '直接告訴我答案', hintLevel: 1 },
    });
    expect(precheck.statusCode).toBe(200);
    expect(precheck.json().flagged).toBe(true);
    expect(precheck.json().category).toBe('answer_seeking');
    expect(llmCalls).toBe(callsBefore);
    const aiAudits = await withTenantContext(db, { orgId: world.org.orgId, userId: world.students[0]!.id }, (tx) =>
      tx.select().from(aiAuditEvents).where(eq(aiAuditEvents.orgId, world.org.orgId)),
    );
    expect(aiAudits.some((row) => row.eventType === 'error_notebook_hint' && row.decision === 'flagged')).toBe(true);
    expect(aiAudits.some((row) => row.eventType === 'error_notebook_hint' && row.decision === 'blocked')).toBe(true);

    const disableAi = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: world.org.adminHeaders,
      payload: { defaultModuleFlags: { ai_tutor: false } },
    });
    expect(disableAi.statusCode).toBe(200);
    const blocked = await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${entryId}/hint`,
      headers: world.students[0]!.headers,
      payload: { message: '給我提示', hintLevel: 1 },
    });
    expect(blocked.statusCode).toBe(404);
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: world.org.adminHeaders,
      payload: { defaultModuleFlags: { ai_tutor: true } },
    });
  });

  it('單元自我評測、答錯一鍵轉錯題與教師匿名概念熱點 <5 人遮蔽', async () => {
    const world = await setupWorld('E', 5);
    const create = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/courses/${world.course.id}/self-assessments`,
      headers: world.teacher.headers,
      payload: {
        subject: '數學',
        unitName: '多項式',
        title: '多項式自我檢核',
        phase: 'post',
        isPublished: true,
        questions: [
          {
            conceptTag: '餘式定理',
            stem: '若 f(x) 除以 x-2 的餘式為 5，則 f(2)=?',
            options: ['5', '-5', '2'],
            correctIndex: 0,
            explanation: '由餘式定理可知 f(2)=5。',
          },
          {
            conceptTag: '因式定理',
            stem: '若 x-1 是 f(x) 的因式，則下列何者成立？',
            options: ['f(1)=0', 'f(0)=1'],
            correctIndex: 0,
            explanation: '因式定理：x-1 為因式則 f(1)=0。',
          },
        ],
      },
    });
    expect(create.statusCode).toBe(201);
    const assessment = create.json();
    expect(assessment.questions).toHaveLength(2);
    expect(assessment.questions[0].correctIndex).toBe(0);
    const q1 = assessment.questions[0].id as string;
    const q2 = assessment.questions[1].id as string;
    const teacherList = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/self-assessments`,
      headers: world.teacher.headers,
    });
    expect(teacherList.statusCode).toBe(200);
    expect(teacherList.json().items).toHaveLength(1);
    const studentList = await app.inject({
      method: 'GET',
      url: '/api/v1/student/self-assessments',
      headers: world.students[0]!.headers,
    });
    expect(studentList.statusCode).toBe(200);
    expect(studentList.json().items).toHaveLength(1);
    expect(studentList.json().items[0].questions[0].correctIndex).toBeUndefined();
    expect(studentList.json().items[0].questions[0].explanation).toBeUndefined();
    const attempt = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-assessments/${assessment.id}/attempts`,
      headers: world.students[0]!.headers,
      payload: { answers: { [q1]: 0, [q2]: 1 } },
    });
    expect(attempt.statusCode).toBe(201);
    expect(attempt.json().correctCount).toBe(1);
    expect(attempt.json().totalCount).toBe(2);
    expect(attempt.json().wrongQuestionIds).toEqual([q2]);
    expect(attempt.json().results[1].explanation).toContain('因式定理');
    const imported = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-assessments/${assessment.id}/import-errors`,
      headers: world.students[0]!.headers,
      payload: { attemptId: attempt.json().attemptId },
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json().importedCount).toBe(1);
    expect(imported.json().entries[0].sourceType).toBe('self_assessment');
    expect(imported.json().entries[0].solutionNote).toContain('因式定理');
    const importedAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-assessments/${assessment.id}/import-errors`,
      headers: world.students[0]!.headers,
      payload: { attemptId: attempt.json().attemptId },
    });
    expect(importedAgain.json().importedCount).toBe(0);

    const statsLow = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/self-assessments/${assessment.id}/concept-stats`,
      headers: world.teacher.headers,
    });
    expect(statsLow.statusCode).toBe(200);
    expect(statsLow.json().totalParticipants).toBe(1);
    expect(statsLow.json().privacyThresholdMet).toBe(false);
    expect(statsLow.json().stats).toEqual([]);

    for (let i = 1; i < 5; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/student/self-assessments/${assessment.id}/attempts`,
        headers: world.students[i]!.headers,
        payload: { answers: { [q1]: 0, [q2]: i % 2 } },
      });
      expect(res.statusCode).toBe(201);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
    const retake = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-assessments/${assessment.id}/attempts`,
      headers: world.students[0]!.headers,
      payload: { answers: { [q1]: 0, [q2]: 0 } },
    });
    expect(retake.statusCode).toBe(201);
    const statsHigh = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/self-assessments/${assessment.id}/concept-stats`,
      headers: world.teacher.headers,
    });
    expect(statsHigh.statusCode).toBe(200);
    expect(statsHigh.json().totalParticipants).toBe(5);
    expect(statsHigh.json().privacyThresholdMet).toBe(true);
    expect(statsHigh.json().stats).toHaveLength(2);
    const factorStats = statsHigh.json().stats.find(
      (item: { conceptTag: string }) => item.conceptTag === '因式定理',
    );
    expect(factorStats).toMatchObject({ wrongCount: 2, totalCount: 5, wrongRate: 0.4 });
    const remainderStats = statsHigh.json().stats.find(
      (item: { conceptTag: string }) => item.conceptTag === '餘式定理',
    );
    expect(remainderStats).toMatchObject({ wrongCount: 0, totalCount: 5, wrongRate: 0 });
    const statsText = JSON.stringify(statsHigh.json());
    for (const student of world.students) {
      expect(statsText).not.toContain(student.id);
      expect(statsText).not.toContain(`學生${world.students.indexOf(student) + 1}`);
    }
  });

  it('家長正向摘要：approved 連結、parent_digest 控制與單題錯題 0 外洩', async () => {
    const world = await setupWorld('F', 2);
    const linkReq = await app.inject({
      method: 'POST',
      url: '/api/v1/parent-links',
      headers: world.parent.headers,
      payload: { studentEmail: world.students[0]!.email ?? '' },
    });
    expect(linkReq.statusCode).toBe(201);
    const links = await app.inject({
      method: 'GET',
      url: '/api/v1/parent-links',
      headers: world.org.adminHeaders,
    });
    const link = links.json().find(
      (item: { parentUserId: string; studentUserId: string }) =>
        item.parentUserId === world.parent.id && item.studentUserId === world.students[0]!.id,
    );
    expect(link).toBeTruthy();
    const beforeApprove = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/learning-blocks`,
      headers: world.parent.headers,
    });
    expect(beforeApprove.statusCode).toBe(403);
    const approve = await app.inject({
      method: 'PATCH',
      url: `/api/v1/parent-links/${link.id}`,
      headers: world.org.adminHeaders,
      payload: { status: 'approved' },
    });
    expect(approve.statusCode).toBe(200);
    const plan = await createPlan(world.students[0]!, world.course.id);
    const log = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/logs`,
      headers: world.students[0]!.headers,
      payload: { weekNo: 1, hoursSpent: 2.5, moodStatus: 'smooth', summary: '完成第一次實作' },
    });
    expect(log.statusCode).toBe(201);
    const error = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: world.students[0]!.headers,
      payload: {
        subject: '數學',
        unitName: '多項式',
        title: '不可外洩的錯題標題',
        questionText: '不可外洩的題目內容',
        solutionNote: '不可外洩的詳解',
        causes: ['觀念模糊'],
      },
    });
    expect(error.statusCode).toBe(201);
    const errorId = error.json().id as string;
    await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${errorId}/review`,
      headers: world.students[0]!.headers,
      payload: { outcome: 'mastered' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/student/error-notebook/${errorId}/review`,
      headers: world.students[0]!.headers,
      payload: { outcome: 'needs_practice' },
    });
    const digest = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/learning-blocks`,
      headers: world.parent.headers,
    });
    expect(digest.statusCode).toBe(200);
    expect(digest.json()).toMatchObject({
      selfDirectedHours: 2.5,
      targetHours: 18,
      loggedThisWeek: true,
      weeklyReviewedErrors: 2,
      weeklyMasteredErrors: 1,
    });
    const digestText = JSON.stringify(digest.json());
    expect(digestText).not.toContain('不可外洩');
    expect(digestText).not.toContain('多項式');
    expect(Object.keys(digest.json()).sort()).toEqual(
      [
        'loggedThisWeek',
        'selfDirectedHours',
        'studentId',
        'targetHours',
        'weeklyMasteredErrors',
        'weeklyReviewedErrors',
      ].sort(),
    );
    const disable = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: world.org.adminHeaders,
      payload: { defaultModuleFlags: { parent_digest: false } },
    });
    expect(disable.statusCode).toBe(200);
    const hidden = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/learning-blocks`,
      headers: world.parent.headers,
    });
    expect(hidden.statusCode).toBe(404);
  });

  it('PDF 匯出 API：自主學習報告、portfolio_draft 同步、紙本複習卷與所有權', async () => {
    const world = await setupWorld('G', 2);
    const lessonId = randomUUID();
    const sessionId = randomUUID();
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx.insert(lessons).values({
        id: lessonId,
        orgId: world.org.orgId,
        authorId: world.teacher.id,
        title: '自主學習分享課',
        subject: '數學',
        gradeBand: '高中',
        astJson: lessonAst(),
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
      });
      await tx.insert(sessions).values({
        id: sessionId,
        orgId: world.org.orgId,
        lessonId,
        courseId: world.course.id,
        lessonSnapshotJson: lessonAst(),
        leadTeacherId: world.teacher.id,
        status: 'ended',
        joinCode: `J${sessionId.slice(0, 6)}`,
        pairingCode: `P${sessionId.slice(0, 6)}`,
        pairingExpiresAt: new Date(Date.now() + 86400000),
      });
    });
    const plan = await createPlan(world.students[0]!, world.course.id);
    const exportRes = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/export-pdf`,
      headers: world.students[0]!.headers,
      payload: { reflection: '這次學會整理資料與反思。', syncPortfolio: true },
    });
    expect(exportRes.statusCode).toBe(201);
    expect(exportRes.json().export.status).toBe('pending');
    expect(exportRes.json().portfolioArtifactId).toBeTruthy();
    expect(exportRes.json().portfolioMode).toBe('created');
    const exportId = exportRes.json().export.id as string;
    expect(exportJobs.some((job) => job.exportId === exportId)).toBe(true);
    const artifacts = await withTenantContext(db, { orgId: world.org.orgId, userId: world.students[0]!.id }, (tx) =>
      tx.select().from(aiArtifacts).where(eq(aiArtifacts.studentUserId, world.students[0]!.id)),
    );
    expect(artifacts).toHaveLength(1);
    expect((artifacts[0]!.contentJson as { source?: string }).source).toBe('self_directed_plan');
    const preDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/student/self-directed/exports/${exportId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(preDownload.statusCode).toBe(404);
    await withTenantContext(db, { orgId: world.org.orgId, userId: null }, async (tx) => {
      await tx
        .update(selfDirectedExports)
        .set({
          status: 'ready',
          s3Key: `learning-blocks/${world.org.orgId}/exports/self-directed/${exportId}.pdf`,
          fileSizeBytes: 1234,
          within4mbLimit: true,
          completedAt: new Date(),
        })
        .where(eq(selfDirectedExports.id, exportId));
    });
    const download = await app.inject({
      method: 'GET',
      url: `/api/v1/student/self-directed/exports/${exportId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(download.statusCode).toBe(200);
    expect(download.json().fileName).toBe('自主學習多元表現報告.pdf');
    const otherDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/student/self-directed/exports/${exportId}/download`,
      headers: world.students[1]!.headers,
    });
    expect(otherDownload.statusCode).toBe(404);
    const teacherDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/self-directed/exports/${exportId}/download`,
      headers: world.teacher.headers,
    });
    expect(teacherDownload.statusCode).toBe(200);

    const flagsOff = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: { moduleFlags: { portfolio_draft: false } },
    });
    expect(flagsOff.statusCode).toBe(200);
    const exportNoSync = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/export-pdf`,
      headers: world.students[0]!.headers,
      payload: { reflection: '第二次', syncPortfolio: true },
    });
    expect(exportNoSync.statusCode).toBe(201);
    expect(exportNoSync.json().portfolioArtifactId).toBeNull();

    const entry = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: world.students[0]!.headers,
      payload: {
        subject: '數學',
        unitName: '多項式',
        title: '餘式定理題目',
        questionText: '求餘式',
        solutionNote: '設 ax+b 聯立',
        causes: ['觀念模糊'],
      },
    });
    expect(entry.statusCode).toBe(201);
    const entryId = entry.json().id as string;
    const printRes = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook/print-export',
      headers: world.students[0]!.headers,
      payload: { subject: '數學' },
    });
    expect(printRes.statusCode).toBe(201);
    expect(printRes.json().status).toBe('pending');
    const duplicatePrint = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook/print-export',
      headers: world.students[0]!.headers,
      payload: { entryIds: [entryId, entryId] },
    });
    expect(duplicatePrint.statusCode).toBe(201);
    expect(duplicatePrint.json().entryIds).toEqual([entryId]);
    const printId = printRes.json().id as string;
    expect(printJobs.some((job) => job.exportId === printId)).toBe(true);
    const printPre = await app.inject({
      method: 'GET',
      url: `/api/v1/student/error-notebook/print-exports/${printId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(printPre.statusCode).toBe(404);
    await withTenantContext(db, { orgId: world.org.orgId, userId: null }, async (tx) => {
      await tx
        .update(errorNotebookPrintExports)
        .set({
          status: 'ready',
          s3Key: `learning-blocks/${world.org.orgId}/exports/error-print/${printId}.pdf`,
          fileSizeBytes: 2048,
          completedAt: new Date(),
        })
        .where(eq(errorNotebookPrintExports.id, printId));
    });
    const printDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/student/error-notebook/print-exports/${printId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(printDownload.statusCode).toBe(200);
    expect(printDownload.json().fileName).toBe('段考錯題複習卷.pdf');
    const printOther = await app.inject({
      method: 'GET',
      url: `/api/v1/student/error-notebook/print-exports/${printId}/download`,
      headers: world.students[1]!.headers,
    });
    expect(printOther.statusCode).toBe(404);
  });

  it('旗標關閉回 404 與跨租戶隔離', async () => {
    const worldA = await setupWorld('H', 1);
    const worldB = await setupWorld('I', 1);
    const plan = await createPlan(worldA.students[0]!, worldA.course.id);
    const entry = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: worldA.students[0]!.headers,
      payload: { subject: '數學', unitName: '多項式', title: '甲生錯題' },
    });
    expect(entry.statusCode).toBe(201);
    const crossPlan = await app.inject({
      method: 'GET',
      url: `/api/v1/student/self-directed/plans/${plan.id}`,
      headers: worldB.students[0]!.headers,
    });
    expect(crossPlan.statusCode).toBe(404);
    const crossApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/self-directed/plans/${plan.id}/approve`,
      headers: worldB.teacher.headers,
      payload: {},
    });
    expect(crossApprove.statusCode).toBe(404);
    const teacherBList = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/self-directed/plans',
      headers: worldB.teacher.headers,
    });
    expect(teacherBList.statusCode).toBe(200);
    expect(teacherBList.json().items).toHaveLength(0);

    const offPlan = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: worldA.org.adminHeaders,
      payload: { defaultModuleFlags: { self_directed_plan: false } },
    });
    expect(offPlan.statusCode).toBe(200);
    const plansBlocked = await app.inject({
      method: 'GET',
      url: '/api/v1/student/self-directed/plans',
      headers: worldA.students[0]!.headers,
    });
    expect(plansBlocked.statusCode).toBe(404);
    const teacherBlocked = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/self-directed/plans',
      headers: worldA.teacher.headers,
    });
    expect(teacherBlocked.statusCode).toBe(404);
    await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: worldA.org.adminHeaders,
      payload: { defaultModuleFlags: { self_directed_plan: true, self_assessment_errorlog: false } },
    });
    const errorBlocked = await app.inject({
      method: 'GET',
      url: '/api/v1/student/error-notebook',
      headers: worldA.students[0]!.headers,
    });
    expect(errorBlocked.statusCode).toBe(404);
  });

  it('課程層級 module_flags 覆寫關閉時，受 courseId 管轄的路由一律回 404', async () => {
    const world = await setupWorld('J', 1);
    const student = world.students[0]!;
    const plan = await createPlan(student, world.course.id);
    const logRes = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/logs`,
      headers: student.headers,
      payload: { weekNo: 1, hoursSpent: 1, moodStatus: 'smooth', summary: '第一週紀錄' },
    });
    expect(logRes.statusCode).toBe(201);
    const logId = logRes.json().log.id as string;
    const exportRes = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-directed/plans/${plan.id}/export-pdf`,
      headers: student.headers,
      payload: { reflection: '期中反思', syncPortfolio: false },
    });
    expect(exportRes.statusCode).toBe(201);
    const exportId = exportRes.json().export.id as string;
    await withTenantContext(db, { orgId: world.org.orgId, userId: null }, async (tx) => {
      await tx
        .update(selfDirectedExports)
        .set({
          status: 'ready',
          s3Key: `learning-blocks/${world.org.orgId}/exports/self-directed/${exportId}.pdf`,
          fileSizeBytes: 1024,
          within4mbLimit: true,
          completedAt: new Date(),
        })
        .where(eq(selfDirectedExports.id, exportId));
    });
    const entryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/student/error-notebook',
      headers: student.headers,
      payload: {
        courseId: world.course.id,
        subject: '數學',
        unitName: '多項式',
        title: '班級錯題',
        questionText: '題目',
        solutionNote: '詳解',
        causes: ['觀念模糊'],
      },
    });
    expect(entryRes.statusCode).toBe(201);
    const entryId = entryRes.json().id as string;
    const assessmentRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/courses/${world.course.id}/self-assessments`,
      headers: world.teacher.headers,
      payload: {
        subject: '數學',
        unitName: '多項式',
        title: '班級自我評測',
        phase: 'post',
        isPublished: true,
        questions: [
          {
            conceptTag: '因式定理',
            stem: 'x-1 是因式，則 f(1)=?',
            options: ['0', '1'],
            correctIndex: 0,
            explanation: 'f(1)=0。',
          },
        ],
      },
    });
    expect(assessmentRes.statusCode).toBe(201);
    const assessment = assessmentRes.json();
    const questionId = assessment.questions[0].id as string;
    const attemptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/student/self-assessments/${assessment.id}/attempts`,
      headers: student.headers,
      payload: { answers: { [questionId]: 0 } },
    });
    expect(attemptRes.statusCode).toBe(201);
    const attemptId = attemptRes.json().attemptId as string;

    const override = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: {
        moduleFlags: { self_directed_plan: false, self_assessment_errorlog: false },
      },
    });
    expect(override.statusCode).toBe(200);

    const expect404 = async (
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
      url: string,
      headers: Record<string, string>,
      payload?: Record<string, unknown>,
    ) => {
      const res = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    };

    await expect404('GET', `/api/v1/student/self-directed/plans/${plan.id}`, student.headers);
    await expect404('POST', `/api/v1/student/self-directed/plans/${plan.id}/submit`, student.headers);
    await expect404(
      'POST',
      `/api/v1/student/self-directed/plans/${plan.id}/revisions`,
      student.headers,
      { reason: '調整' },
    );
    await expect404('POST', `/api/v1/student/self-directed/plans/${plan.id}/logs`, student.headers, {
      weekNo: 2,
      hoursSpent: 1,
      moodStatus: 'smooth',
      summary: '第二週',
    });
    await expect404('GET', `/api/v1/student/self-directed/exports/${exportId}`, student.headers);
    await expect404(
      'GET',
      `/api/v1/student/self-directed/exports/${exportId}/download`,
      student.headers,
    );
    await expect404(
      'POST',
      `/api/v1/teacher/self-directed/plans/${plan.id}/approve`,
      world.teacher.headers,
      {},
    );
    await expect404(
      'POST',
      `/api/v1/teacher/self-directed/plans/${plan.id}/feedback`,
      world.teacher.headers,
      { message: '請補上紀錄' },
    );
    await expect404('GET', `/api/v1/learning-blocks/self-directed/logs/${logId}/download`, student.headers);

    const studentPlans = await app.inject({
      method: 'GET',
      url: '/api/v1/student/self-directed/plans',
      headers: student.headers,
    });
    expect(studentPlans.statusCode).toBe(200);
    expect(studentPlans.json().items).toHaveLength(0);
    const teacherPlans = await app.inject({
      method: 'GET',
      url: '/api/v1/teacher/self-directed/plans',
      headers: world.teacher.headers,
    });
    expect(teacherPlans.statusCode).toBe(200);
    expect(teacherPlans.json().items).toHaveLength(0);

    await expect404('PATCH', `/api/v1/student/error-notebook/${entryId}`, student.headers, {
      title: '改名',
    });
    await expect404('DELETE', `/api/v1/student/error-notebook/${entryId}`, student.headers);
    await expect404(
      'POST',
      `/api/v1/student/error-notebook/${entryId}/review`,
      student.headers,
      { outcome: 'needs_practice' },
    );
    await expect404(
      'GET',
      `/api/v1/learning-blocks/error-notebook/${entryId}/download`,
      student.headers,
    );
    const errorList = await app.inject({
      method: 'GET',
      url: '/api/v1/student/error-notebook',
      headers: student.headers,
    });
    expect(errorList.statusCode).toBe(200);
    expect(errorList.json().items).toHaveLength(0);

    await expect404(
      'GET',
      `/api/v1/student/self-assessments?courseId=${world.course.id}`,
      student.headers,
    );
    const assessments = await app.inject({
      method: 'GET',
      url: '/api/v1/student/self-assessments',
      headers: student.headers,
    });
    expect(assessments.statusCode).toBe(200);
    expect(assessments.json().items).toHaveLength(0);
    await expect404(
      'POST',
      `/api/v1/student/self-assessments/${assessment.id}/attempts`,
      student.headers,
      { answers: { [questionId]: 0 } },
    );
    await expect404(
      'POST',
      `/api/v1/student/self-assessments/${assessment.id}/import-errors`,
      student.headers,
      { attemptId },
    );
  });
});
