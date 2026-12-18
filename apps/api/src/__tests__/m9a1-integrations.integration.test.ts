import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  assignmentDistributions,
  assignments,
  courseEnrollments,
  courses,
  createDb,
  gradeEntries,
  integrationDeliveryLogs,
  integrationEndpoints,
  lessons,
  users,
  withTenantContext,
} from '@comclass/db';
import { buildApiApp } from '../app.js';
import type { ByosArchiveAdapter } from '../modules/integrations/byos.js';
import { buildXlsx, neutralizeCsvFormula } from '../modules/integrations/grades.js';
import { buildPadsStatements } from '../modules/integrations/xapi.js';
import { XapiStatementSchema } from '@comclass/contracts';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';
const MASTER = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';

describe('M9A-1 台灣現場四合一互通底座 API', () => {
  const { db, pool } = createDb(
    process.env.TEST_DATABASE_URL ??
      'postgres://comclass_app:comclass_app@localhost:5432/comclass_test',
  );
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  let app: ReturnType<typeof buildApiApp>;
  let adminToken = '';
  let orgId = '';
  let teacherToken = '';
  let studentToken = '';
  let parentToken = '';
  let courseId = '';
  let publishedDistributionId = '';
  let draftDistributionId = '';
  let publishedEntryId = '';
  const enqueueSpy = vi.fn(async () => undefined);
  const purgeSpy = vi.fn(async (_input: unknown) => undefined);
  const adapterState: { fail?: boolean; objects: Map<string, { body: Buffer; sha: string }> } = {
    objects: new Map(),
  };
  const fakeAdapter: ByosArchiveAdapter = {
    kind: 'byos_s3',
    async putObject(input) {
      if (adapterState.fail) throw new Error('mock S3 寫入失敗');
      adapterState.objects.set(input.remoteKey, { body: input.body, sha: input.sha256 });
      return { remoteKey: input.remoteKey };
    },
    async headObject(remoteKey) {
      if (adapterState.fail) return { exists: false };
      const object = adapterState.objects.get(remoteKey);
      if (!object) return { exists: false };
      return { exists: true, size: object.body.length, sha256: object.sha };
    },
  };

  beforeAll(async () => {
    process.env.BYOK_MASTER_KEY = MASTER;
    app = buildApiApp({
      db,
      jwtSecret: SECRET,
      allowRegistration: true,
      enqueueXapiDelivery: enqueueSpy,
      byosAdapterFactory: () => fakeAdapter,
      purgeIntegrationTemp: purgeSpy,
      integrationAllowedHosts: ['nas.local', 'lrs.example.edu'],
    });
    await app.ready();
    const register = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: `M9A1 測試學校 ${stamp}`,
        orgSlug: `m9a1-${stamp}`.slice(0, 40),
        email: `m9a1-admin-${stamp}@edu.tw`,
        password: 'Password123!',
        displayName: 'M9A1 管理員',
      },
    });
    expect(register.statusCode).toBe(201);
    const admin = register.json() as { token: string; user: { orgId: string; id: string } };
    adminToken = admin.token;
    orgId = admin.user.orgId;
    const createUser = async (label: string, role: 'teacher' | 'student' | 'parent') => {
      const email = `m9a1-${label}-${stamp}@edu.tw`;
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/users',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { email, displayName: `M9A1 ${label}`, role, password: 'Password123!' },
      });
      expect(created.statusCode).toBe(201);
      const login = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'Password123!' },
      });
      return { token: login.json().token as string, id: created.json().id as string };
    };
    const teacher = await createUser('teacher', 'teacher');
    const student = await createUser('student', 'student');
    const parent = await createUser('parent', 'parent');
    teacherToken = teacher.token;
    studentToken = student.token;
    parentToken = parent.token;

    const createdCourse = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(courses)
        .values({
          orgId,
          name: `M9A1 班級 ${stamp}`,
          subject: '自然科學',
          gradeBand: '國中',
          academicTerm: '2026-1',
          enrollCode: `M${stamp.slice(-5)}`,
          createdBy: admin.user.id,
        })
        .returning({ id: courses.id }),
    );
    courseId = createdCourse[0]!.id;
    await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx.insert(courseEnrollments).values([
        { orgId, courseId, userId: teacher.id, courseRole: 'teacher' },
        { orgId, courseId, userId: student.id, courseRole: 'student' },
      ]),
    );
    const lessonRows = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(lessons)
        .values({
          orgId,
          authorId: admin.user.id,
          title: `M9A1 教案 ${stamp}`,
          subject: '自然科學',
          gradeBand: '國中',
          astJson: {
            schemaVersion: 1,
            blocks: [
              {
                id: '0193f000-0000-7000-8000-0000000000f1',
                type: 'presentation',
                phase: 'in_class',
                order: 0,
                title: '課程',
                curriculumCodes: ['自-J-A1'],
                payload: { slides: [{ title: '開始', markdown: '內容' }] },
              },
            ],
          } as never,
          visibility: 'private',
          contentLicense: 'cc_by',
        })
        .returning({ id: lessons.id }),
    );
    const assignmentRows = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(assignments)
        .values({
          orgId,
          teacherId: teacher.id,
          lessonId: lessonRows[0]!.id,
          title: `M9A1 作業 ${stamp}`,
          description: '測試作業',
          maxScore: 30,
        })
        .returning({ id: assignments.id }),
    );
    const distributionRows = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(assignmentDistributions)
        .values({
          orgId,
          assignmentId: assignmentRows[0]!.id,
          courseId,
          dueAt: new Date(Date.now() + 86400_000),
          gradesPublishedAt: new Date(),
        })
        .returning({ id: assignmentDistributions.id }),
    );
    publishedDistributionId = distributionRows[0]!.id;
    // 第二個作業測 draft／未發布，不建立 distribution 以外的資料。
    const draftAssignmentRows = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(assignments)
        .values({
          orgId,
          teacherId: teacher.id,
          lessonId: lessonRows[0]!.id,
          title: `M9A1 未發布作業 ${stamp}`,
          description: '測試未發布',
          maxScore: 20,
        })
        .returning({ id: assignments.id }),
    );
    const draftDistributionRows = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(assignmentDistributions)
        .values({
          orgId,
          assignmentId: draftAssignmentRows[0]!.id,
          courseId,
          dueAt: new Date(Date.now() + 86400_000),
          gradesPublishedAt: null,
        })
        .returning({ id: assignmentDistributions.id }),
    );
    draftDistributionId = draftDistributionRows[0]!.id;
    const entryRows = await withTenantContext(db, { orgId, userId: admin.user.id }, (tx) =>
      tx
        .insert(gradeEntries)
        .values([
          {
            orgId,
            distributionId: publishedDistributionId,
            studentId: student.id,
            finalScore: 25,
            gradingStatus: 'published',
          },
          {
            orgId,
            distributionId: publishedDistributionId,
            studentId: teacher.id,
            finalScore: 13,
            gradingStatus: 'draft',
          },
          {
            orgId,
            distributionId: draftDistributionId,
            studentId: student.id,
            finalScore: 7,
            gradingStatus: 'draft',
          },
        ])
        .returning({ id: gradeEntries.id }),
    );
    publishedEntryId = entryRows[0]!.id;
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('學校管理員可建立端點且不洩漏憑證明文；教師／學生／家長一律 403', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/endpoints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        kind: 'byos_s3',
        name: '校內 NAS',
        config: { endpoint: 'http://nas.local:9000', bucket: 'archive', prefix: 'comclass' },
        credentials: { accessKeyId: 'AKIA-TEST', secretAccessKey: 'SUPER-SECRET-KEY' },
        purgeAfterArchive: true,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().hasCredentials).toBe(true);
    expect(JSON.stringify(created.json())).not.toContain('SUPER-SECRET-KEY');
    expect(JSON.stringify(created.json())).not.toContain('AKIA-TEST');
    const endpointId = created.json().id as string;
    const stored = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select().from(integrationEndpoints).where(eq(integrationEndpoints.id, endpointId)),
    );
    expect(stored[0]!.credentialsEnc).toBeTruthy();
    expect(stored[0]!.credentialsEnc).not.toContain('SUPER-SECRET-KEY');

    for (const token of [teacherToken, studentToken, parentToken]) {
      const list = await app.inject({
        url: '/api/v1/integrations/endpoints',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(list.statusCode).toBe(403);
      const status = await app.inject({
        url: '/api/v1/integrations/oidc/status',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(status.statusCode).toBe(403);
    }
    const status = await app.inject({
      url: '/api/v1/integrations/oidc/status',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json().templates.map((item: { id: string }) => item.id)).toContain('educloud');
    expect(JSON.stringify(status.json())).not.toMatch(/clientSecret|SUPER-SECRET|secretKey/i);
  });

  it('名冊匯入支援 TSV、UTF-8/Big5 CSV、預覽警告與冪等套用', async () => {
    const tsv = [
      '班級\t座號\t學號\t姓名\t帳號/Email\t角色',
      `701\t1\tS001-${stamp}\t王小明\ts001-${stamp}@edu.tw\t學生`,
      `701\t2\tS002-${stamp}\t陳小美\ts002-${stamp}@edu.tw\t學生`,
      `701\t3\tS002-${stamp}\t重複學號\ts003-${stamp}@edu.tw\t學生`,
      `701\t4\tS004-${stamp}\t\ts004-${stamp}@edu.tw\t學生`,
      `701\t5\tS005-${stamp}\t林老師\tteacher5-${stamp}@edu.tw\t教師`,
    ].join('\n');
    const preview = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/roster/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: tsv, encoding: 'auto' },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().validRows).toBe(3);
    expect(preview.json().mapping.studentId).toBe('學號');
    expect(preview.json().warnings.some((warning: { message: string }) => warning.message.includes('重複'))).toBe(true);
    expect(preview.json().warnings.some((warning: { field: string }) => warning.field === 'name')).toBe(true);

    const apply = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/roster/apply',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: tsv, encoding: 'auto' },
    });
    expect(apply.statusCode, apply.body).toBe(200);
    expect(apply.json().createdUsers).toBe(3);
    expect(apply.json().createdCourses).toBe(1);
    expect(apply.json().createdEnrollments).toBe(3);
    const reapply = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/roster/apply',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { content: tsv, encoding: 'auto' },
    });
    expect(reapply.statusCode).toBe(200);
    expect(reapply.json().createdUsers).toBe(0);
    expect(reapply.json().createdCourses).toBe(0);
    expect(reapply.json().createdEnrollments).toBe(0);
    const userRows = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx.select({ email: users.email }).from(users).where(eq(users.orgId, orgId)),
    );
    expect(userRows.filter((row) => row.email === `s001-${stamp}@edu.tw`)).toHaveLength(1);

    const big5Hex = 'a96da6572cbec7b8b90aa4fda470a9fa2c533030310a';
    const big5Preview = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/roster/preview',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { contentBase64: Buffer.from(big5Hex, 'hex').toString('base64'), encoding: 'auto' },
    });
    expect(big5Preview.statusCode).toBe(200);
    expect(big5Preview.json().encodingUsed).toBe('big5');
    expect(big5Preview.json().detectedColumns).toContain('姓名');
    expect(big5Preview.json().validRows).toBe(1);
  });

  it('成績匯出只輸出已統一發布分數，CSV 有 BOM、防公式注入，XLSX 為有效 ZIP', async () => {
    const csvResponse = await app.inject({
      url: `/api/v1/integrations/courses/${courseId}/grades/export?format=csv&mode=quanyi`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(csvResponse.statusCode, csvResponse.body).toBe(200);
    expect(csvResponse.headers['content-type']).toContain('text/csv');
    const csv = csvResponse.body;
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const csvLines = csv.trim().split(/\r?\n/);
    expect(csvLines).toHaveLength(2);
    expect(csvLines[1]).toContain('25');
    expect(csvLines[1]).not.toContain('13');
    expect(csv).not.toContain('未發布作業');
    expect(neutralizeCsvFormula('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvFormula('+1')).toBe("'+1");
    expect(neutralizeCsvFormula('-1')).toBe("'-1");
    expect(neutralizeCsvFormula('@cmd')).toBe("'@cmd");
    expect(neutralizeCsvFormula('\t1')).toBe("'\t1");
    expect(neutralizeCsvFormula('\r1')).toBe("'\r1");

    const xlsxResponse = await app.inject({
      url: `/api/v1/integrations/courses/${courseId}/grades/export?format=xlsx&mode=standard`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(xlsxResponse.statusCode).toBe(200);
    expect(xlsxResponse.headers['content-type']).toContain('spreadsheetml');
    expect(xlsxResponse.rawPayload.subarray(0, 2).toString()).toBe('PK');
    const xlsx = buildXlsx([['姓名', '分數'], ['王小明', 25]], '成績');
    expect(xlsx.subarray(0, 2).toString()).toBe('PK');

    const zipResponse = await app.inject({
      url: `/api/v1/integrations/courses/${courseId}/archive.zip`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(zipResponse.statusCode).toBe(200);
    expect(zipResponse.headers['content-type']).toBe('application/zip');
    expect(zipResponse.rawPayload.subarray(0, 2).toString()).toBe('PK');

    const teacherZip = await app.inject({
      url: `/api/v1/integrations/courses/${courseId}/archive.zip`,
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    expect(teacherZip.statusCode).toBe(200);
    const studentZip = await app.inject({
      url: `/api/v1/integrations/courses/${courseId}/archive.zip`,
      headers: { authorization: `Bearer ${studentToken}` },
    });
    expect(studentZip.statusCode).toBe(403);
  });

  it('xAPI PADS 匯出與推送：去識別化、score 邊界、版本與冪等', async () => {
    const statements = buildPadsStatements(
      {
        orgId,
        assignmentId: '0193f000-0000-7000-8000-0000000000aa',
        assignmentTitle: '測試作業',
        maxScore: 30,
        curriculumCodes: ['自-J-A1'],
        entries: [
          {
            gradeEntryId: publishedEntryId,
            studentId: '0193f000-0000-7000-8000-0000000000ab',
            finalScore: 45,
            updatedAt: new Date('2026-12-18T00:00:00Z'),
          },
        ],
      },
      '2.0.0',
    );
    expect(statements).toHaveLength(1);
    expect(statements[0]!.result?.score?.scaled).toBe(1);
    expect(statements[0]!.version).toBe('2.0.0');
    expect(JSON.stringify(statements[0])).not.toContain('@');
    expect(XapiStatementSchema.safeParse({ ...statements[0], result: { score: { scaled: 1.5 } } }).success).toBe(false);

    const exported = await app.inject({
      url: `/api/v1/integrations/xapi/export?format=ndjson&courseId=${courseId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(exported.statusCode).toBe(200);
    const lines = exported.body.trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(JSON.stringify(parsed)).not.toContain('s001@edu.tw');
    expect(JSON.stringify(parsed)).toContain('https://w3id.org/xapi/acrossx/extensions/alignment');

    const endpoint = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/endpoints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        kind: 'xapi_lrs',
        name: 'Mock LRS',
        config: { url: 'https://lrs.example.edu/xapi', xapiVersion: '2.0.0' },
        credentials: { bearerToken: 'lrs-secret-token' },
      },
    });
    expect(endpoint.statusCode).toBe(201);
    const endpointId = endpoint.json().id as string;
    enqueueSpy.mockClear();
    const push = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/xapi/push',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { endpointId, courseId },
    });
    expect(push.statusCode).toBe(202);
    expect(push.json().created).toBeGreaterThanOrEqual(1);
    expect(push.json().queued).toBe(push.json().created);
    expect(enqueueSpy).toHaveBeenCalledTimes(push.json().created);
    const pushAgain = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/xapi/push',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { endpointId, courseId },
    });
    expect(pushAgain.statusCode).toBe(202);
    expect(pushAgain.json().created).toBe(0);
    expect(pushAgain.json().queued).toBe(0);
    const logs = await withTenantContext(db, { orgId, userId: null }, (tx) =>
      tx
        .select()
        .from(integrationDeliveryLogs)
        .where(eq(integrationDeliveryLogs.endpointId, endpointId)),
    );
    expect(logs.every((log) => log.deliveryKind === 'xapi_statement')).toBe(true);
  });

  it('BYOS 歸檔成功驗真才清理暫存；失敗保留原檔且不呼叫 purge', async () => {
    const endpoint = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/endpoints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        kind: 'byos_s3',
        name: '歸檔測試',
        config: { endpoint: 'http://nas.local:9000', bucket: 'archive', prefix: 'drill' },
        credentials: { accessKeyId: 'AK', secretAccessKey: 'SK' },
        purgeAfterArchive: true,
      },
    });
    expect(endpoint.statusCode).toBe(201);
    const endpointId = endpoint.json().id as string;
    adapterState.objects.clear();
    adapterState.fail = false;
    purgeSpy.mockClear();
    const content = Buffer.from('m9a1-archive-content', 'utf8');

    // 無 tempKey（例如即時產生整班 ZIP）：即使勾選 purgeAfterArchive，也只標 delivered，不可假標 purged。
    const noTemp = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/endpoints/${endpointId}/archive`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        remoteKey: 'class-701.zip',
        contentBase64: content.toString('base64'),
        contentType: 'application/zip',
        idempotencyKey: 'no-temp-key',
      },
    });
    expect(noTemp.statusCode).toBe(200);
    expect(noTemp.json().status).toBe('delivered');
    expect(noTemp.json().purged).toBe(false);
    expect(purgeSpy).not.toHaveBeenCalled();

    // 非法或跨租戶 tempKey 直接拒絕。
    for (const badTempKey of [
      'integrations/other-org/tmp/a.zip',
      'integrations/' + orgId + '/tmp/../secret.zip',
      'evil/prefix/a.zip',
    ]) {
      const bad = await app.inject({
        method: 'POST',
        url: `/api/v1/integrations/endpoints/${endpointId}/archive`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          remoteKey: 'bad-temp.zip',
          contentBase64: content.toString('base64'),
          contentType: 'application/zip',
          idempotencyKey: `bad-${badTempKey}`,
          tempKey: badTempKey,
        },
      });
      expect(bad.statusCode, bad.body).toBe(400);
    }
    expect(purgeSpy).not.toHaveBeenCalled();

    // 合法 tempKey 且真實 purge 成功：才標記 purged。
    const validTempKey = `integrations/${orgId}/tmp/archive-701.zip`;
    const success = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/endpoints/${endpointId}/archive`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        remoteKey: 'class-701-purge.zip',
        contentBase64: content.toString('base64'),
        contentType: 'application/zip',
        idempotencyKey: 'valid-temp-key',
        tempKey: validTempKey,
      },
    });
    expect(success.statusCode, success.body).toBe(200);
    expect(success.json().status).toBe('purged');
    expect(success.json().purged).toBe(true);
    expect(success.json().payloadSha256).toBe(createHash('sha256').update(content).digest('hex'));
    expect(purgeSpy).toHaveBeenCalledTimes(1);
    expect(purgeSpy.mock.calls[0]?.[0]).toMatchObject({ tempKey: validTempKey });

    // 歸檔驗真失敗：不可呼叫 purge，原檔保留。
    adapterState.fail = true;
    purgeSpy.mockClear();
    const failed = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/endpoints/${endpointId}/archive`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        remoteKey: 'class-702.zip',
        contentBase64: content.toString('base64'),
        contentType: 'application/zip',
        idempotencyKey: 'failed-archive-key',
        tempKey: validTempKey,
      },
    });
    expect(failed.statusCode, failed.body).toBe(502);
    expect(failed.json().status).toBe('failed');
    expect(purgeSpy).not.toHaveBeenCalled();
  });

  it('SSRF 防護：POST／PATCH 指向 metadata、localhost、私有 IP、內部容器名稱皆回 400', async () => {
    const unsafeTargets: Array<{ kind: 'xapi_lrs' | 'byos_s3' | 'byos_webdav'; config: Record<string, unknown> }> = [
      { kind: 'xapi_lrs', config: { url: 'http://169.254.169.254/latest/meta-data' } },
      { kind: 'xapi_lrs', config: { url: 'http://127.0.0.1:9000/xapi' } },
      { kind: 'xapi_lrs', config: { url: 'http://localhost:9000/xapi' } },
      { kind: 'xapi_lrs', config: { url: 'http://garage:3900/xapi' } },
      { kind: 'byos_s3', config: { endpoint: 'http://169.254.169.254', bucket: 'archive' } },
      { kind: 'byos_s3', config: { endpoint: 'http://garage:3900', bucket: 'archive' } },
      { kind: 'byos_webdav', config: { baseUrl: 'http://redis:6379' } },
    ];
    for (const target of unsafeTargets) {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/endpoints',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          kind: target.kind,
          name: `unsafe-${target.kind}`,
          config: target.config,
        },
      });
      expect(created.statusCode, `${target.kind} ${JSON.stringify(target.config)}`).toBe(400);
    }

    const safeEndpoint = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/endpoints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        kind: 'xapi_lrs',
        name: '安全 LRS',
        config: { url: 'https://lrs.example.edu/xapi' },
      },
    });
    expect(safeEndpoint.statusCode).toBe(201);
    const endpointId = safeEndpoint.json().id as string;
    for (const url of ['http://169.254.169.254/xapi', 'http://127.0.0.1/xapi', 'http://garage:3900/xapi']) {
      const patched = await app.inject({
        method: 'PATCH',
        url: `/api/v1/integrations/endpoints/${endpointId}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { config: { url } },
      });
      expect(patched.statusCode, url).toBe(400);
    }
    const byos = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/endpoints',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        kind: 'byos_s3',
        name: '安全 NAS',
        config: { endpoint: 'http://nas.local:9000', bucket: 'archive' },
      },
    });
    expect(byos.statusCode).toBe(201);
    const byosId = byos.json().id as string;
    const unsafeByosPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/endpoints/${byosId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { config: { endpoint: 'http://169.254.169.254', bucket: 'archive' } },
    });
    expect(unsafeByosPatch.statusCode).toBe(400);
  });

});
