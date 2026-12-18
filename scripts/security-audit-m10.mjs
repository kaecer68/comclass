#!/usr/bin/env node
/**
 * M10-B 自動化安全回歸稽核（本機隔離環境）。
 * 檢查 RLS 強制、跨庫角色隔離、JWT 類型隔離、CORS、公開註冊防線、
 * RBAC、Hub 下架 410 與未掃描媒體下載 404，並輸出結構化 JSON 報告。
 */
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client as PgClient } from 'pg';

const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:3101';
const API_NO_REGISTRATION_BASE_URL =
  process.env.API_NO_REGISTRATION_BASE_URL || 'http://127.0.0.1:3102';
const HUB_BASE_URL = process.env.HUB_BASE_URL || 'http://127.0.0.1:3105';
const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';
const HUB_DATABASE_URL =
  process.env.HUB_DATABASE_URL ||
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:5432/comclass_hub_test';
const REPORT_PATH =
  process.env.REPORT_PATH || 'docs/security/m10b-security-audit-report.json';
const ALLOWED_CORS_ORIGIN = process.env.ALLOWED_CORS_ORIGIN || 'https://comclass.org';
const EVIL_ORIGIN = 'https://evil.example.com';

/**
 * 不具 RLS 的全域參考表白名單。業務資料表一律必須 relrowsecurity=true AND relforcerowsecurity=true；
 * 不在白名單且未強制 RLS 的表會被列為 unexpectedMissing 並使稽核失敗。
 */
export const GLOBAL_RLS_WHITELIST = Object.freeze({
  organizations: '全域機構登錄表；租戶資料隔離由各業務表 org_id + RLS 與 SECURITY DEFINER lookup 強制',
  curriculum_standards: '108 課綱代碼全域參考表，無租戶個資或業務資料',
  ai_task_registry: 'AI 任務模型與政策全域註冊表，無租戶個資',
  schema_migrations: '資料庫 migration 版本紀錄表，非業務資料',
  drizzle_migrations: 'ORM migration 版本紀錄表，非業務資料',
});

export function evaluateRlsRows(rows, whitelist = GLOBAL_RLS_WHITELIST) {
  const tables = rows.map((row) => ({
    table: String(row.table_name ?? row.table ?? ''),
    rowSecurity: Boolean(row.row_security ?? row.rowSecurity),
    forceRowSecurity: Boolean(row.force_row_security ?? row.forceRowSecurity),
  }));
  const forced = tables.filter((row) => row.rowSecurity && row.forceRowSecurity);
  const exceptions = [];
  const unexpectedMissing = [];
  for (const row of tables) {
    if (row.rowSecurity && row.forceRowSecurity) continue;
    if (Object.prototype.hasOwnProperty.call(whitelist, row.table)) {
      exceptions.push({
        table: row.table,
        rowSecurity: row.rowSecurity,
        forceRowSecurity: row.forceRowSecurity,
        reason: whitelist[row.table],
      });
    } else {
      unexpectedMissing.push(row);
    }
  }
  return {
    totalTables: tables.length,
    forcedRlsTables: forced.length,
    forcedRlsTableNames: forced.map((row) => row.table),
    exceptions,
    unexpectedMissing,
    passed: tables.length > 0 && unexpectedMissing.length === 0,
  };
}

export function isCorsOriginBlocked(origin, allowOriginHeader) {
  return allowOriginHeader !== origin;
}

export function sanitizeAuditError(error) {
  if (!error) return 'unknown';
  if (typeof error === 'object' && 'code' in error && error.code) return String(error.code);
  return String(error).replace(/(password|secret|token)=[^&\s]+/gi, '$1=***').slice(0, 300);
}

function summarizeDbError(error) {
  return {
    code: error && typeof error === 'object' && 'code' in error ? String(error.code) : null,
    message: sanitizeAuditError(error),
  };
}

async function request(baseUrl, path, { method = 'GET', token, body, headers = {} } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return {
    status: response.status,
    ok: response.ok,
    headers: Object.fromEntries(response.headers.entries()),
    body: parsed,
  };
}

async function requireOk(response, label) {
  if (!response.ok) {
    throw new Error(`${label} failed: ${response.status}`);
  }
  return response.body;
}

async function attemptConnection(url) {
  const client = new PgClient({ connectionString: url, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return { rejected: false };
  } catch (error) {
    return { rejected: true, ...summarizeDbError(error) };
  } finally {
    await client.end().catch(() => undefined);
  }
}

function swapCredentials(targetUrl, credentialsUrl) {
  const target = new URL(targetUrl);
  const credentials = new URL(credentialsUrl);
  target.username = credentials.username;
  target.password = credentials.password;
  return target.toString();
}

async function auditRls(db) {
  const result = await db.query(`
    SELECT c.relname AS table_name,
           c.relrowsecurity AS row_security,
           c.relforcerowsecurity AS force_row_security
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  `);
  return evaluateRlsRows(result.rows);
}

async function auditCrossDatabase() {
  const hubToSchool = await attemptConnection(swapCredentials(DATABASE_URL, HUB_DATABASE_URL));
  const schoolToHub = await attemptConnection(swapCredentials(HUB_DATABASE_URL, DATABASE_URL));
  return {
    hubAppToSchool: hubToSchool,
    schoolAppToHub: schoolToHub,
    passed: hubToSchool.rejected && schoolToHub.rejected,
  };
}

async function auditCors(baseUrl, path) {
  const evil = await request(baseUrl, path, { headers: { Origin: EVIL_ORIGIN } });
  const allowed = await request(baseUrl, path, { headers: { Origin: ALLOWED_CORS_ORIGIN } });
  const evilAllowOrigin = evil.headers['access-control-allow-origin'] ?? null;
  const allowedAllowOrigin = allowed.headers['access-control-allow-origin'] ?? null;
  return {
    evilOrigin: EVIL_ORIGIN,
    evilStatus: evil.status,
    evilAllowOrigin,
    evilOriginBlocked: isCorsOriginBlocked(EVIL_ORIGIN, evilAllowOrigin),
    allowedOrigin: ALLOWED_CORS_ORIGIN,
    allowedStatus: allowed.status,
    allowedAllowOrigin,
    allowedOriginAccepted: allowedAllowOrigin === ALLOWED_CORS_ORIGIN,
  };
}

async function auditJwtIsolation(apiBase, hubBase, stamp) {
  const schoolRegister = await request(apiBase, '/api/v1/auth/register', {
    method: 'POST',
    body: {
      orgName: `M10B 資安稽核學校 ${stamp}`,
      orgSlug: `m10b-sec-${stamp}`.slice(0, 40),
      email: `m10b-sec-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: 'M10B 資安稽核教師',
    },
  });
  const schoolAuth = await requireOk(schoolRegister, 'school register');
  const schoolToken = schoolAuth.token;
  const hubRegister = await request(hubBase, '/hub-api/v1/auth/register', {
    method: 'POST',
    body: {
      email: `m10b-hub-${stamp}@example.tw`,
      password: 'Password123!',
      displayName: 'M10B Hub 稽核教師',
      role: 'creator',
    },
  });
  const hubAuth = await requireOk(hubRegister, 'hub register');
  const hubToken = hubAuth.token;

  const schoolOnHub = await request(hubBase, '/hub-api/v1/auth/me', { token: schoolToken });
  const hubOnSchool = await request(apiBase, '/api/v1/auth/me', { token: hubToken });

  const course = await request(apiBase, '/api/v1/courses', {
    method: 'POST',
    token: schoolToken,
    body: {
      name: `M10B 稽核課程 ${stamp}`,
      subject: '資訊科技',
      gradeBand: '國中',
      academicTerm: '2026-1',
    },
  });
  const courseBody = await requireOk(course, 'create course for community token');
  const groups = await request(apiBase, '/api/v1/community/groups', { token: schoolToken });
  const groupBody = await requireOk(groups, 'list community groups');
  const groupId = groupBody.groups?.[0]?.id ?? groupBody.groups?.[0]?.groupId;
  if (!groupId) throw new Error('找不到課程社群群組，無法取得 community scope token');
  const wsTokenResponse = await request(apiBase, `/api/v1/community/groups/${groupId}/ws-token`, {
    method: 'POST',
    token: schoolToken,
  });
  const wsTokenBody = await requireOk(wsTokenResponse, 'community ws-token');
  const communityOnSchool = await request(apiBase, '/api/v1/auth/me', {
    token: wsTokenBody.wsToken,
  });

  return {
    tokens: { schoolToken, hubToken, hubUserId: hubAuth.user?.id ?? null, courseId: courseBody.id },
    checks: {
      schoolTokenOnHub: {
        status: schoolOnHub.status,
        expected: 401,
        passed: schoolOnHub.status === 401,
      },
      hubTokenOnSchool: {
        status: hubOnSchool.status,
        expected: 401,
        passed: hubOnSchool.status === 401,
      },
      communityTokenOnSchool: {
        status: communityOnSchool.status,
        expected: 403,
        passed: communityOnSchool.status === 403,
      },
    },
  };
}

async function auditRbac(apiBase, schoolToken, stamp) {
  const createUser = async (label, role, password) => {
    const email = `m10b-${label}-${stamp}@edu.tw`;
    const created = await request(apiBase, '/api/v1/admin/users', {
      method: 'POST',
      token: schoolToken,
      body: { email, displayName: `M10B ${label}`, role, password },
    });
    const createdBody = await requireOk(created, `create ${label}`);
    const login = await request(apiBase, '/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    const loginBody = await requireOk(login, `login ${label}`);
    return { id: createdBody.id, email, token: loginBody.token };
  };
  const student = await createUser('student', 'student', 'Student123!');
  const parent = await createUser('parent', 'parent', 'Parent123!');

  const lessonPayload = {
    title: `M10B 旁聽越權測試 ${stamp}`,
    subject: '資訊科技',
    gradeBand: '國中',
    visibility: 'public',
    contentLicense: 'cc_by',
    ast: {
      schemaVersion: 1,
      blocks: [
        {
          id: '0193f000-0000-7000-8000-0000000000e1',
          type: 'presentation',
          phase: 'in_class',
          order: 0,
          title: '資安測試',
          curriculumCodes: [],
          payload: { slides: [{ title: '資安測試', markdown: '測試' }] },
        },
      ],
    },
  };
  const anonymous = await request(apiBase, '/api/v1/lessons', {
    method: 'POST',
    body: lessonPayload,
  });
  const studentCreate = await request(apiBase, '/api/v1/lessons', {
    method: 'POST',
    token: student.token,
    body: lessonPayload,
  });
  const parentCreate = await request(apiBase, '/api/v1/lessons', {
    method: 'POST',
    token: parent.token,
    body: lessonPayload,
  });

  const lesson = await request(apiBase, '/api/v1/lessons', {
    method: 'POST',
    token: schoolToken,
    body: lessonPayload,
  });
  const lessonBody = await requireOk(lesson, 'create observer lesson');
  const session = await request(apiBase, '/api/v1/sessions', {
    method: 'POST',
    token: schoolToken,
    body: {
      lessonId: lessonBody.id,
      startMode: 'live',
      deliveryMode: 'online',
      auditPolicy: 'public',
    },
  });
  const sessionBody = await requireOk(session, 'create observer session');
  const observer = await request(apiBase, `/api/v1/sessions/${sessionBody.sessionId}/audit`, {
    method: 'POST',
    body: { displayName: 'M10B 旁聽者' },
  });
  const observerBody = await requireOk(observer, 'join observer');
  const observerCreate = await request(apiBase, '/api/v1/lessons', {
    method: 'POST',
    token: observerBody.wsToken,
    body: lessonPayload,
  });
  const observerMe = await request(apiBase, '/api/v1/auth/me', { token: observerBody.wsToken });

  return {
    checks: {
      anonymousLessonCreate: { status: anonymous.status, expected: 401, passed: anonymous.status === 401 },
      studentLessonCreate: { status: studentCreate.status, expected: 403, passed: studentCreate.status === 403 },
      parentLessonCreate: { status: parentCreate.status, expected: 403, passed: parentCreate.status === 403 },
      observerLessonCreate: { status: observerCreate.status, expected: 403, passed: observerCreate.status === 403 },
      observerMe: { status: observerMe.status, expected: 403, passed: observerMe.status === 403 },
    },
    sessionId: sessionBody.sessionId,
  };
}

async function auditRegistrationDisabled(apiBase, stamp) {
  const response = await request(apiBase, '/api/v1/auth/register', {
    method: 'POST',
    body: {
      orgName: `M10B 關閉註冊測試 ${stamp}`,
      orgSlug: `m10b-noreg-${stamp}`.slice(0, 40),
      email: `m10b-noreg-${stamp}@edu.tw`,
      password: 'Password123!',
      displayName: 'M10B 關閉註冊',
    },
  });
  return {
    status: response.status,
    expected: 403,
    passed: response.status === 403,
  };
}

async function auditHubDefenses(hubDb, hubBase, hubUserId, hubToken) {
  const tempResourceId = randomUUID();
  const tempMediaId = randomUUID();
  const versionResult = await hubDb.query('SELECT id FROM hub_content_versions LIMIT 1');
  const versionId = versionResult.rows[0]?.id;
  if (!versionId) throw new Error('Hub 資料庫沒有 content version，請先載入 seed');
  let authorId = hubUserId;
  if (!authorId) {
    const userResult = await hubDb.query('SELECT id FROM hub_users LIMIT 1');
    authorId = userResult.rows[0]?.id;
  }
  if (!authorId) throw new Error('Hub 資料庫沒有使用者，請先註冊或載入 seed');

  await hubDb.query(
    `INSERT INTO hub_resources
       (id, author_id, slug, resource_type, title, summary, subject, grade_band,
        duration_bucket, hardware_tier, trust_tier, ai_provenance, license_type, visibility, status)
     VALUES ($1, $2, $3, 'lesson_pack', 'M10B 下架測試', '', '', '', '', 'projector_only',
             'ai_draft', 'human', 'cc_by', 'public', 'takedown')`,
    [tempResourceId, authorId, `m10b-takedown-${randomUUID().slice(0, 8)}`],
  );
  const takedown = await request(hubBase, `/hub-api/v1/resources/${tempResourceId}`);

  await hubDb.query(
    `INSERT INTO hub_media_assets (id, version_id, asset_type, scan_status, original_key)
     VALUES ($1, $2, 'audio_overview', 'pending', 'pending/m10b-audio')`,
    [tempMediaId, versionId],
  );
  const pending = await request(hubBase, `/hub-api/v1/media/${tempMediaId}/download`);
  await hubDb.query("UPDATE hub_media_assets SET scan_status = 'scanning' WHERE id = $1", [tempMediaId]);
  const scanning = await request(hubBase, `/hub-api/v1/media/${tempMediaId}/download`);

  return {
    cleanupIds: { tempResourceId, tempMediaId },
    checks: {
      hubTakedownResource: {
        status: takedown.status,
        expected: 410,
        passed: takedown.status === 410,
      },
      hubPendingMediaDownload: {
        status: pending.status,
        expected: 404,
        passed: pending.status === 404,
      },
      hubScanningMediaDownload: {
        status: scanning.status,
        expected: 404,
        passed: scanning.status === 404,
      },
    },
    hubTokenUsed: Boolean(hubToken),
  };
}

async function main() {
  const startedAt = new Date();
  const startedPerf = performance.now();
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const report = {
    test: 'm10b-security-audit',
    startedAt: startedAt.toISOString(),
    environment: {
      apiBaseUrl: API_BASE_URL,
      apiNoRegistrationBaseUrl: API_NO_REGISTRATION_BASE_URL,
      hubBaseUrl: HUB_BASE_URL,
      allowedCorsOrigin: ALLOWED_CORS_ORIGIN,
      databaseHost: (() => {
        try {
          const url = new URL(DATABASE_URL);
          return `${url.hostname}:${url.port || '5432'}/${url.pathname.replace('/', '')}`;
        } catch {
          return 'unknown';
        }
      })(),
      hubDatabaseHost: (() => {
        try {
          const url = new URL(HUB_DATABASE_URL);
          return `${url.hostname}:${url.port || '5432'}/${url.pathname.replace('/', '')}`;
        } catch {
          return 'unknown';
        }
      })(),
    },
    checks: {},
    passed: false,
  };
  let schoolDb;
  let hubDb;
  let cleanupIds = null;
  let sessionId = null;
  let schoolToken = null;
  let fatalError = null;

  try {
    schoolDb = new PgClient({ connectionString: DATABASE_URL });
    await schoolDb.connect();
    hubDb = new PgClient({ connectionString: HUB_DATABASE_URL });
    await hubDb.connect();

    report.checks.rls = await auditRls(schoolDb);
    report.checks.crossDatabase = await auditCrossDatabase();

    const jwt = await auditJwtIsolation(API_BASE_URL, HUB_BASE_URL, stamp);
    schoolToken = jwt.tokens.schoolToken;
    report.checks.jwtIsolation = {
      ...jwt.checks,
      passed: Object.values(jwt.checks).every((check) => check.passed),
    };

    const corsApi = await auditCors(API_BASE_URL, '/api/v1/public/live-sessions');
    const corsHub = await auditCors(HUB_BASE_URL, '/hub-api/v1/resources?limit=1');
    report.checks.cors = {
      api: corsApi,
      hub: corsHub,
      passed:
        corsApi.evilOriginBlocked &&
        corsApi.allowedOriginAccepted &&
        corsHub.evilOriginBlocked &&
        corsHub.allowedOriginAccepted,
    };

    report.checks.registrationGuard = await auditRegistrationDisabled(
      API_NO_REGISTRATION_BASE_URL,
      stamp,
    );

    const rbac = await auditRbac(API_BASE_URL, jwt.tokens.schoolToken, stamp);
    sessionId = rbac.sessionId;
    report.checks.rbac = {
      ...rbac.checks,
      passed: Object.values(rbac.checks).every((check) => check.passed),
    };

    const hubDefenses = await auditHubDefenses(
      hubDb,
      HUB_BASE_URL,
      jwt.tokens.hubUserId,
      jwt.tokens.hubToken,
    );
    cleanupIds = hubDefenses.cleanupIds;
    report.checks.hubDefenses = {
      ...hubDefenses.checks,
      passed: Object.values(hubDefenses.checks).every((check) => check.passed),
    };

    report.passed = Object.values(report.checks).every((check) => check.passed === true);
  } catch (error) {
    fatalError = error;
    report.fatalError = sanitizeAuditError(error);
    report.passed = false;
  } finally {
    if (cleanupIds && hubDb) {
      await hubDb.query('DELETE FROM hub_media_assets WHERE id = $1', [cleanupIds.tempMediaId]).catch(() => undefined);
      await hubDb.query('DELETE FROM hub_resources WHERE id = $1', [cleanupIds.tempResourceId]).catch(() => undefined);
    }
    if (sessionId) {
      // 盡力關閉測試課堂；失敗不影響稽核結果。
      await request(API_BASE_URL, `/api/v1/sessions/${sessionId}/end`, {
        method: 'POST',
        token: schoolToken,
        body: {},
      }).catch(() => undefined);
    }
    await schoolDb?.end().catch(() => undefined);
    await hubDb?.end().catch(() => undefined);
    report.durationMs = Number((performance.now() - startedPerf).toFixed(1));
    report.finishedAt = new Date().toISOString();
    if (fatalError) report.passed = false;
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      reportPath: REPORT_PATH,
      passed: report.passed,
      checks: report.checks,
      fatalError: report.fatalError,
    }, null, 2));
  }
  process.exit(report.passed ? 0 : 1);
}

const isDirectRun =
  process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main().catch((error) => {
    console.error(sanitizeAuditError(error));
    process.exit(1);
  });
}
