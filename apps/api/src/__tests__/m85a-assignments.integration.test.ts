import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  aiAuditEvents,
  assignmentDistributions,
  assignments,
  auditLogs,
  courseEnrollments,
  courses,
  createDb,
  gradeAuditLogs,
  gradeEntries,
  lessons,
  organizations,
  parentStudentLinks,
  sessions,
  submissionVersions,
  users,
  withTenantContext,
} from '@comclass/db';
import { buildDefaultRubricSnapshot } from '@comclass/contracts';
import { signToken } from '../modules/auth/jwt.js';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function lessonAst() {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id: '01971000-0000-7000-8000-0000000000c1',
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: 'M8.5-A 測試課',
        curriculumCodes: [],
        payload: { slides: [{ title: '測試', markdown: 'x' }] },
      },
    ],
  };
}

describe('M8.5-A 作業、評分規準、雙盲互評與成績冊 API', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const enqueued: Array<{ orgId: string; versionId: string }> = [];
  const enqueuedAttachments: Array<{ orgId: string; assignmentId: string; attachmentId: string }> = [];
  const downloadCalls: Array<{ key: string; fileName?: string }> = [];
  const media = {
    async putObject() {},
    async createUpload({ assetId }: { assetId: string }) {
      return { key: `uploads/test/${assetId}`, uploadUrl: `https://s3.test/${assetId}`, expiresInSeconds: 300 };
    },
    async createAssignmentUpload({
      orgId,
      distributionId,
      versionId,
    }: {
      orgId: string;
      distributionId: string;
      versionId: string;
    }) {
      return {
        key: `quarantine/assignments/${orgId}/${distributionId}/${versionId}`,
        uploadUrl: `https://s3.test/assignments/${versionId}`,
        expiresInSeconds: 300,
      };
    },
    async createAssignmentAttachmentUpload({
      orgId,
      attachmentId,
    }: {
      orgId: string;
      attachmentId: string;
    }) {
      return {
        key: `quarantine/assignments/attachments/${orgId}/${attachmentId}`,
        uploadUrl: `https://s3.test/assignment-attachments/${attachmentId}`,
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
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    media,
    enqueueSubmissionScan: async (input) => {
      enqueued.push(input);
    },
    enqueueAssignmentAttachmentScan: async (input) => {
      enqueuedAttachments.push(input);
    },
    llm: null,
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
        orgName: `作業學校 ${suffix}`,
        orgSlug: `m85-${stamp.toLowerCase()}`,
        email: `m85-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `管理員-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    createdOrgIds.push(body.user.orgId as string);
    return { orgId: body.user.orgId as string, adminId: body.user.id as string };
  }

  async function createUser(orgId: string, role: 'teacher' | 'student' | 'parent', name: string) {
    const id = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.insert(users).values({
        id,
        orgId,
        email: `${id}@m85a.test`,
        displayName: name,
        role,
      });
    });
    const token = await signToken({ sub: id, orgId, role }, SECRET);
    return { id, token, headers: { authorization: `Bearer ${token}` } };
  }

  async function createCourse(
    orgId: string,
    teacherId: string,
    studentIds: string[],
    name = '高一甲',
  ) {
    const id = randomUUID();
    await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      await tx.insert(courses).values({
        id,
        orgId,
        name,
        subject: '自然',
        gradeBand: '高中',
        academicTerm: '115上',
        enrollCode: `M85A${id.slice(0, 6).toUpperCase()}`,
        createdBy: teacherId,
      });
      await tx.insert(courseEnrollments).values([
        { orgId, courseId: id, userId: teacherId, courseRole: 'teacher' },
        ...studentIds.map((studentId) => ({
          orgId,
          courseId: id,
          userId: studentId,
          courseRole: 'student' as const,
        })),
      ]);
    });
    return { id, name };
  }

  async function setupWorld(prefix: string, studentCount = 2) {
    const org = await registerOrg(prefix);
    const teacher = await createUser(org.orgId, 'teacher', '林老師');
    const students = [];
    for (let index = 0; index < studentCount; index += 1) {
      students.push(await createUser(org.orgId, 'student', `學生${index + 1}`));
    }
    const parent = await createUser(org.orgId, 'parent', '家長一');
    const course = await createCourse(
      org.orgId,
      teacher.id,
      students.map((student) => student.id),
    );
    return { org, teacher, students, parent, course };
  }

  async function createAssignmentViaApi(
    teacherHeaders: Record<string, string>,
    payload: Record<string, unknown>,
  ) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/assignments',
      headers: teacherHeaders,
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  async function markVersionReady(orgId: string, versionId: string) {
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx
        .update(submissionVersions)
        .set({
          scanStatus: 'ready',
          s3Key: `assignments/${orgId}/${versionId}`,
          contentSha256: 'a'.repeat(64),
          scannedAt: new Date(),
          originalKey: null,
        })
        .where(eq(submissionVersions.id, versionId));
    });
  }

  it('跨班派發、分組快照、5 態統計與跨租戶隔離', async () => {
    const org = await registerOrg('A');
    const orgB = await registerOrg('B');
    const teacher = await createUser(org.orgId, 'teacher', '王老師');
    const teacherB = await createUser(orgB.orgId, 'teacher', '乙師');
    const students = [
      await createUser(org.orgId, 'student', '甲生一'),
      await createUser(org.orgId, 'student', '甲生二'),
      await createUser(org.orgId, 'student', '甲生三'),
    ];
    const course1 = await createCourse(org.orgId, teacher.id, students.slice(0, 2).map((s) => s.id), '高一甲');
    const course2 = await createCourse(org.orgId, teacher.id, students.slice(1, 3).map((s) => s.id), '高一乙');
    const due = new Date(Date.now() + 86400000).toISOString();
    const assignment = await createAssignmentViaApi(teacher.headers, {
      title: '跨班探究報告',
      courseIds: [course1.id, course2.id],
      dueAt: due,
      description: '請完成探究報告',
      submissionMode: 'group',
      groupsByCourse: {
        [course1.id]: [
          { name: '第一組', memberIds: [students[0]!.id, students[1]!.id], representativeId: students[0]!.id },
        ],
        [course2.id]: [
          { name: '甲組', memberIds: [students[1]!.id, students[2]!.id], representativeId: students[1]!.id },
        ],
      },
      rubricSnapshot: buildDefaultRubricSnapshot('自然'),
    });
    expect(assignment.distributions).toHaveLength(2);
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/assignments?courseId=${course1.id}`,
      headers: teacher.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0].distributions[0].filterCounts).toEqual({
      all: 2,
      pending: 0,
      graded: 0,
      returned: 0,
      missing: 2,
    });
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${assignment.distributions[0].id}`,
      headers: teacher.headers,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().rows).toHaveLength(2);
    expect(detail.json().rows[0].groupName).toBe('第一組');
    expect(detail.json().groups[0].memberIds).toHaveLength(2);
    const crossOrg = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${assignment.distributions[0].id}`,
      headers: teacherB.headers,
    });
    expect(crossOrg.statusCode).toBe(404);
  });

  it('學生上傳掃描前下載 404、finalize 排入掃描、ready 後下載與教師標記', async () => {
    const world = await setupWorld('B', 2);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '個人作業',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '上傳 PDF',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: {
        fileName: '我的報告.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 1024,
        studentNote: '第一次繳交',
      },
    });
    expect(init.statusCode).toBe(201);
    const versionId = init.json().versionId as string;
    const preDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/submission-versions/${versionId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(preDownload.statusCode).toBe(404);
    const finalize = await app.inject({
      method: 'POST',
      url: `/api/v1/student/submission-versions/${versionId}/finalize`,
      headers: world.students[0]!.headers,
      payload: {},
    });
    expect(finalize.statusCode).toBe(200);
    expect(finalize.json().status).toBe('scanning');
    expect(enqueued.some((item) => item.versionId === versionId)).toBe(true);
    const still404 = await app.inject({
      method: 'GET',
      url: `/api/v1/submission-versions/${versionId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(still404.statusCode).toBe(404);
    await markVersionReady(world.org.orgId, versionId);
    const download = await app.inject({
      method: 'GET',
      url: `/api/v1/submission-versions/${versionId}/download`,
      headers: world.students[0]!.headers,
    });
    expect(download.statusCode).toBe(200);
    expect(download.json().url).toContain('signed=1');
    const otherStudent = await app.inject({
      method: 'GET',
      url: `/api/v1/submission-versions/${versionId}/download`,
      headers: world.students[1]!.headers,
    });
    expect(otherStudent.statusCode).toBe(404);
    const markup = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teacher/submission-versions/${versionId}/markup`,
      headers: world.teacher.headers,
      payload: {
        versionId,
        rotationDeg: 90,
        annotations: [{ id: 'pin-1', xPct: 12.5, yPct: 88.25, text: '這裡要補充' }],
      },
    });
    expect(markup.statusCode).toBe(200);
    expect(markup.json().rotationDeg).toBe(90);
    expect(markup.json().annotations[0].xPct).toBe(12.5);
    // P0-2：未發布時學生列表與詳情都不得看到教師標記
    const studentListBeforePublish = await app.inject({
      method: 'GET',
      url: '/api/v1/student/assignments',
      headers: world.students[0]!.headers,
    });
    expect(studentListBeforePublish.statusCode).toBe(200);
    const listItem = studentListBeforePublish
      .json()
      .items.find((item: { distributionId: string }) => item.distributionId === distId);
    expect(listItem.latestVersion.annotations).toEqual([]);
    const studentDetailBeforePublish = await app.inject({
      method: 'GET',
      url: `/api/v1/student/distributions/${distId}`,
      headers: world.students[0]!.headers,
    });
    expect(studentDetailBeforePublish.statusCode).toBe(200);
    expect(studentDetailBeforePublish.json().versions[0].annotations).toEqual([]);
  });

  it('分組批改原子寫入、退回訂正、重交版本、統一發布與學生家長隱私投影', async () => {
    const world = await setupWorld('C', 2);
    const flagsC = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: { moduleFlags: { parent_digest: true } },
    });
    expect(flagsC.statusCode).toBe(200);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '分組探究',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '分組作業',
      submissionMode: 'group',
      groupsByCourse: {
        [world.course.id]: [
          {
            name: '合作組',
            memberIds: [world.students[0]!.id, world.students[1]!.id],
            representativeId: world.students[0]!.id,
          },
        ],
      },
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '分組.pdf', mimeType: 'application/pdf', fileSizeBytes: 2048 },
    });
    expect(init.statusCode).toBe(201);
    const versionId = init.json().versionId as string;
    const submissionId = init.json().submissionId as string;
    await markVersionReady(world.org.orgId, versionId);
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${distId}`,
      headers: world.teacher.headers,
    });
    expect(detail.json().filterCounts.pending).toBe(2);
    const groupId = detail.json().groups[0].id as string;
    const draft = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/grades/draft`,
      headers: world.teacher.headers,
      payload: {
        distributionId: distId,
        targetType: 'group',
        targetId: groupId,
        rubricSelections: {
          'criterion-understanding': { levelKey: 'proficient', score: 3 },
          'criterion-application': { levelKey: 'proficient', score: 3 },
          'criterion-reflection': { levelKey: 'proficient', score: 3 },
        },
        baseScore: 27,
        teacherComment: '全組合作良好',
        memberAdjustments: { [world.students[1]!.id]: -1 },
      },
    });
    expect(draft.statusCode).toBe(200);
    expect(draft.json().updatedStudentIds).toHaveLength(2);
    const detailAfterDraft = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${distId}`,
      headers: world.teacher.headers,
    });
    expect(detailAfterDraft.json().draftCount).toBe(2);
    const entries = draft.json().entries as Array<{ studentId: string; finalScore: number }>;
    expect(entries.find((entry) => entry.studentId === world.students[0]!.id)?.finalScore).toBe(27);
    expect(entries.find((entry) => entry.studentId === world.students[1]!.id)?.finalScore).toBe(26);
    const returned = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/submissions/${submissionId}/return`,
      headers: world.teacher.headers,
      payload: { reason: '請補上結論' },
    });
    expect(returned.statusCode).toBe(200);
    const afterReturn = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${distId}`,
      headers: world.teacher.headers,
    });
    expect(afterReturn.json().filterCounts.returned).toBe(2);
    expect(afterReturn.json().filterCounts.pending).toBe(0);
    const resubmit = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '分組v2.pdf', mimeType: 'application/pdf', fileSizeBytes: 2048 },
    });
    expect(resubmit.statusCode).toBe(201);
    expect(resubmit.json().version.versionNo).toBe(2);
    // 發布前隱私：學生與家長分數／評語皆為 null，且無 AI 初評欄位
    const studentBefore = await app.inject({
      method: 'GET',
      url: `/api/v1/student/distributions/${distId}`,
      headers: world.students[0]!.headers,
    });
    expect(studentBefore.statusCode).toBe(200);
    expect(studentBefore.json().publishedGrade).toBeNull();
    expect(studentBefore.json().item.finalScore).toBeNull();
    expect(studentBefore.json().item.teacherComment).toBeNull();
    expect(studentBefore.body).not.toContain('aiPregradeDraft');
    // 家長需核准連結
    const parentBeforeApproval = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/assignments`,
      headers: world.parent.headers,
    });
    expect(parentBeforeApproval.statusCode).toBe(403);
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx.insert(parentStudentLinks).values({
        orgId: world.org.orgId,
        parentUserId: world.parent.id,
        studentUserId: world.students[0]!.id,
        status: 'approved',
        approvedBy: world.teacher.id,
        approvedAt: new Date(),
      });
    });
    const parentBeforePublish = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/assignments`,
      headers: world.parent.headers,
    });
    expect(parentBeforePublish.statusCode).toBe(200);
    expect(parentBeforePublish.json().items[0].finalScore).toBeNull();
    expect(parentBeforePublish.json().items[0].teacherComment).toBeNull();
    expect(parentBeforePublish.body).not.toContain('aiPregradeDraft');
    // 再次儲存草稿後發布
    const draftAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/grades/draft`,
      headers: world.teacher.headers,
      payload: {
        distributionId: distId,
        targetType: 'group',
        targetId: groupId,
        rubricSelections: {
          'criterion-understanding': { levelKey: 'excellent', score: 4 },
          'criterion-application': { levelKey: 'excellent', score: 4 },
          'criterion-reflection': { levelKey: 'proficient', score: 3 },
        },
        baseScore: 28,
        teacherComment: '訂正後很棒',
        memberAdjustments: { [world.students[1]!.id]: -1 },
      },
    });
    expect(draftAgain.statusCode).toBe(200);
    const published = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/publish-grades`,
      headers: world.teacher.headers,
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().publishedCount).toBe(2);
    const studentAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/student/distributions/${distId}`,
      headers: world.students[0]!.headers,
    });
    expect(studentAfter.json().publishedGrade.finalScore).toBe(28);
    expect(studentAfter.json().publishedGrade.teacherComment).toBe('訂正後很棒');
    expect(studentAfter.body).not.toContain('aiPregradeDraft');
    const parentAfter = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/assignments`,
      headers: world.parent.headers,
    });
    expect(parentAfter.json().items[0].finalScore).toBe(28);
    expect(parentAfter.json().items[0].teacherComment).toBe('訂正後很棒');
    expect(parentAfter.json().items[0].rubricSelections['criterion-understanding'].levelKey).toBe('excellent');
    expect(parentAfter.body).not.toContain('aiPregradeDraft');
    // P0-4：已發布成績不可再以草稿端點靜默改分
    const draftAfterPublish = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/grades/draft`,
      headers: world.teacher.headers,
      payload: {
        distributionId: distId,
        targetType: 'student',
        targetId: world.students[0]!.id,
        rubricSelections: {
          'criterion-understanding': { levelKey: 'excellent', score: 4 },
          'criterion-application': { levelKey: 'excellent', score: 4 },
          'criterion-reflection': { levelKey: 'excellent', score: 4 },
        },
        baseScore: 30,
        teacherComment: '靜默改分',
      },
    });
    expect(draftAfterPublish.statusCode).toBe(409);
  });

  it('成績冊全班 LEFT JOIN 含未交生、CSV BOM 與事後改分雙寫稽核', async () => {
    const world = await setupWorld('D', 3);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '平時測驗',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '測驗',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '作答.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    expect(init.statusCode).toBe(201);
    await markVersionReady(world.org.orgId, init.json().versionId as string);
    const draft = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/grades/draft`,
      headers: world.teacher.headers,
      payload: {
        distributionId: distId,
        targetType: 'student',
        targetId: world.students[0]!.id,
        rubricSelections: {
          'criterion-understanding': { levelKey: 'proficient', score: 3 },
          'criterion-application': { levelKey: 'proficient', score: 3 },
          'criterion-reflection': { levelKey: 'proficient', score: 3 },
        },
        baseScore: 25,
        teacherComment: '不錯',
      },
    });
    expect(draft.statusCode).toBe(200);
    const gradebook = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/gradebook`,
      headers: world.teacher.headers,
    });
    expect(gradebook.statusCode).toBe(200);
    expect(gradebook.json().students).toHaveLength(3);
    const missingRows = gradebook.json().students.filter((row: { missingCount: number }) => row.missingCount === 1);
    expect(missingRows).toHaveLength(2);
    const csv = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/gradebook.csv`,
      headers: world.teacher.headers,
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.body.startsWith('\uFEFF')).toBe(true);
    expect(csv.body).toContain('未交');
    const csvAgain = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/gradebook.csv`,
      headers: world.teacher.headers,
    });
    expect(csvAgain.body.startsWith('\uFEFF')).toBe(true);
    const gradeEntryId = draft.json().entries[0].gradeEntryId as string;
    const badOverride = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teacher/grade-entries/${gradeEntryId}/override`,
      headers: world.teacher.headers,
      payload: { gradeEntryId, newFinalScore: 28, reason: '改' },
    });
    expect(badOverride.statusCode).toBe(400);
    const overMaxOverride = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teacher/grade-entries/${gradeEntryId}/override`,
      headers: world.teacher.headers,
      payload: { gradeEntryId, newFinalScore: 31, reason: '超過滿分' },
    });
    expect(overMaxOverride.statusCode).toBe(400);
    const override = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teacher/grade-entries/${gradeEntryId}/override`,
      headers: world.teacher.headers,
      payload: { gradeEntryId, newFinalScore: 28, reason: '重新核對答案後修正' },
    });
    expect(override.statusCode).toBe(200);
    expect(override.json().finalScore).toBe(28);
    const gradebookAfterOverride = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/gradebook`,
      headers: world.teacher.headers,
    });
    expect(gradebookAfterOverride.statusCode).toBe(200);
    const auditLogsDto = gradebookAfterOverride.json().auditLogs as Array<{
      studentName: string;
      beforeScore: number | null;
      afterScore: number | null;
      reason: string;
      actorName: string;
    }>;
    expect(auditLogsDto[0]?.studentName).toBe('學生1');
    expect(auditLogsDto[0]?.beforeScore).toBe(25);
    expect(auditLogsDto[0]?.afterScore).toBe(28);
    expect(auditLogsDto[0]?.reason).toContain('重新核對');
    expect(auditLogsDto[0]?.actorName).toBe('林老師');
    const audits = await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      const gradeAudit = await tx.select().from(gradeAuditLogs).where(eq(gradeAuditLogs.gradeEntryId, gradeEntryId));
      const systemAudit = await tx
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.orgId, world.org.orgId), eq(auditLogs.action, 'assignment.grade_override')));
      return { gradeAudit, systemAudit };
    });
    expect(audits.gradeAudit).toHaveLength(1);
    expect(audits.gradeAudit[0]?.reason).toContain('重新核對');
    expect(audits.systemAudit).toHaveLength(1);
  });


  it('缺交催繳寫入紀錄並在 10 分鐘內冷卻節流', async () => {
    const world = await setupWorld('I', 2);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '催繳測試',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '請繳交',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/remind-missing`,
      headers: world.teacher.headers,
      payload: {},
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().sentCount).toBe(2);
    expect(first.json().cooldownRemainingSeconds).toBeGreaterThan(0);
    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/remind-missing`,
      headers: world.teacher.headers,
      payload: {},
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().sentCount).toBe(0);
    expect(second.json().cooldownRemainingSeconds).toBeGreaterThan(0);
  });


  it('教師作業參考附件預簽名上傳、掃描前下載 404、ready 後下載', async () => {
    const world = await setupWorld('J', 2);
    const init = await app.inject({
      method: 'POST',
      url: '/api/v1/teacher/assignment-attachments/init-upload',
      headers: world.teacher.headers,
      payload: { fileName: '學習單.pdf', mimeType: 'application/pdf', fileSizeBytes: 2048 },
    });
    expect(init.statusCode).toBe(201);
    const attachmentId = init.json().attachmentId as string;
    const originalKey = init.json().originalKey as string;
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '含參考附件作業',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '請參考附件',
      attachments: [
        {
          attachmentId,
          name: '學習單.pdf',
          mimeType: 'application/pdf',
          originalKey,
          scanStatus: 'pending',
          sizeBytes: 2048,
        },
      ],
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    expect(enqueuedAttachments.some((item) => item.attachmentId === attachmentId)).toBe(true);
    const before = await app.inject({
      method: 'GET',
      url: `/api/v1/assignment-attachments/${assignment.id}/${attachmentId}/download`,
      headers: world.teacher.headers,
    });
    expect(before.statusCode).toBe(404);
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      const rows = await tx.select().from(assignments).where(eq(assignments.id, assignment.id));
      const list = rows[0]!.attachments as Array<Record<string, unknown>>;
      const updated = list.map((item) =>
        item.attachmentId === attachmentId
          ? {
              ...item,
              scanStatus: 'ready',
              s3Key: `assignments/attachments/${world.org.orgId}/${attachmentId}`,
              originalKey: null,
            }
          : item,
      );
      await tx.update(assignments).set({ attachments: updated }).where(eq(assignments.id, assignment.id));
    });
    const after = await app.inject({
      method: 'GET',
      url: `/api/v1/assignment-attachments/${assignment.id}/${attachmentId}/download`,
      headers: world.teacher.headers,
    });
    expect(after.statusCode).toBe(200);
    expect(after.json().fileName).toBe('學習單.pdf');
  });

  it('AI 草擬與初評無金鑰優雅降級、受 ai_tutor 控制且不寫入正式分數', async () => {
    const world = await setupWorld('E', 2);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: 'AI 測試作業',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '說明',
      rubricSnapshot: buildDefaultRubricSnapshot('自然'),
    });
    const distId = assignment.distributions[0].id as string;
    const draftRes = await app.inject({
      method: 'POST',
      url: '/api/v1/assignments/ai-draft',
      headers: world.teacher.headers,
      payload: { unitName: '生態系', subject: '自然', gradeBand: '高中', courseId: world.course.id },
    });
    expect(draftRes.statusCode).toBe(200);
    expect(draftRes.json().mode).toBe('fallback');
    expect(draftRes.json().draft.rubricSnapshot.criteria).toHaveLength(3);
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '作品.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    const versionId = init.json().versionId as string;
    await markVersionReady(world.org.orgId, versionId);
    const pregrade = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/ai-pregrade`,
      headers: world.teacher.headers,
      payload: { targetType: 'student', targetId: world.students[0]!.id },
    });
    expect(pregrade.statusCode).toBe(200);
    expect(pregrade.json().mode).toBe('fallback');
    const gradeRows = await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, (tx) =>
      tx
        .select()
        .from(gradeEntries)
        .where(
          and(
            eq(gradeEntries.distributionId, distId),
            eq(gradeEntries.studentId, world.students[0]!.id),
          ),
        ),
    );
    expect(gradeRows[0]?.aiPregradeDraft).not.toBeNull();
    expect(gradeRows[0]?.gradingStatus).toBe('ungraded');
    expect(gradeRows[0]?.finalScore).toBeNull();
    expect(gradeRows[0]?.teacherComment).toBe('');
    const aiAudits = await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, (tx) =>
      tx
        .select()
        .from(aiAuditEvents)
        .where(eq(aiAuditEvents.orgId, world.org.orgId)),
    );
    expect(aiAudits.length).toBeGreaterThanOrEqual(2);
    const studentDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/student/distributions/${distId}`,
      headers: world.students[0]!.headers,
    });
    expect(studentDetail.body).not.toContain('aiPregradeDraft');
    // 關閉 ai_tutor 課程覆寫
    const patchFlags = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: { moduleFlags: { ai_tutor: false } },
    });
    expect(patchFlags.statusCode).toBe(200);
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/assignments/ai-draft',
      headers: world.teacher.headers,
      payload: { unitName: '生態系', courseId: world.course.id },
    });
    expect(blocked.statusCode).toBe(404);
  });

  it('雙盲同儕互評配對、匿名投影、<5 人遮蔽、離群排除與重複提交', async () => {
    const world = await setupWorld('F', 5);
    const flagsF = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: { moduleFlags: { peer_review: true } },
    });
    expect(flagsF.statusCode).toBe(200);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '互評練習',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '互評',
      peerReviewEnabled: true,
      peerReviewCount: 2,
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    for (const student of world.students) {
      const init = await app.inject({
        method: 'POST',
        url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
        headers: student.headers,
        payload: { fileName: `${student.id}.pdf`, mimeType: 'application/pdf', fileSizeBytes: 1024 },
      });
      expect(init.statusCode).toBe(201);
      await markVersionReady(world.org.orgId, init.json().versionId as string);
    }
    const allocated = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/peer-reviews/allocate`,
      headers: world.teacher.headers,
    });
    expect(allocated.statusCode).toBe(200);
    expect(allocated.json().validSubmissionCount).toBe(5);
    expect(allocated.json().anonymousScoreHidden).toBe(false);
    expect(allocated.json().allocatedCount).toBe(10);
    const studentList = await app.inject({
      method: 'GET',
      url: `/api/v1/student/distributions/${distId}/peer-reviews`,
      headers: world.students[0]!.headers,
    });
    expect(studentList.statusCode).toBe(200);
    expect(studentList.json().assignments).toHaveLength(2);
    expect(studentList.json().anonymousScoreHidden).toBe(false);
    for (const other of world.students.slice(1)) {
      expect(studentList.body).not.toContain(other.id);
      expect(studentList.body).not.toContain(other.token);
    }
    expect(studentList.body).not.toContain('林老師');
    const firstAssign = studentList.json().assignments[0];
    const submit = await app.inject({
      method: 'POST',
      url: `/api/v1/student/peer-reviews/${firstAssign.id}`,
      headers: world.students[0]!.headers,
      payload: {
        peerReviewAssignmentId: firstAssign.id,
        rubricSelections: { 'criterion-understanding': { levelKey: 'proficient', score: 3 } },
        comment: '寫得非常棒',
      },
    });
    expect(submit.statusCode).toBe(200);
    expect(submit.json().isOutlierFlagged).toBe(true);
    // P1-5：互評者可匿名檢視作品，下載檔名改為匿名代號且不帶作者資訊
    const peerDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/submission-versions/${firstAssign.versionId}/download`,
      headers: world.students[0]!.headers,
    });
    const anonymizedFileName = `${firstAssign.blindLabel.replace(/[^\p{L}\p{N}#-]+/gu, '_')}.pdf`;
    expect(peerDownload.statusCode).toBe(200);
    expect(peerDownload.json().fileName).toBe(anonymizedFileName);
    expect(peerDownload.json().fileName).not.toContain(world.students[1]!.id);
    expect(downloadCalls[downloadCalls.length - 1]?.fileName).toBe(anonymizedFileName);
    // P1-4：已有完成互評時，重新配對預設 409；force: true 才允許
    const allocateAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/peer-reviews/allocate`,
      headers: world.teacher.headers,
    });
    expect(allocateAgain.statusCode).toBe(409);
    const summary = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${distId}/peer-reviews/summary`,
      headers: world.teacher.headers,
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().assignments).toHaveLength(10);
    const reviewId = summary.json().assignments.find((item: { status: string }) => item.status === 'completed').review.id as string;
    const exclude = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teacher/peer-reviews/${reviewId}/exclude`,
      headers: world.teacher.headers,
      payload: { isExcluded: true, excludedReason: '內容過短' },
    });
    expect(exclude.statusCode).toBe(200);
    expect(exclude.json().isExcluded).toBe(true);
    const allocateForced = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/peer-reviews/allocate`,
      headers: world.teacher.headers,
      payload: { force: true },
    });
    expect(allocateForced.statusCode).toBe(200);
    // <5 人遮蔽：2 人課程
    const small = await setupWorld('G', 2);
    const flagsG = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${small.course.id}/module-flags`,
      headers: small.teacher.headers,
      payload: { moduleFlags: { peer_review: true } },
    });
    expect(flagsG.statusCode).toBe(200);
    const smallAssignment = await createAssignmentViaApi(small.teacher.headers, {
      title: '小人數互評',
      courseIds: [small.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '互評',
      peerReviewEnabled: true,
      peerReviewCount: 1,
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const smallDist = smallAssignment.distributions[0].id as string;
    for (const student of small.students) {
      const init = await app.inject({
        method: 'POST',
        url: `/api/v1/student/distributions/${smallDist}/submissions/init-upload`,
        headers: student.headers,
        payload: { fileName: `${student.id}.pdf`, mimeType: 'application/pdf', fileSizeBytes: 1024 },
      });
      await markVersionReady(small.org.orgId, init.json().versionId as string);
    }
    const smallAllocate = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${smallDist}/peer-reviews/allocate`,
      headers: small.teacher.headers,
    });
    expect(smallAllocate.statusCode).toBe(200);
    expect(smallAllocate.json().anonymousScoreHidden).toBe(true);
    const smallList = await app.inject({
      method: 'GET',
      url: `/api/v1/student/distributions/${smallDist}/peer-reviews`,
      headers: small.students[0]!.headers,
    });
    expect(smallList.json().anonymousScoreHidden).toBe(true);
  });

  it('加入學習歷程草稿受 portfolio_draft 控制，家長投影受 parent_digest 與核准連結控制', async () => {
    const world = await setupWorld('H', 2);
    const flagsH = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: { moduleFlags: { portfolio_draft: true, parent_digest: true } },
    });
    expect(flagsH.statusCode).toBe(200);
    const lessonId = randomUUID();
    const sessionId = randomUUID();
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx.insert(lessons).values({
        id: lessonId,
        orgId: world.org.orgId,
        authorId: world.teacher.id,
        title: '測試教案',
        subject: '自然',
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
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '歷程作品',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '可轉入歷程',
      lessonId,
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '作品.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    await markVersionReady(world.org.orgId, init.json().versionId as string);
    const exported = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/export-portfolio`,
      headers: world.students[0]!.headers,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.json().artifactId).toBeTruthy();
    const exportedAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/export-portfolio`,
      headers: world.students[0]!.headers,
    });
    expect(exportedAgain.statusCode).toBe(200);
    expect(exportedAgain.json().artifactId).toBe(exported.json().artifactId);
    // 家長核准後可讀；parent_digest 關閉則不露出
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx.insert(parentStudentLinks).values({
        orgId: world.org.orgId,
        parentUserId: world.parent.id,
        studentUserId: world.students[0]!.id,
        status: 'approved',
        approvedBy: world.teacher.id,
        approvedAt: new Date(),
      });
    });
    const parentOk = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/assignments`,
      headers: world.parent.headers,
    });
    expect(parentOk.statusCode).toBe(200);
    expect(parentOk.json().items.length).toBeGreaterThan(0);
    const patchParentFlag = await app.inject({
      method: 'PATCH',
      url: `/api/v1/courses/${world.course.id}/module-flags`,
      headers: world.teacher.headers,
      payload: { moduleFlags: { parent_digest: false, portfolio_draft: false } },
    });
    expect(patchParentFlag.statusCode).toBe(200);
    const parentHidden = await app.inject({
      method: 'GET',
      url: `/api/v1/parent/children/${world.students[0]!.id}/assignments`,
      headers: world.parent.headers,
    });
    expect(parentHidden.statusCode).toBe(200);
    expect(parentHidden.json().items).toHaveLength(0);
    const portfolioBlocked = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/export-portfolio`,
      headers: world.students[0]!.headers,
    });
    expect(portfolioBlocked.statusCode).toBe(404);
  });
  it('P0-1 附件偽造掃描欄位或跨租戶金鑰被拒，合法附件強制 pending/null', async () => {
    const world = await setupWorld('K', 1);
    const otherOrg = await registerOrg('K2');
    const dueAt = new Date(Date.now() + 86400000).toISOString();
    const forgedId = randomUUID();
    const forged = await app.inject({
      method: 'POST',
      url: '/api/v1/assignments',
      headers: world.teacher.headers,
      payload: {
        title: '偽造附件',
        courseIds: [world.course.id],
        dueAt,
        description: '不應成功',
        attachments: [
          {
            attachmentId: forgedId,
            name: 'evil.pdf',
            mimeType: 'application/pdf',
            originalKey: `quarantine/assignments/attachments/${otherOrg.orgId}/${forgedId}`,
            scanStatus: 'ready',
            s3Key: `assignments/${otherOrg.orgId}/${forgedId}`,
            contentSha256: 'a'.repeat(64),
            scannedAt: new Date().toISOString(),
            scanResult: 'clean',
          },
        ],
      },
    });
    expect(forged.statusCode).toBe(400);
    const badId = await app.inject({
      method: 'POST',
      url: '/api/v1/assignments',
      headers: world.teacher.headers,
      payload: {
        title: '非法 ID',
        courseIds: [world.course.id],
        dueAt,
        description: '不應成功',
        attachments: [
          {
            attachmentId: 'not-a-uuid',
            name: 'evil.pdf',
            mimeType: 'application/pdf',
            originalKey: `quarantine/assignments/attachments/${world.org.orgId}/not-a-uuid`,
          },
        ],
      },
    });
    expect(badId.statusCode).toBe(400);
    const goodId = randomUUID();
    const created = await createAssignmentViaApi(world.teacher.headers, {
      title: '合法附件',
      courseIds: [world.course.id],
      dueAt,
      description: '附件必須 pending',
      attachments: [
        {
          attachmentId: goodId,
          name: 'guide.pdf',
          mimeType: 'application/pdf',
          originalKey: `quarantine/assignments/attachments/${world.org.orgId}/${goodId}`,
          scanStatus: 'ready',
          s3Key: 'assignments/evil',
          contentSha256: 'b'.repeat(64),
          scannedAt: new Date().toISOString(),
          scanResult: 'clean',
        },
      ],
    });
    expect(created.attachments[0].scanStatus).toBe('pending');
    expect(created.attachments[0].s3Key).toBeNull();
    expect(created.attachments[0].contentSha256).toBeNull();
    expect(created.attachments[0].scannedAt).toBeNull();
    expect(created.attachments[0].scanResult).toBeNull();
    expect(
      enqueuedAttachments.some(
        (job) => job.assignmentId === created.id && job.attachmentId === goodId,
      ),
    ).toBe(true);
  });

  it('P0-3 allowLate=false 時退回重交仍可上傳，未交新學生被拒', async () => {
    const world = await setupWorld('L', 2);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '逾時作業',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      allowLate: false,
      description: '不可遲交',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '初版.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    expect(init.statusCode).toBe(201);
    await markVersionReady(world.org.orgId, init.json().versionId as string);
    const returned = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/submissions/${init.json().submissionId}/return`,
      headers: world.teacher.headers,
      payload: { reason: '請補結論' },
    });
    expect(returned.statusCode).toBe(200);
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx
        .update(assignmentDistributions)
        .set({ dueAt: new Date(Date.now() - 3600000) })
        .where(eq(assignmentDistributions.id, distId));
    });
    const resubmit = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '訂正版.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    expect(resubmit.statusCode).toBe(201);
    const otherStudent = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[1]!.headers,
      payload: { fileName: '遲交.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    expect(otherStudent.statusCode).toBe(403);
  });

  it('P0-4 grades/draft 拒絕非在籍學生與超過滿分分數', async () => {
    const world = await setupWorld('M', 1);
    const outsider = await createUser(world.org.orgId, 'student', '未選課學生');
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '越權測試',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '檢查在籍與滿分',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const notEnrolled = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/grades/draft`,
      headers: world.teacher.headers,
      payload: {
        distributionId: distId,
        targetType: 'student',
        targetId: outsider.id,
        rubricSelections: {},
        baseScore: 10,
        teacherComment: '不應寫入',
      },
    });
    expect(notEnrolled.statusCode).toBe(403);
    const overMax = await app.inject({
      method: 'POST',
      url: `/api/v1/teacher/distributions/${distId}/grades/draft`,
      headers: world.teacher.headers,
      payload: {
        distributionId: distId,
        targetType: 'student',
        targetId: world.students[0]!.id,
        rubricSelections: {},
        baseScore: 31,
        teacherComment: '超過滿分',
      },
    });
    expect(overMax.statusCode).toBe(400);
  });

  it('P1-2 成績冊 CSV 中和公式開頭字元', async () => {
    const world = await setupWorld('N', 1);
    const specialNames = ['=1+1', '+2', '-3', '@4', '\t=5', '\r=6'];
    const extraIds: string[] = [];
    for (const name of specialNames) {
      const student = await createUser(world.org.orgId, 'student', name);
      extraIds.push(student.id);
    }
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx.insert(courseEnrollments).values(
        extraIds.map((userId) => ({
          orgId: world.org.orgId,
          courseId: world.course.id,
          userId,
          courseRole: 'student' as const,
        })),
      );
    });
    await createAssignmentViaApi(world.teacher.headers, {
      title: 'CSV 安全',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '檢查 CSV',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const csv = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/courses/${world.course.id}/gradebook.csv`,
      headers: world.teacher.headers,
    });
    expect(csv.statusCode).toBe(200);
    for (const name of specialNames) {
      expect(csv.body).toContain(`'${name}`);
    }
  });

  it('P1-3 無 ready 版本不計有效繳交，維持缺交', async () => {
    const world = await setupWorld('O', 1);
    const assignment = await createAssignmentViaApi(world.teacher.headers, {
      title: '掃描中作業',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '檢查 ready 門檻',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const distId = assignment.distributions[0].id as string;
    const init = await app.inject({
      method: 'POST',
      url: `/api/v1/student/distributions/${distId}/submissions/init-upload`,
      headers: world.students[0]!.headers,
      payload: { fileName: '待掃描.pdf', mimeType: 'application/pdf', fileSizeBytes: 1024 },
    });
    expect(init.statusCode).toBe(201);
    const beforeReady = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${distId}`,
      headers: world.teacher.headers,
    });
    expect(beforeReady.statusCode).toBe(200);
    expect(beforeReady.json().filterCounts).toMatchObject({ missing: 1, pending: 0 });
    expect(beforeReady.json().rows[0].submissionId).toBeNull();
    await markVersionReady(world.org.orgId, init.json().versionId as string);
    const afterReady = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/distributions/${distId}`,
      headers: world.teacher.headers,
    });
    expect(afterReady.statusCode).toBe(200);
    expect(afterReady.json().filterCounts).toMatchObject({ missing: 0, pending: 1 });
    expect(afterReady.json().rows[0].submissionId).toBeTruthy();
  });

  it('P1-4 co_teacher 可於教師作業列表看到合作班級作業', async () => {
    const world = await setupWorld('P', 1);
    const coTeacher = await createUser(world.org.orgId, 'teacher', '協同老師');
    await withTenantContext(db, { orgId: world.org.orgId, userId: world.teacher.id }, async (tx) => {
      await tx.insert(courseEnrollments).values({
        orgId: world.org.orgId,
        courseId: world.course.id,
        userId: coTeacher.id,
        courseRole: 'co_teacher',
      });
    });
    await createAssignmentViaApi(world.teacher.headers, {
      title: '協同班作業',
      courseIds: [world.course.id],
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      description: '協同教師可見',
      rubricSnapshot: buildDefaultRubricSnapshot(),
    });
    const list = await app.inject({
      method: 'GET',
      url: `/api/v1/teacher/assignments?courseId=${world.course.id}`,
      headers: coTeacher.headers,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0].distributions).toHaveLength(1);
  });

});
