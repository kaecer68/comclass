import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  HubBridgeForkResponseSchema,
  HubBridgeForkSchema,
  HubBridgePublishSchema,
  canonicalHubJson,
  validateHubEmbedUrl,
  type HubBridgeForkResponse,
} from '@comclass/contracts';
import {
  lessons,
  moduleFlags,
  organizations,
  users,
  withTenantContext,
  type Database,
} from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';

const SENSITIVE_KEYS = new Set([
  'teacheronlynotes',
  'teachernote',
  'teachernotes',
  'studentname',
  'studentnames',
  'studentid',
  'studentids',
  'participantname',
  'participantnames',
  'participants',
  'roster',
  'classname',
  'classid',
  'email',
  'phone',
  'submissions',
  'answers',
  'answersbystudent',
  'participantid',
  'participantids',
  'userid',
  'classgroupid',
  'classcode',
  'schoolname',
  'studentemail',
  'parentname',
  'recordingid',
  'sessionid',
  'assetid',
]);

function normalizeInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeInput);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const camel = key.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());
      result[camel] = normalizeInput(item);
    }
    return result;
  }
  return value;
}

/** 強制剝除教師備註與一切可識別學生／班級 PII，只留下不可變公開快照。 */
export function sanitizeHubSnapshot(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeHubSnapshot);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.replace(/[_\-\s]/g, '').toLowerCase();
      if (SENSITIVE_KEYS.has(normalized) || normalized.includes('teacheronlynote')) continue;
      if (normalized.endsWith('studentname') || normalized.endsWith('studentid')) continue;
      result[key] = sanitizeHubSnapshot(item);
    }
    return result;
  }
  return value;
}

function declarationsSigned(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length >= 4 && value.slice(0, 4).every((item) => item === true);
  }
  if (!value || typeof value !== 'object') return false;
  const object = value as Record<string, unknown>;
  if (Array.isArray(object.declarations)) return declarationsSigned(object.declarations);
  const booleans = Object.values(object).filter(
    (item): item is boolean => typeof item === 'boolean',
  );
  if (booleans.length >= 4) return booleans.every(Boolean);
  const truthy = Object.values(object).filter(
    (item) => item === true || item === 'true' || item === 'signed',
  );
  return truthy.length >= 4;
}

function copyrightScan(input: unknown): { flagged: boolean; reasons: string[] } {
  const text = canonicalHubJson(input);
  const reasons: string[] = [];
  if (/(康軒|翰林|南一|龍騰|泰宇|三民).{0,8}(課本|習作|題庫|截圖|掃描)/.test(text)) {
    reasons.push('疑似出版社教科書或題庫掃描');
  }
  if (/(新聞轉貼全文|未授權圖片|學生姓名|學生座號)/.test(text)) {
    reasons.push('疑似未授權素材或學生個資');
  }
  return { flagged: reasons.length > 0, reasons };
}

function containsStudentMediaFlag(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsStudentMediaFlag);
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).some(([key, item]) => {
      if (/containsStudentMedia/i.test(key) && item === true) return true;
      if (/containsStudentMedia/i.test(key) && item === false) return false;
      return containsStudentMediaFlag(item);
    });
  }
  return false;
}

function sign(secret: string, value: unknown): string {
  return createHmac('sha256', secret).update(canonicalHubJson(value)).digest('hex');
}

function verifySignature(secret: string, value: unknown, signature: unknown): boolean {
  if (typeof signature !== 'string') return false;
  const expected = Buffer.from(sign(secret, value), 'hex');
  const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function schoolLicenseFromHub(
  license: string,
): 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved' {
  if (license === 'cc_by_sa') return 'cc_by_sa';
  if (license === 'cc_by_nc_sa') return 'cc_by_nc_sa';
  if (license === 'all_rights_reserved' || license === 'external_embed_only') return 'all_rights_reserved';
  return 'cc_by';
}

function toLessonAst(snapshot: unknown): Record<string, unknown> {
  if (snapshot && typeof snapshot === 'object') {
    const obj = snapshot as Record<string, unknown>;
    if (obj.schemaVersion && Array.isArray(obj.blocks)) return obj;
    if (obj.ast && typeof obj.ast === 'object') {
      const ast = obj.ast as Record<string, unknown>;
      if (ast.schemaVersion && Array.isArray(ast.blocks)) return ast;
    }
    if (Array.isArray(obj.blocks)) return { schemaVersion: 1, blocks: obj.blocks };
  }
  return { schemaVersion: 1, blocks: [] };
}

export function registerHubBridgeRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    hubApiUrl?: string;
    hubBridgeHmacSecret?: string;
    hubFetch?: typeof fetch;
  },
) {
  const fetchImpl = deps.hubFetch ?? fetch;
  const hubBase = () => (deps.hubApiUrl ?? process.env.HUB_API_URL ?? '').replace(/\/$/, '');
  const hmacSecret = () => deps.hubBridgeHmacSecret ?? process.env.HUB_BRIDGE_HMAC_SECRET ?? '';

  async function orgHubPublishMode(tx: Parameters<Parameters<Database['transaction']>[0]>[0], orgId: string) {
    const org = (
      await tx.select().from(organizations).where(eq(organizations.id, orgId))
    )[0];
    const settings = (org?.settingsJson ?? {}) as Record<string, unknown>;
    const fromSettings = settings.hubPublishMode ?? settings.hub_publish_mode;
    if (typeof fromSettings === 'string') return fromSettings;
    const flag = (
      await tx
        .select()
        .from(moduleFlags)
        .where(and(eq(moduleFlags.orgId, orgId), eq(moduleFlags.scope, 'org')))
    )[0];
    const flags = (flag?.flags ?? {}) as Record<string, unknown>;
    return typeof flags.hubPublishMode === 'string' ? flags.hubPublishMode : 'teacher_decides';
  }

  app.post('/api/v1/hub-bridge/publish', async (request, reply) => {
    const auth: AuthClaims = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const input = HubBridgePublishSchema.parse(normalizeInput(request.body));
    const base = hubBase();
    const secret = hmacSecret();
    if (!base || !secret) {
      throw new AppError('INTERNAL_ERROR', 'Hub 橋接尚未設定', 503);
    }
    const result = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const mode = await orgHubPublishMode(tx, auth.orgId);
        if (mode === 'all_closed') {
          throw new AppError('FORBIDDEN', '機構政策禁止發佈到 Learn Hub', 403);
        }
        const org = (
          await tx.select().from(organizations).where(eq(organizations.id, auth.orgId))
        )[0];
        const user = (await tx.select().from(users).where(eq(users.id, auth.sub)))[0];
        if (!user) throw new AppError('UNAUTHORIZED', '找不到教師帳號', 401);
        let lesson: typeof lessons.$inferSelect | null = null;
        if (input.lessonId) {
          lesson =
            (
              await tx
                .select()
                .from(lessons)
                .where(and(eq(lessons.id, input.lessonId), eq(lessons.orgId, auth.orgId)))
            )[0] ?? null;
          if (!lesson) throw new AppError('NOT_FOUND', '找不到教案', 404);
        }
        const rawSnapshot = input.snapshot ?? lesson?.astJson ?? {};
        const snapshot = sanitizeHubSnapshot(rawSnapshot) as Record<string, unknown>;
        const title = input.title ?? lesson?.title ?? String(snapshot.title ?? '未命名資源');
        const summary = input.summary ?? '';
        const subject = input.subject ?? lesson?.subject ?? '';
        const gradeBand = input.gradeBand ?? lesson?.gradeBand ?? '';
        if (
          (input.containsStudentMedia || containsStudentMediaFlag(rawSnapshot)) &&
          !(input.studentMediaRelease || input.studentImageRelease)
        ) {
          throw new AppError('FORBIDDEN', '含學生影像內容尚未取得 release，禁止公開', 403);
        }
        if (!declarationsSigned(input.copyrightDeclarations)) {
          throw new AppError('VALIDATION_ERROR', '缺少四項著作權清潔聲明', 422);
        }
        const scan = copyrightScan({ title, summary, snapshot, embedUrl: input.embedUrl, checkpoints: input.checkpoints ?? [] });
        if (scan.flagged) {
          throw new AppError('VALIDATION_ERROR', `著作權清潔預掃未通過：${scan.reasons.join('；')}`, 422);
        }
        const embed = validateHubEmbedUrl(input.embedUrl);
        if (input.embedUrl && !embed.ok) {
          throw new AppError('VALIDATION_ERROR', '嵌入網址不在安全白名單內', 400);
        }
        const settings = (org?.settingsJson ?? {}) as Record<string, unknown>;
        const countyCode =
          (typeof settings.countyCode === 'string' ? settings.countyCode : null) ??
          (typeof settings.county_code === 'string' ? settings.county_code : null);
        const linkedSchoolOrgHash = createHash('sha256').update(auth.orgId).digest('hex');
        const payload = {
          authorEmail: user.email,
          authorDisplayName: user.displayName,
          linkedSchoolOrgHash,
          countyCode,
          resourceType: input.resourceType,
          title,
          summary,
          subject,
          gradeBand,
          durationBucket: input.durationBucket ?? '',
          hardwareTier: input.hardwareTier ?? 'projector_only',
          licenseType: input.licenseType,
          embedUrl: embed.normalizedUrl,
          snapshot,
          checkpoints: input.checkpoints ?? [],
          copyrightDeclarations: input.copyrightDeclarations,
          coAuthors: input.coAuthors ?? [],
          plcName: input.plcName ?? null,
          linkedObservationCount: input.linkedObservationCount ?? 0,
          aiProvenance: input.aiProvenance,
        };
        const requestSignature = sign(secret, payload);
        const snapshotSignature = sign(secret, snapshot);
        return { payload, requestSignature, snapshotSignature };
      },
    );

    const response = await fetchImpl(`${base}/hub-api/v1/bridge/publish`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature': result.requestSignature,
      },
      body: JSON.stringify(result.payload),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new AppError('INTERNAL_ERROR', `Hub 發佈失敗（${response.status}）：${text.slice(0, 120)}`, 502);
    }
    const hubResult = (await response.json()) as {
      resourceId?: string;
      versionId?: string;
      versionNum?: number;
      provenanceSignature?: string;
    };
    return reply.status(201).send({
      hubResourceId: hubResult.resourceId,
      hubVersionId: hubResult.versionId,
      resourceId: hubResult.resourceId,
      versionId: hubResult.versionId,
      versionNum: hubResult.versionNum ?? 1,
      provenanceSignature: hubResult.provenanceSignature ?? result.snapshotSignature,
      snapshot: result.payload.snapshot,
    });
  });

  app.post('/api/v1/hub-bridge/fork', async (request, reply) => {
    const auth: AuthClaims = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const input = HubBridgeForkSchema.parse(normalizeInput(request.body));
    const hubVersionId = input.hubVersionId ?? input.versionId;
    if (!hubVersionId) throw new AppError('VALIDATION_ERROR', '缺少 hubVersionId', 400);
    const base = hubBase();
    const secret = hmacSecret();
    if (!base || !secret) {
      throw new AppError('INTERNAL_ERROR', 'Hub 橋接尚未設定', 503);
    }
    const versionRes = await fetchImpl(`${base}/hub-api/v1/bridge/versions/${hubVersionId}`, {
      headers: { 'x-hub-signature': sign(secret, hubVersionId) },
    });
    if (!versionRes.ok) {
      if (versionRes.status === 410) {
        throw new AppError('NOT_FOUND', '此 Hub 版本已依第 90-4 條下架，禁止 Fork', 410);
      }
      if (versionRes.status === 401 || versionRes.status === 403) {
        throw new AppError('FORBIDDEN', 'Hub 橋接驗證失敗', 403);
      }
      throw new AppError('INTERNAL_ERROR', `無法取得 Hub 版本（${versionRes.status}）`, 502);
    }
    const fetched = (await versionRes.json()) as {
      version?: Record<string, unknown>;
      latestVersion?: Record<string, unknown>;
      resource?: Record<string, unknown>;
      author?: Record<string, unknown>;
      id?: unknown;
      snapshot?: Record<string, unknown>;
      title?: unknown;
      licenseType?: unknown;
    };
    const version =
      fetched.version ??
      fetched.latestVersion ??
      (fetched.snapshot
        ? { id: fetched.id, snapshot: fetched.snapshot, provenanceSignature: (fetched as { provenanceSignature?: unknown }).provenanceSignature }
        : {});
    const resource =
      fetched.resource ??
      (fetched.title || fetched.licenseType
        ? {
            id: fetched.id,
            title: fetched.title,
            licenseType: fetched.licenseType,
          }
        : {});
    const snapshot = (version.snapshot ?? {}) as Record<string, unknown>;
    if (!verifySignature(secret, snapshot, version.provenanceSignature)) {
      throw new AppError('FORBIDDEN', 'Hub 版本簽章驗證失敗', 403);
    }
    const sourceLicense = String(resource.licenseType ?? resource.license_type ?? 'all_rights_reserved');
    const targetLicense = input.licenseType ?? sourceLicense;
    if (
      (sourceLicense === 'cc_by_nc_sa' || sourceLicense === 'cc_by_sa') &&
      targetLicense !== sourceLicense
    ) {
      throw new AppError('VALIDATION_ERROR', '改作必須沿用原 SA／NC 授權條款', 422);
    }
    const title = String(resource.title ?? snapshot.title ?? 'Hub 改編教案');
    const subject = String(resource.subject ?? '');
    const gradeBand = String(resource.gradeBand ?? resource.grade_band ?? '');
    const attribution = {
      hubResourceId: resource.id ?? null,
      hubVersionId,
      authorName: fetched.author?.displayName ?? null,
      licenseType: sourceLicense,
      sourceTitle: title,
    };
    const lessonId = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        const inserted = await tx
          .insert(lessons)
          .values({
            orgId: auth.orgId,
            authorId: auth.sub,
            title,
            subject,
            gradeBand,
            astJson: toLessonAst(snapshot) as typeof lessons.$inferInsert['astJson'],
            version: 1,
            visibility: 'private',
            contentLicense: schoolLicenseFromHub(targetLicense),
            forkedFromHubVersionId: hubVersionId,
            forkedFromHubAttribution: attribution,
          })
          .returning({ id: lessons.id });
        return inserted[0]!.id;
      },
    );
    const linkedSchoolOrgHash = createHash('sha256').update(auth.orgId).digest('hex');
    const org = await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      const rows = await tx.select().from(organizations).where(eq(organizations.id, auth.orgId));
      return rows[0] ?? null;
    });
    const settings = (org?.settingsJson ?? {}) as Record<string, unknown>;
    const countyCode =
      input.countyCode ??
      (typeof settings.countyCode === 'string' ? settings.countyCode : null) ??
      (typeof settings.county_code === 'string' ? settings.county_code : null);
    const statsPayload = { versionId: hubVersionId, linkedSchoolOrgHash, countyCode };
    await fetchImpl(`${base}/hub-api/v1/bridge/fork-stats`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature': sign(secret, statsPayload),
      },
      body: JSON.stringify(statsPayload),
    }).catch(() => undefined);

    const result: HubBridgeForkResponse = HubBridgeForkResponseSchema.parse({
      lessonId,
      title,
      licenseType: targetLicense,
      forkedFromHubVersionId: hubVersionId,
      attribution,
      sourceResourceId: resource.id ?? hubVersionId,
    });
    return reply.status(201).send(result);
  });
}
