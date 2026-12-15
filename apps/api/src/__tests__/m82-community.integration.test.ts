import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  communityAttachments,
  communityGroupMembers,
  communityGroups,
  communityMessages,
  createDb,
  organizations,
  sessions,
  users,
  withTenantContext,
} from '@comclass/db';
import { signToken, verifyToken } from '../modules/auth/jwt.js';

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
        title: '社群測試課',
        curriculumCodes: [],
        payload: { slides: [{ title: '測試', markdown: 'x' }] },
      },
    ],
  };
}

describe('M8.2 學習交流社群 API', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const enqueued: Array<{ orgId: string; attachmentId: string }> = [];
  const published: Array<{ groupId: string; type: string }> = [];
  const media = {
    async putObject() {},
    async createUpload({ assetId }: { assetId: string }) {
      return {
        key: `uploads/test/${assetId}`,
        uploadUrl: `https://s3.test/${assetId}`,
        expiresInSeconds: 300,
      };
    },
    async createCommunityUpload({
      orgId,
      groupId,
      attachmentId,
    }: {
      orgId: string;
      groupId: string;
      attachmentId: string;
    }) {
      return {
        key: `quarantine/community/${orgId}/${groupId}/${attachmentId}`,
        uploadUrl: `https://s3.test/community/${attachmentId}`,
        expiresInSeconds: 300,
      };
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
    enqueueCommunityAttachment: async (input) => {
      enqueued.push(input);
    },
    publishCommunityEvent: async (groupId, event) => {
      published.push({ groupId, type: event.type });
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
        orgName: `社群學校 ${suffix}`,
        orgSlug: `comm-${stamp.toLowerCase()}`,
        email: `comm-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: `管理員-${suffix}`,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    createdOrgIds.push(body.user.orgId as string);
    return {
      token: body.token as string,
      orgId: body.user.orgId as string,
      userId: body.user.id as string,
      headers: { authorization: `Bearer ${body.token}` },
    };
  }

  async function createUser(orgId: string, role: 'teacher' | 'student' | 'parent', name: string) {
    const id = randomUUID();
    await withTenantContext(db, { orgId, userId: null }, async (tx) => {
      await tx.insert(users).values({
        id,
        orgId,
        email: `${id}@comm.test`,
        displayName: name,
        role,
      });
    });
    const token = await signToken({ sub: id, orgId, role }, SECRET);
    return { id, token, headers: { authorization: `Bearer ${token}` } };
  }

  async function setupCourse(_orgId: string, teacher: { headers: Record<string, string> }, student: { headers: Record<string, string> }, name = '高一甲') {
    const courseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses',
      headers: teacher.headers,
      payload: { name, subject: '自然', gradeBand: '高中', academicTerm: '115上' },
    });
    expect(courseRes.statusCode).toBe(201);
    const course = courseRes.json();
    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/courses/enroll-by-code',
      headers: student.headers,
      payload: { enrollCode: course.enrollCode },
    });
    expect(enrollRes.statusCode).toBe(200);
    return course;
  }

  it('自動建群、ws-token 護欄、訊息／編輯／撤回／教師刪除與跨租戶', async () => {
    const orgA = await registerOrg('A');
    const orgB = await registerOrg('B');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');
    const parentA = await createUser(orgA.orgId, 'parent', '王家長');
    const course = await setupCourse(orgA.orgId, teacherA, studentA);

    const teacherGroups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: teacherA.headers,
    });
    expect(teacherGroups.statusCode).toBe(200);
    expect(teacherGroups.json().enabled).toBe(true);
    expect(teacherGroups.json().groups).toHaveLength(1);
    const group = teacherGroups.json().groups[0];
    expect(group.courseId).toBe(course.id);
    expect(group.name).toContain('高一甲');
    const studentGroups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
    });
    expect(studentGroups.json().groups.map((g: { id: string }) => g.id)).toContain(group.id);

    // ws-token：短效、scope=community、綁 groupId；不可打一般 API
    const wsTokenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/ws-token`,
      headers: studentA.headers,
    });
    expect(wsTokenRes.statusCode).toBe(200);
    const wsToken = wsTokenRes.json().wsToken;
    const claims = await verifyToken(wsToken, SECRET);
    expect(claims.scope).toBe('community');
    expect(claims.groupId).toBe(group.id);
    expect(wsTokenRes.json().expiresInSeconds).toBe(600);
    const wsTokenOnApi = await app.inject({
      method: 'GET',
      url: '/api/v1/courses',
      headers: { authorization: `Bearer ${wsToken}` },
    });
    expect(wsTokenOnApi.statusCode).toBe(403);

    // 非成員／跨租戶 404
    const orgBTeacher = await createUser(orgB.orgId, 'teacher', '乙師');
    const crossTenant = await app.inject({
      method: 'GET',
      url: `/api/v1/community/groups/${group.id}`,
      headers: orgBTeacher.headers,
    });
    expect(crossTenant.statusCode).toBe(404);
    const crossTenantWsToken = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/ws-token`,
      headers: orgBTeacher.headers,
    });
    expect(crossTenantWsToken.statusCode).toBe(404);
    const parentGroups = await app.inject({
      method: 'GET',
      url: `/api/v1/community/groups/${group.id}`,
      headers: parentA.headers,
    });
    expect(parentGroups.statusCode).toBe(404);

    // 訊息冪等
    const mutationId = `m-${randomUUID()}`;
    const sent = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: teacherA.headers,
      payload: { content: '各位同學好', clientMutationId: mutationId },
    });
    expect(sent.statusCode).toBe(201);
    const message = sent.json();
    const dup = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: teacherA.headers,
      payload: { content: '重送內容', clientMutationId: mutationId },
    });
    expect(dup.statusCode).toBe(200);
    expect(dup.json().id).toBe(message.id);
    expect(published.filter((event) => event.type === 'community.message.created')).toHaveLength(1);

    const studentMsg = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: studentA.headers,
      payload: { content: '我有一題想問', clientMutationId: `m-${randomUUID()}` },
    });
    expect(studentMsg.statusCode).toBe(201);
    const studentMessage = studentMsg.json();

    // 本人可編輯、他人不可
    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/messages/${studentMessage.id}`,
      headers: studentA.headers,
      payload: { content: '我有一題想問（已補充）' },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().editedAt).toBeTruthy();
    const editOther = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/messages/${studentMessage.id}`,
      headers: teacherA.headers,
      payload: { content: '教師不能編輯' },
    });
    expect(editOther.statusCode).toBe(403);

    // 5 分鐘內撤回；超過 5 分鐘不可撤回
    const withdrawNow = await app.inject({
      method: 'DELETE',
      url: `/api/v1/community/messages/${studentMessage.id}`,
      headers: studentA.headers,
    });
    expect(withdrawNow.statusCode).toBe(200);
    const oldMsgRes = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: studentA.headers,
      payload: { content: '舊訊息', clientMutationId: `m-${randomUUID()}` },
    });
    const oldMsg = oldMsgRes.json();
    await withTenantContext(db, { orgId: orgA.orgId, userId: studentA.id }, async (tx) => {
      await tx
        .update(communityMessages)
        .set({ createdAt: new Date(Date.now() - 10 * 60 * 1000) })
        .where(eq(communityMessages.id, oldMsg.id));
    });
    const withdrawOld = await app.inject({
      method: 'DELETE',
      url: `/api/v1/community/messages/${oldMsg.id}`,
      headers: studentA.headers,
    });
    expect(withdrawOld.statusCode).toBe(403);

    // 教師可軟刪除任何訊息並留稽核
    const teacherDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/community/messages/${message.id}`,
      headers: teacherA.headers,
    });
    expect(teacherDelete.statusCode).toBe(200);
    const history = await app.inject({
      method: 'GET',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: studentA.headers,
    });
    expect(history.statusCode).toBe(200);
    const deletedMessage = history.json().messages.find((m: { id: string }) => m.id === message.id);
    expect(deletedMessage.deletedAt).toBeTruthy();
    expect(deletedMessage.content).toBe('');
  });

  it('公告、雙層置頂、學生上限 2、教師撤銷產生系統通知、偏好與到期唯讀', async () => {
    const orgA = await registerOrg('P');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');
    const studentB = await createUser(orgA.orgId, 'student', '李同學');
    const course = await setupCourse(orgA.orgId, teacherA, studentA);
    // 第二位學生也入班
    await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${course.id}/members`,
      headers: teacherA.headers,
      payload: { userId: studentB.id, courseRole: 'student' },
    });
    const groups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: teacherA.headers,
    });
    const group = groups.json().groups[0];

    const announcement = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/announcements`,
      headers: teacherA.headers,
      payload: { content: '明天帶課本', clientMutationId: `a-${randomUUID()}` },
    });
    expect(announcement.statusCode).toBe(201);
    expect(announcement.json().kind).toBe('announcement');
    expect(announcement.json().pinId).toBeTruthy();
    const studentAnnouncement = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/announcements`,
      headers: studentA.headers,
      payload: { content: '學生不可公告', clientMutationId: `a-${randomUUID()}` },
    });
    expect(studentAnnouncement.statusCode).toBe(403);

    // 學生置頂自己留言最多 2 則
    const ownMessages = [];
    for (let index = 0; index < 3; index += 1) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/community/groups/${group.id}/messages`,
        headers: studentA.headers,
        payload: { content: `學生留言 ${index}`, clientMutationId: `m-${randomUUID()}` },
      });
      expect(res.statusCode).toBe(201);
      ownMessages.push(res.json());
    }
    const pin1 = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/pins`,
      headers: studentA.headers,
      payload: { targetType: 'message', targetId: ownMessages[0].id },
    });
    expect(pin1.statusCode).toBe(201);
    const pin2 = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/pins`,
      headers: studentA.headers,
      payload: { targetType: 'message', targetId: ownMessages[1].id },
    });
    expect(pin2.statusCode).toBe(201);
    const pin3 = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/pins`,
      headers: studentA.headers,
      payload: { targetType: 'message', targetId: ownMessages[2].id },
    });
    expect(pin3.statusCode).toBe(409);
    const studentPinOther = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/pins`,
      headers: studentA.headers,
      payload: { targetType: 'message', targetId: announcement.json().id },
    });
    expect(studentPinOther.statusCode).toBe(403);
    const studentRevokeTeacher = await app.inject({
      method: 'DELETE',
      url: `/api/v1/community/groups/${group.id}/pins/${announcement.json().pinId}`,
      headers: studentA.headers,
    });
    expect(studentRevokeTeacher.statusCode).toBe(403);

    // 教師撤銷學生置頂 → 系統已處理通知
    const teacherRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/community/groups/${group.id}/pins/${pin1.json().pin.id}`,
      headers: teacherA.headers,
    });
    expect(teacherRevoke.statusCode).toBe(200);
    expect(teacherRevoke.json().systemMessage.kind).toBe('system');
    expect(teacherRevoke.json().systemMessage.content).toContain('教師已撤銷');

    // 個人群組偏好與未讀歸零
    const prefRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${group.id}/prefs`,
      headers: studentA.headers,
      payload: { sortOrder: 2, stickyNoteText: '考前複習', stickyNoteColor: 'rose' },
    });
    expect(prefRes.statusCode).toBe(200);
    expect(prefRes.json().stickyNoteColor).toBe('rose');
    const readRes = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/read`,
      headers: studentA.headers,
    });
    expect(readRes.statusCode).toBe(200);
    const groupsAfterRead = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
    });
    const listed = groupsAfterRead.json().groups.find((g: { id: string }) => g.id === group.id);
    expect(listed.unreadCount).toBe(0);
    expect(listed.prefs.stickyNoteText).toBe('考前複習');

    // 公告模式：學生不可發言；討論模式恢復
    const toAnnouncement = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${group.id}`,
      headers: teacherA.headers,
      payload: { mode: 'announcement' },
    });
    expect(toAnnouncement.statusCode).toBe(200);
    const studentPostInAnnouncement = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: studentA.headers,
      payload: { content: '公告模式不可發', clientMutationId: `m-${randomUUID()}` },
    });
    expect(studentPostInAnnouncement.statusCode).toBe(403);
    const teacherPostInAnnouncement = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: teacherA.headers,
      payload: { content: '教師可發', clientMutationId: `m-${randomUUID()}` },
    });
    expect(teacherPostInAnnouncement.statusCode).toBe(201);
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${group.id}`,
      headers: teacherA.headers,
      payload: { mode: 'discussion' },
    });

    // auto_close_at 到期唯讀與延長（null 永不關閉）
    const closeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${group.id}`,
      headers: teacherA.headers,
      payload: { autoCloseAt: new Date(Date.now() - 1000).toISOString() },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().isClosed).toBe(true);
    const closedPost = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: teacherA.headers,
      payload: { content: '關閉後不可發', clientMutationId: `m-${randomUUID()}` },
    });
    expect(closedPost.statusCode).toBe(409);
    const reopen = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${group.id}`,
      headers: teacherA.headers,
      payload: { autoCloseAt: null },
    });
    expect(reopen.statusCode).toBe(200);
    expect(reopen.json().isClosed).toBe(false);
    expect(reopen.json().autoCloseAt).toBeNull();
  });

  it('附件掃描流程（ready 前下載 404）、檔案庫、通訊錄無個資、學生建群與立即開課', async () => {
    const orgA = await registerOrg('F');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');
    const studentB = await createUser(orgA.orgId, 'student', '李同學');
    const course = await setupCourse(orgA.orgId, teacherA, studentA);
    await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${course.id}/members`,
      headers: teacherA.headers,
      payload: { userId: studentB.id, courseRole: 'student' },
    });
    const studentBGroups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: studentB.headers,
    });
    expect(studentBGroups.statusCode).toBe(200);
    expect(studentBGroups.json().groups.length).toBeGreaterThanOrEqual(1);
    const groups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
    });
    const group = groups.json().groups[0];

    // 附件上傳：pending 下載 404 → finalize enqueue → worker 後 ready 可下載
    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/attachments`,
      headers: studentA.headers,
      payload: {
        fileName: '語音留言.webm',
        mimeType: 'audio/webm',
        sizeBytes: 2048,
        kind: 'voice',
        durationMs: 1500,
      },
    });
    expect(uploadRes.statusCode).toBe(201);
    const upload = uploadRes.json();
    expect(upload.uploadUrl).toContain('https://s3.test/community/');
    expect(upload.attachment.status).toBe('pending');
    const downloadPending = await app.inject({
      method: 'GET',
      url: `/api/v1/community/attachments/${upload.attachment.id}/download`,
      headers: studentA.headers,
    });
    expect(downloadPending.statusCode).toBe(404);
    const finalizeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/attachments/${upload.attachment.id}/finalize`,
      headers: studentA.headers,
    });
    expect(finalizeRes.statusCode).toBe(202);
    expect(enqueued.some((job) => job.attachmentId === upload.attachment.id)).toBe(true);
    const downloadScanning = await app.inject({
      method: 'GET',
      url: `/api/v1/community/attachments/${upload.attachment.id}/download`,
      headers: studentA.headers,
    });
    expect(downloadScanning.statusCode).toBe(404);
    // 模擬 Worker 掃描完成
    await withTenantContext(db, { orgId: orgA.orgId, userId: null }, async (tx) => {
      await tx
        .update(communityAttachments)
        .set({
          status: 'ready',
          s3Key: `community/${orgA.orgId}/${upload.attachment.id}`,
          scanResult: 'clamav',
          exifStripped: true,
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
        })
        .where(eq(communityAttachments.id, upload.attachment.id));
    });
    const downloadReady = await app.inject({
      method: 'GET',
      url: `/api/v1/community/attachments/${upload.attachment.id}/download`,
      headers: studentA.headers,
    });
    expect(downloadReady.statusCode).toBe(200);
    expect(downloadReady.json().url).toContain('https://s3.test/community/');
    const metaReady = await app.inject({
      method: 'GET',
      url: `/api/v1/community/attachments/${upload.attachment.id}`,
      headers: studentA.headers,
    });
    expect(metaReady.statusCode).toBe(200);
    expect(metaReady.json().url).toContain('https://s3.test/community/');
    const filesRes = await app.inject({
      method: 'GET',
      url: `/api/v1/community/groups/${group.id}/files`,
      headers: studentA.headers,
    });
    expect(filesRes.statusCode).toBe(200);
    expect(filesRes.json().files.map((f: { id: string }) => f.id)).toContain(upload.attachment.id);
    const sendWithAttachment = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/messages`,
      headers: studentA.headers,
      payload: {
        clientMutationId: `m-${randomUUID()}`,
        attachmentIds: [upload.attachment.id],
      },
    });
    expect(sendWithAttachment.statusCode).toBe(201);
    expect(sendWithAttachment.json().attachments).toHaveLength(1);
    const teacherPinAttachment = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/pins`,
      headers: teacherA.headers,
      payload: { targetType: 'attachment', targetId: upload.attachment.id },
    });
    expect(teacherPinAttachment.statusCode).toBe(201);
    expect(teacherPinAttachment.json().pin.targetAttachmentId).toBe(upload.attachment.id);
    const studentPinAttachment = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/pins`,
      headers: studentA.headers,
      payload: { targetType: 'attachment', targetId: upload.attachment.id },
    });
    expect(studentPinAttachment.statusCode).toBe(403);

    // 通訊錄無 email/phone，學生 403
    const contacts = await app.inject({
      method: 'GET',
      url: '/api/v1/community/contacts?q=王',
      headers: teacherA.headers,
    });
    expect(contacts.statusCode).toBe(200);
    expect(contacts.json().contacts.length).toBeGreaterThan(0);
    expect(contacts.json().contacts[0]).not.toHaveProperty('email');
    expect(JSON.stringify(contacts.json())).not.toContain('@comm.test');
    const studentContacts = await app.inject({
      method: 'GET',
      url: '/api/v1/community/contacts',
      headers: studentA.headers,
    });
    expect(studentContacts.statusCode).toBe(403);

    // 學生建群：student_group_start 預設 false → 403；開啟後可限拉同班同學且教師自動加入
    const beforeFlag = await app.inject({
      method: 'GET',
      url: `/api/v1/community/classmates?courseId=${course.id}`,
      headers: studentA.headers,
    });
    expect(beforeFlag.statusCode).toBe(403);
    const setFlag = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: orgA.headers,
      payload: { defaultModuleFlags: { student_group_start: true } },
    });
    expect(setFlag.statusCode).toBe(200);
    const classmates = await app.inject({
      method: 'GET',
      url: `/api/v1/community/classmates?courseId=${course.id}`,
      headers: studentA.headers,
    });
    expect(classmates.statusCode).toBe(200);
    expect(classmates.json().contacts.map((c: { id: string }) => c.id)).toContain(studentB.id);
    const outsider = await app.inject({
      method: 'POST',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
      payload: {
        courseId: course.id,
        name: '自然討論小組',
        memberIds: [studentB.id, randomUUID()],
      },
    });
    expect(outsider.statusCode).toBe(400);
    const studentGroupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
      payload: {
        courseId: course.id,
        name: '自然討論小組',
        memberIds: [studentB.id],
      },
    });
    expect(studentGroupRes.statusCode).toBe(201);
    const studentGroup = studentGroupRes.json();
    expect(studentGroup.myRole).toBe('student');
    expect(studentGroup.members.some((m: { userId: string; memberRole: string }) => m.userId === teacherA.id && m.memberRole === 'teacher')).toBe(true);

    // 群組立即開課：online＋免教案快開附共用白板
    const startClass = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/start-class`,
      headers: teacherA.headers,
    });
    expect(startClass.statusCode).toBe(201);
    const session = startClass.json();
    expect(session.deliveryMode).toBe('online');
    expect(session.auditPolicy).toBe('enrolled_only');
    expect(session.activeBlockId).toBeTruthy();
    const sessionRows = await withTenantContext(
      db,
      { orgId: orgA.orgId, userId: teacherA.id },
      (tx) => tx.select().from(sessions).where(eq(sessions.id, session.sessionId)),
    );
    expect(sessionRows[0]?.lessonSnapshotJson.blocks[0]?.type).toBe('whiteboard');
    const studentStart = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${group.id}/start-class`,
      headers: studentA.headers,
    });
    expect(studentStart.statusCode).toBe(403);

    // 無 courseId 課堂可由下課總結頁一鍵建群
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: teacherA.headers,
      payload: {
        title: '無班級課',
        subject: '綜合',
        gradeBand: '高中',
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
        ast: lessonAst(),
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: teacherA.headers,
      payload: { lessonId: lessonRes.json().id, startMode: 'live', deliveryMode: 'general' },
    });
    expect(sessionRes.statusCode).toBe(201);
    const oneClickGroup = await app.inject({
      method: 'POST',
      url: '/api/v1/community/groups',
      headers: teacherA.headers,
      payload: { sessionId: sessionRes.json().sessionId, name: '課後討論' },
    });
    expect(oneClickGroup.statusCode).toBe(201);
    expect(oneClickGroup.json().kind).toBe('class');
  });

  it('課堂結束補建課程群組（補償），且無 courseId 課不自動建群', async () => {
    const orgA = await registerOrg('END');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');
    const course = await setupCourse(orgA.orgId, teacherA, studentA, '補償班');
    const lessonRes = await app.inject({
      method: 'POST',
      url: '/api/v1/lessons',
      headers: teacherA.headers,
      payload: {
        title: '補償測試課',
        subject: '自然',
        gradeBand: '高中',
        visibility: 'private',
        contentLicense: 'all_rights_reserved',
        ast: lessonAst(),
      },
    });
    expect(lessonRes.statusCode).toBe(201);
    // 刪除課程群組模擬漏建／舊資料，再由課堂結束補建
    const groupRows = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, async (tx) => {
      const rows = await tx.select().from(communityGroups).where(eq(communityGroups.courseId, course.id));
      if (rows[0]) {
        await tx.delete(communityGroups).where(eq(communityGroups.id, rows[0].id));
      }
      return rows;
    });
    expect(groupRows).toHaveLength(1);
    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: teacherA.headers,
      payload: {
        lessonId: lessonRes.json().id,
        courseId: course.id,
        startMode: 'live',
        deliveryMode: 'general',
      },
    });
    expect(sessionRes.statusCode).toBe(201);
    const endRes = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionRes.json().sessionId}/end`,
      headers: teacherA.headers,
    });
    expect(endRes.statusCode).toBe(200);
    const recreated = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
      tx.select().from(communityGroups).where(eq(communityGroups.courseId, course.id)),
    );
    expect(recreated).toHaveLength(1);
    expect(recreated[0]?.kind).toBe('course');

    // 無 courseId 課堂不自動建群
    const noCourseSession = await app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: teacherA.headers,
      payload: { lessonId: lessonRes.json().id, startMode: 'live', deliveryMode: 'general' },
    });
    expect(noCourseSession.statusCode).toBe(201);
    const noCourseEnd = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${noCourseSession.json().sessionId}/end`,
      headers: teacherA.headers,
    });
    expect(noCourseEnd.statusCode).toBe(200);
    const sessionGroups = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
      tx
        .select()
        .from(communityGroups)
        .where(eq(communityGroups.sessionId, noCourseSession.json().sessionId)),
    );
    expect(sessionGroups).toHaveLength(0);
  });

  it('公告模式禁止學生上傳／finalize、附件不可重複綁定、建立群組可帶 autoCloseAt、lazy 補建建立者正確', async () => {
    const orgA = await registerOrg('GUARD');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');
    const studentB = await createUser(orgA.orgId, 'student', '李同學');
    const course = await setupCourse(orgA.orgId, teacherA, studentA);
    await app.inject({
      method: 'POST',
      url: `/api/v1/courses/${course.id}/members`,
      headers: teacherA.headers,
      payload: { userId: studentB.id, courseRole: 'student' },
    });
    const flagRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: orgA.headers,
      payload: { defaultModuleFlags: { student_group_start: true } },
    });
    expect(flagRes.statusCode).toBe(200);

    // lazy 補建：刪除課程群組後由學生 GET groups 觸發，createdBy 應為課程建立者（教師）並補齊教師成員
    const initialGroups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
    });
    const initialGroup = initialGroups.json().groups.find((g: { courseId: string | null }) => g.courseId === course.id);
    expect(initialGroup).toBeTruthy();
    await withTenantContext(db, { orgId: orgA.orgId, userId: null }, async (tx) => {
      await tx.delete(communityGroups).where(eq(communityGroups.id, initialGroup.id));
    });
    const lazyGroups = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
    });
    expect(lazyGroups.statusCode).toBe(200);
    const lazyGroup = lazyGroups.json().groups.find((g: { courseId: string | null }) => g.courseId === course.id);
    expect(lazyGroup).toBeTruthy();
    const lazyRows = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
      tx.select().from(communityGroups).where(eq(communityGroups.id, lazyGroup.id)),
    );
    expect(lazyRows[0]?.createdBy).toBe(teacherA.id);
    const lazyMembers = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
      tx.select().from(communityGroupMembers).where(eq(communityGroupMembers.groupId, lazyGroup.id)),
    );
    expect(lazyMembers.some((m) => m.userId === teacherA.id && m.memberRole === 'teacher')).toBe(true);

    // 建立群組可直接帶 autoCloseAt（學生與教師皆可）
    const futureClose = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const studentGroupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/community/groups',
      headers: studentA.headers,
      payload: {
        courseId: course.id,
        name: '定時討論小組',
        memberIds: [studentB.id],
        autoCloseAt: futureClose,
      },
    });
    expect(studentGroupRes.statusCode).toBe(201);
    expect(studentGroupRes.json().autoCloseAt).toBe(futureClose);
    const teacherGroupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/community/groups',
      headers: teacherA.headers,
      payload: {
        name: '教研小組',
        memberIds: [studentA.id],
        autoCloseAt: futureClose,
      },
    });
    expect(teacherGroupRes.statusCode).toBe(201);
    expect(teacherGroupRes.json().autoCloseAt).toBe(futureClose);

    // 公告模式：學生上傳新附件與 finalize 既有附件皆 403
    const groupId = lazyGroup.id;
    const uploadPending = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/attachments`,
      headers: studentA.headers,
      payload: {
        fileName: '討論稿.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1200,
      },
    });
    expect(uploadPending.statusCode).toBe(201);
    const pendingId = uploadPending.json().attachment.id;
    const toAnnouncement = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${groupId}`,
      headers: teacherA.headers,
      payload: { mode: 'announcement' },
    });
    expect(toAnnouncement.statusCode).toBe(200);
    const uploadInAnnouncement = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/attachments`,
      headers: studentA.headers,
      payload: {
        fileName: '公告模式不可上傳.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1200,
      },
    });
    expect(uploadInAnnouncement.statusCode).toBe(403);
    const finalizeInAnnouncement = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/attachments/${pendingId}/finalize`,
      headers: studentA.headers,
    });
    expect(finalizeInAnnouncement.statusCode).toBe(403);
    const backToDiscussion = await app.inject({
      method: 'PATCH',
      url: `/api/v1/community/groups/${groupId}`,
      headers: teacherA.headers,
      payload: { mode: 'discussion' },
    });
    expect(backToDiscussion.statusCode).toBe(200);

    // 恢復討論模式後 finalize → ready → 第一次綁定成功，第二次綁定同附件 409
    const finalizeOk = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/attachments/${pendingId}/finalize`,
      headers: studentA.headers,
    });
    expect(finalizeOk.statusCode).toBe(202);
    await withTenantContext(db, { orgId: orgA.orgId, userId: null }, async (tx) => {
      await tx
        .update(communityAttachments)
        .set({
          status: 'ready',
          s3Key: `community/${orgA.orgId}/${pendingId}`,
          scanResult: 'clamav',
        })
        .where(eq(communityAttachments.id, pendingId));
    });
    const firstBind = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/messages`,
      headers: studentA.headers,
      payload: {
        clientMutationId: `bind-${randomUUID()}`,
        attachmentIds: [pendingId],
      },
    });
    expect(firstBind.statusCode).toBe(201);
    const secondBind = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/messages`,
      headers: studentA.headers,
      payload: {
        clientMutationId: `bind-${randomUUID()}`,
        content: '重複綁定',
        attachmentIds: [pendingId],
      },
    });
    expect(secondBind.statusCode).toBe(409);

    // failed 附件不可發送（409）
    const failedUpload = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/attachments`,
      headers: studentA.headers,
      payload: {
        fileName: '壞檔.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1200,
      },
    });
    expect(failedUpload.statusCode).toBe(201);
    const failedId = failedUpload.json().attachment.id;
    await withTenantContext(db, { orgId: orgA.orgId, userId: null }, async (tx) => {
      await tx
        .update(communityAttachments)
        .set({ status: 'failed', scanResult: 'error' })
        .where(eq(communityAttachments.id, failedId));
    });
    const sendFailed = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/messages`,
      headers: studentA.headers,
      payload: {
        clientMutationId: `failed-${randomUUID()}`,
        content: '失敗附件',
        attachmentIds: [failedId],
      },
    });
    expect(sendFailed.statusCode).toBe(409);
  });

  it('learning_community 關閉時隱藏／拒存取，恢復後可用', async () => {
    const orgA = await registerOrg('OFF');
    const teacherA = await createUser(orgA.orgId, 'teacher', '林老師');
    const studentA = await createUser(orgA.orgId, 'student', '王同學');
    await setupCourse(orgA.orgId, teacherA, studentA);
    const before = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: teacherA.headers,
    });
    const groupId = before.json().groups[0].id;
    const off = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: orgA.headers,
      payload: { defaultModuleFlags: { learning_community: false } },
    });
    expect(off.statusCode).toBe(200);
    const listOff = await app.inject({
      method: 'GET',
      url: '/api/v1/community/groups',
      headers: teacherA.headers,
    });
    expect(listOff.statusCode).toBe(200);
    expect(listOff.json().groups).toHaveLength(0);
    const detailOff = await app.inject({
      method: 'GET',
      url: `/api/v1/community/groups/${groupId}`,
      headers: teacherA.headers,
    });
    expect(detailOff.statusCode).toBe(404);
    const wsOff = await app.inject({
      method: 'POST',
      url: `/api/v1/community/groups/${groupId}/ws-token`,
      headers: teacherA.headers,
    });
    expect(wsOff.statusCode).toBe(404);
    const on = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/module-flags',
      headers: orgA.headers,
      payload: { defaultModuleFlags: { learning_community: true } },
    });
    expect(on.statusCode).toBe(200);
    const detailOn = await app.inject({
      method: 'GET',
      url: `/api/v1/community/groups/${groupId}`,
      headers: teacherA.headers,
    });
    expect(detailOn.statusCode).toBe(200);
  });
});
