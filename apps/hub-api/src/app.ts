import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import Fastify from 'fastify';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import {
  HubAuthLoginSchema,
  HubAuthRegisterSchema,
  HubBookmarkUpsertSchema,
  HubBridgePublishSchema,
  HubCollectionCreateSchema,
  HubCollectionItemSchema,
  HubCollectionUpdateSchema,
  HubCounterNoticeSchema,
  HubEvidenceReportSchema,
  HubFlashcardCsvImportSchema,
  HubMediaFinalizeSchema,
  HubMediaInitSchema,
  HubParseTextSchema,
  HubPartnerApplicationSchema,
  HubProgressUpdateSchema,
  HubResourceCreateSchema,
  HubResourceQuerySchema,
  HubReviewCreateSchema,
  HubTakedownNoticeSchema,
  HubCheckpointSchema,
  HubCheckpointUpdateSchema,
  canonicalHubJson,
  parseCorsOrigin,
  validateHubEmbedUrl,
} from '@comclass/contracts';
import {
  requireHubAuth,
  optionalHubAuth,
  signHubToken,
  type HubClaims,
} from './auth.js';
import { HubAppError } from './errors.js';
import { createMemoryHubMediaStore, type HubMediaStore } from './media-store.js';

type QueryResult = { rows: Record<string, unknown>[]; rowCount?: number | null };
export interface HubSqlClient {
  query(text: string, params?: unknown[]): Promise<QueryResult>;
}

export interface HubApiDeps {
  db: HubSqlClient | { query?: unknown; $client?: HubSqlClient; pool?: HubSqlClient };
  jwtSecret: string;
  bridgeHmacSecret?: string;
  corsOrigin?: string | boolean;
  enqueueHubMedia?: (input: { assetId: string }) => Promise<void>;
  mediaStore?: HubMediaStore;
  fetchImpl?: typeof fetch;
  notebookAdapter?: import('@comclass/contracts').ExternalAiNotebookAdapter;
  logger?: boolean;
}

function resolveSql(db: HubApiDeps['db']): HubSqlClient {
  const candidate = db as { query?: unknown; $client?: HubSqlClient; pool?: HubSqlClient };
  if (typeof candidate.query === 'function') return candidate as HubSqlClient;
  if (candidate.$client && typeof candidate.$client.query === 'function') return candidate.$client;
  if (candidate.pool && typeof candidate.pool.query === 'function') return candidate.pool;
  throw new Error('Hub API 需要可查詢的 PostgreSQL client');
}

function camelKey(key: string): string {
  return key.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

function normalizeInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeInput);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      result[camelKey(key)] = normalizeInput(item);
    }
    return result;
  }
  return value;
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[2]!, 'hex');
  const actual = scryptSync(password, parts[1]!, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function iso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function slugify(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${ascii || 'hub'}-${randomBytes(3).toString('hex')}`;
}

function bridgeSignature(secret: string, value: unknown): string {
  return createHmac('sha256', secret).update(canonicalHubJson(value)).digest('hex');
}

function verifyHmacSignature(secret: string, value: unknown, signature: unknown): boolean {
  if (typeof signature !== 'string') return false;
  const expected = Buffer.from(bridgeSignature(secret, value), 'hex');
  const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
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

function scanCopyrightHygiene(input: unknown): { flagged: boolean; reasons: string[] } {
  const text = typeof input === 'string' ? input : canonicalHubJson(input);
  const reasons: string[] = [];
  if (/(康軒|翰林|南一|龍騰|泰宇|三民).{0,8}(課本|習作|題庫|截圖|掃描)/.test(text)) {
    reasons.push('疑似出版社課本或題庫掃描內容');
  }
  if (/(新聞轉貼全文|未授權圖片|學生姓名|學生座號)/.test(text)) {
    reasons.push('疑似未授權素材或學生個資');
  }
  return { flagged: reasons.length > 0, reasons };
}

function mapResource(row: Record<string, unknown>) {
  return {
    id: row.id,
    authorId: row.author_id,
    slug: row.slug,
    resourceType: row.resource_type,
    title: row.title,
    summary: row.summary,
    subject: row.subject,
    gradeBand: row.grade_band,
    durationBucket: row.duration_bucket,
    hardwareTier: row.hardware_tier,
    trustTier: row.trust_tier,
    aiProvenance: row.ai_provenance,
    licenseType: row.license_type,
    visibility: row.visibility,
    commerceEligible: row.commerce_eligible,
    latestVersionId: row.latest_version_id,
    forkedFromVersionId: row.forked_from_version_id,
    forkLineageDepth: row.fork_lineage_depth,
    adoptedSchoolsCount: row.adopted_schools_count,
    adoptedCountiesCount: row.adopted_counties_count,
    forkCount: row.fork_count,
    bookmarkCount: row.bookmark_count,
    status: row.status,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapVersion(row: Record<string, unknown>) {
  return {
    id: row.id,
    resourceId: row.resource_id,
    versionNum: row.version_num,
    snapshot: row.snapshot_json,
    embedProvider: row.embed_provider,
    embedUrl: row.embed_url,
    linkStatus: row.link_status,
    linkCheckedAt: iso(row.link_checked_at),
    linkFailureSince: iso(row.link_failure_since),
    coAuthors: row.co_authors,
    plcName: row.plc_name,
    linkedObservationCount: row.linked_observation_count,
    copyrightDeclarations: row.copyright_declaration_json,
    provenanceSignature: row.provenance_signature,
    publishedAt: iso(row.published_at),
    status: row.status,
    createdAt: iso(row.created_at),
  };
}

function mapCheckpoint(row: Record<string, unknown>) {
  return {
    id: row.id,
    versionId: row.version_id,
    triggerType: row.trigger_type,
    triggerValue: row.trigger_value,
    promptType: row.prompt_type,
    payload: row.payload_json,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseHubFlashcards(csv: string): Array<{ front: string; back: string }> {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return [];
  const first = parseCsvLine(lines[0]!);
  const hasHeader = first.some((cell) => /^(question|front|term|prompt|題目|問題)$/i.test(cell));
  const start = hasHeader ? 1 : 0;
  const cards: Array<{ front: string; back: string }> = [];
  for (let i = start; i < lines.length; i += 1) {
    const cells = parseCsvLine(lines[i]!);
    const front = (cells[0] ?? '').trim();
    const back = (cells[1] ?? '').trim();
    if (front) cards.push({ front, back });
  }
  return cards;
}

export function parseHubStudyText(text: string, title = 'NotebookLM 學習指南'): Array<Record<string, unknown>> {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: Array<Record<string, unknown>> = [];
  let sectionTitle = title;
  let paragraphs: string[] = [];
  const questions: Array<Record<string, unknown>> = [];
  let order = 0;
  const flushParagraph = () => {
    if (paragraphs.length === 0) return;
    blocks.push({
      id: `hub-${order}-presentation`,
      type: 'presentation',
      phase: 'pre_class',
      order,
      title: sectionTitle,
      curriculumCodes: [],
      payload: { slides: [{ title: sectionTitle, markdown: paragraphs.join('\n').trim() }] },
    });
    order += 1;
    paragraphs = [];
  };
  const flushQuestions = () => {
    if (questions.length === 0) return;
    blocks.push({
      id: `hub-${order}-quiz`,
      type: 'quiz',
      phase: 'in_class',
      order,
      title: `${sectionTitle} 測驗`,
      curriculumCodes: [],
      payload: { showResultAfterSubmit: true, questions: questions.splice(0) },
    });
    order += 1;
  };
  let currentQuestion: Record<string, unknown> | null = null;
  let currentOptions: string[] = [];
  const flushQuestion = () => {
    if (!currentQuestion) return;
    const q = currentQuestion;
    if (currentOptions.length >= 2) {
      q.kind = 'single_choice';
      q.options = currentOptions.splice(0);
      q.correctIndex = 0;
    } else {
      q.kind = 'short_text';
    }
    questions.push(q);
    currentQuestion = null;
    currentOptions = [];
  };
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      flushQuestion();
      flushQuestions();
      flushParagraph();
      sectionTitle = heading[1]!.trim();
      continue;
    }
    const questionMatch = line.match(/^(?:\d+[.)、]|Q\d+[:.]?)\s*(.+)$/);
    if (questionMatch) {
      flushQuestion();
      flushParagraph();
      currentQuestion = {
        id: `q${questions.length + 1}`,
        kind: 'short_text',
        prompt: questionMatch[1]!.trim(),
      };
      continue;
    }
    const optionMatch = line.match(/^(?:[A-Da-d][.)、]|[-*])\s*(.+)$/);
    if (optionMatch && currentQuestion) {
      currentOptions.push(optionMatch[1]!.trim());
      continue;
    }
    const answerMatch = line.match(/^(?:答案|Answer|正解)[:：]\s*(.+)$/i);
    if (answerMatch && currentQuestion) {
      currentQuestion.answerHint = answerMatch[1]!.trim();
      continue;
    }
    if (currentQuestion) {
      currentQuestion.prompt = `${String(currentQuestion.prompt)} ${line}`;
      continue;
    }
    paragraphs.push(line);
  }
  flushQuestion();
  flushQuestions();
  flushParagraph();
  if (blocks.length === 0) {
    blocks.push({
      id: 'hub-0-presentation',
      type: 'presentation',
      phase: 'pre_class',
      order: 0,
      title,
      curriculumCodes: [],
      payload: { slides: [{ title, markdown: text.trim() }] },
    });
  }
  return blocks;
}

export function buildHubApiApp(deps: HubApiDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 25 * 1024 * 1024 });
  const sql = resolveSql(deps.db);
  const bridgeSecret = deps.bridgeHmacSecret ?? '';
  const mediaStore = deps.mediaStore ?? createMemoryHubMediaStore();

  app.addContentTypeParser(
    /^(application\/octet-stream|audio\/.+|image\/.+|video\/.+|application\/pdf)$/,
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );

  void app.register(cors, { origin: parseCorsOrigin(deps.corsOrigin) });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HubAppError) {
      return reply
        .status(error.statusCode)
        .send({ error: { code: error.code, message: error.message, requestId: request.id } });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: '請求參數格式錯誤',
          requestId: request.id,
          details: error.issues,
        },
      });
    }
    const pgCode = (error as { code?: string } | null)?.code;
    if (pgCode === '23505') {
      return reply.status(409).send({
        error: { code: 'CONFLICT', message: '資料已存在', requestId: request.id },
      });
    }
    if (pgCode === '23514') {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: '資料違反資料庫約束', requestId: request.id },
      });
    }
    request.log.error(error);
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Hub 服務發生錯誤', requestId: request.id },
    });
  });

  async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    const result = await sql.query(text, params);
    return result.rows as T[];
  }
  async function one<T = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ): Promise<T | null> {
    const rows = await q<T>(text, params);
    return rows[0] ?? null;
  }
  async function userRole(claims: HubClaims): Promise<string> {
    const row = await one<{ role: string }>('SELECT role FROM hub_users WHERE id = $1', [claims.sub]);
    return row?.role ?? claims.role;
  }
  async function requireAdminOrModerator(request: FastifyRequest): Promise<HubClaims> {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const role = await userRole(claims);
    if (role !== 'admin' && role !== 'moderator') {
      throw new HubAppError('FORBIDDEN', '僅管理員或內容把關員可執行此操作', 403);
    }
    return claims;
  }
  function normalizeBody(body: unknown): unknown {
    return normalizeInput(body);
  }

  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async () => {
    await q('SELECT 1');
    return { status: 'ready' };
  });

  // ---- Auth ----
  app.post('/hub-api/v1/auth/register', async (request, reply) => {
    const body = normalizeBody(request.body) as Record<string, unknown>;
    const requestedRole = body.role;
    if (
      requestedRole !== undefined &&
      requestedRole !== 'creator' &&
      requestedRole !== 'learner'
    ) {
      throw new HubAppError('VALIDATION_ERROR', '公開註冊僅允許 creator 或 learner 角色', 400);
    }
    const input = HubAuthRegisterSchema.parse(body);
    const role = requestedRole === 'learner' ? 'learner' : 'creator';
    const existing = await one('SELECT id FROM hub_users WHERE email = $1', [input.email.toLowerCase()]);
    if (existing) throw new HubAppError('CONFLICT', '此電子郵件已註冊', 409);
    const id = randomUUID();
    const inserted = await one<Record<string, unknown>>(
      `INSERT INTO hub_users (id, email, password_hash, display_name, role, county_code, school_tier)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, email, display_name, role, county_code, school_tier, created_at`,
      [
        id,
        input.email.toLowerCase(),
        hashPassword(input.password),
        input.displayName,
        role,
        input.countyCode ?? null,
        input.schoolTier ?? null,
      ],
    );
    const token = await signHubToken(
      { sub: id, email: input.email.toLowerCase(), role, displayName: input.displayName },
      deps.jwtSecret,
    );
    return reply.status(201).send({
      token,
      user: {
        id: inserted?.id,
        email: inserted?.email,
        displayName: inserted?.display_name,
        role: inserted?.role,
        countyCode: inserted?.county_code,
        schoolTier: inserted?.school_tier,
      },
    });
  });

  app.post('/hub-api/v1/auth/login', async (request, reply) => {
    const input = HubAuthLoginSchema.parse(normalizeBody(request.body));
    const row = await one<Record<string, unknown>>(
      'SELECT * FROM hub_users WHERE email = $1',
      [input.email.toLowerCase()],
    );
    if (!row || !verifyPassword(input.password, String(row.password_hash))) {
      throw new HubAppError('UNAUTHORIZED', '電子郵件或密碼錯誤', 401);
    }
    const token = await signHubToken(
      {
        sub: String(row.id),
        email: String(row.email),
        role: row.role as HubClaims['role'],
        displayName: String(row.display_name),
      },
      deps.jwtSecret,
    );
    return reply.send({
      token,
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
        countyCode: row.county_code,
        schoolTier: row.school_tier,
        publishingSuspended: row.publishing_suspended,
      },
    });
  });

  app.get('/hub-api/v1/auth/me', async (request) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const row = await one<Record<string, unknown>>('SELECT * FROM hub_users WHERE id = $1', [claims.sub]);
    if (!row) throw new HubAppError('UNAUTHORIZED', 'Hub 使用者不存在', 401);
    return {
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
        countyCode: row.county_code,
        schoolTier: row.school_tier,
        infringementStrikes: row.infringement_strikes,
        publishingSuspended: row.publishing_suspended,
        createdAt: iso(row.created_at),
      },
    };
  });

  // ---- Public resources ----
  app.get('/hub-api/v1/resources', async (request) => {
    const query = HubResourceQuerySchema.parse(normalizeInput(request.query ?? {}));
    const params: unknown[] = [];
    const where: string[] = ["r.visibility = 'public'", "r.status NOT IN ('takedown','takedown_pending')"];
    const keyword = query.q ?? query.search;
    if (keyword && keyword.trim()) {
      params.push(keyword.trim());
      where.push(
        `(r.search_tsv @@ plainto_tsquery('simple', $${params.length}) OR r.title ILIKE '%' || $${params.length} || '%' OR r.summary ILIKE '%' || $${params.length} || '%')`,
      );
    }
    if (query.gradeBand) {
      params.push(query.gradeBand);
      where.push(`r.grade_band = $${params.length}`);
    }
    if (query.subject) {
      params.push(query.subject);
      where.push(`r.subject = $${params.length}`);
    }
    if (query.hardwareTier) {
      params.push(query.hardwareTier);
      where.push(`r.hardware_tier = $${params.length}`);
    }
    if (query.trustTier) {
      params.push(query.trustTier);
      where.push(`r.trust_tier = $${params.length}`);
    }
    if (query.resourceType) {
      params.push(query.resourceType);
      where.push(`r.resource_type = $${params.length}`);
    }
    if (query.licenseType) {
      params.push(query.licenseType);
      where.push(`r.license_type = $${params.length}`);
    }
    if (query.publisher) {
      params.push(query.publisher);
      where.push(
        `EXISTS (SELECT 1 FROM hub_resource_taxonomy t WHERE t.resource_id = r.id AND t.publisher = $${params.length})`,
      );
    }
    params.push(query.limit, query.offset);
    const rows = await q<Record<string, unknown>>(
      `SELECT r.*, v.embed_provider AS latest_embed_provider, v.embed_url AS latest_embed_url,
              v.link_status AS latest_link_status
       FROM hub_resources r
       LEFT JOIN hub_content_versions v ON v.id = r.latest_version_id
       WHERE ${where.join(' AND ')}
       ORDER BY
         CASE WHEN v.link_status = 'broken' THEN 1 ELSE 0 END ASC,
         CASE r.trust_tier WHEN 'peer_verified' THEN 0 WHEN 'classroom_tested' THEN 1 ELSE 2 END,
         r.updated_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const items = rows.map((row) => ({
      ...mapResource(row),
      embedProvider: row.latest_embed_provider,
      embedUrl: row.latest_embed_url,
      linkStatus: row.latest_link_status,
    }));
    return { items, resources: items, total: items.length };
  });

  app.get('/hub-api/v1/resources/:id', async (request) => {
    const params = request.params as { id: string };
    const row = await one<Record<string, unknown>>(
      `SELECT r.*,
              COALESCE((
                SELECT json_agg(v ORDER BY v.version_num DESC)
                FROM hub_content_versions v
                WHERE v.resource_id = r.id
              ), '[]'::json) AS versions_json,
              COALESCE((
                SELECT json_agg(c ORDER BY c.trigger_value ASC, c.created_at ASC)
                FROM hub_video_checkpoints c
                WHERE c.version_id = COALESCE(
                  r.latest_version_id,
                  (SELECT v2.id FROM hub_content_versions v2
                   WHERE v2.resource_id = r.id ORDER BY v2.version_num DESC LIMIT 1)
                )
              ), '[]'::json) AS checkpoints_json,
              COALESCE((
                SELECT json_agg(t ORDER BY t.created_at ASC)
                FROM hub_resource_taxonomy t
                WHERE t.resource_id = r.id
              ), '[]'::json) AS taxonomy_json,
              (
                SELECT row_to_json(u)
                FROM (
                  SELECT id, display_name, avatar_url, plc_badge
                  FROM hub_users u
                  WHERE u.id = r.author_id
                ) u
              ) AS author_json
       FROM hub_resources r WHERE r.id = $1`,
      [params.id],
    );
    if (!row) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    if (row.status === 'takedown' || row.status === 'takedown_pending') {
      throw new HubAppError('GONE', '此資源已依第 90-4 條通知取下', 410);
    }
    if (row.visibility === 'private') {
      const claims = await optionalHubAuth(request, deps.jwtSecret);
      if (!claims || (claims.sub !== row.author_id && !['admin', 'moderator'].includes(await userRole(claims)))) {
        throw new HubAppError('NOT_FOUND', '找不到資源', 404);
      }
    }
    const versions = Array.isArray(row.versions_json)
      ? (row.versions_json as Record<string, unknown>[])
      : [];
    const latest =
      versions.find((version) => version.id === row.latest_version_id) ?? versions[0] ?? null;
    const checkpoints = Array.isArray(row.checkpoints_json)
      ? (row.checkpoints_json as Record<string, unknown>[])
      : [];
    const taxonomy = Array.isArray(row.taxonomy_json)
      ? (row.taxonomy_json as Record<string, unknown>[])
      : [];
    const author = row.author_json && typeof row.author_json === 'object'
      ? (row.author_json as Record<string, unknown>)
      : null;
    const mapped = mapResource(row);
    return {
      ...mapped,
      resource: mapped,
      versions: versions.map(mapVersion),
      latestVersion: latest ? mapVersion(latest) : null,
      checkpoints: checkpoints.map(mapCheckpoint),
      taxonomy,
      author: author
        ? {
            id: author.id,
            displayName: author.display_name,
            avatarUrl: author.avatar_url,
            plcBadge: author.plc_badge,
          }
        : null,
    };
  });

  app.post('/hub-api/v1/resources', async (request, reply) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubResourceCreateSchema.parse(normalizeBody(request.body));
    if (
      (input.licenseType === 'cc_by_nc_sa' || input.licenseType === 'external_embed_only') &&
      input.commerceEligible
    ) {
      throw new HubAppError('VALIDATION_ERROR', '此授權類型不可標記為商業可用', 400);
    }
    const embed = validateHubEmbedUrl(input.embedUrl);
    if (input.embedUrl && !embed.ok) {
      throw new HubAppError('VALIDATION_ERROR', '嵌入網址不在安全白名單內', 400);
    }
    const user = await one<Record<string, unknown>>('SELECT * FROM hub_users WHERE id = $1', [claims.sub]);
    if (!user) throw new HubAppError('UNAUTHORIZED', 'Hub 使用者不存在', 401);
    if (input.visibility === 'public') {
      if (user.publishing_suspended) {
        throw new HubAppError('FORBIDDEN', '此帳號已暫停公開發佈', 403);
      }
      if (!declarationsSigned(input.copyrightDeclarations)) {
        throw new HubAppError('VALIDATION_ERROR', '公開發佈必須完成四項著作權清潔聲明', 400);
      }
      if (
        input.copyrightScan &&
        (input.copyrightScan.blocked === true ||
          input.copyrightScan.flagged === true ||
          input.copyrightScan.passed === false)
      ) {
        throw new HubAppError('UNPROCESSABLE_ENTITY', '著作權清潔預掃未通過', 422);
      }
      const scan = scanCopyrightHygiene({
        title: input.title,
        summary: input.summary,
        snapshot: input.snapshot,
        embedUrl: input.embedUrl,
      });
      if (scan.flagged) {
        throw new HubAppError('UNPROCESSABLE_ENTITY', `著作權清潔預掃未通過：${scan.reasons.join('；')}`, 422);
      }
    }
    const resourceId = randomUUID();
    const versionId = randomUUID();
    const slug = input.slug ?? slugify(input.title);
    const signature =
      bridgeSecret && input.visibility === 'public'
        ? bridgeSignature(bridgeSecret, input.snapshot)
        : null;
    await q(
      `INSERT INTO hub_resources (
        id, author_id, slug, resource_type, title, summary, subject, grade_band, duration_bucket,
        hardware_tier, trust_tier, ai_provenance, license_type, visibility, commerce_eligible,
        forked_from_version_id, fork_lineage_depth, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ai_draft',$11,$12,$13,$14,$15,$16,'active')`,
      [
        resourceId,
        claims.sub,
        slug,
        input.resourceType,
        input.title,
        input.summary,
        input.subject,
        input.gradeBand,
        input.durationBucket,
        input.hardwareTier,
        input.aiProvenance,
        input.licenseType,
        input.visibility,
        input.commerceEligible,
        input.forkedFromVersionId ?? null,
        input.forkLineageDepth,
      ],
    );
    await q(
      `INSERT INTO hub_content_versions (
        id, resource_id, version_num, snapshot_json, embed_provider, embed_url,
        co_authors, plc_name, linked_observation_count, copyright_declaration_json,
        provenance_signature, published_at, status
      ) VALUES ($1,$2,1,$3::jsonb,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10,$11,'active')`,
      [
        versionId,
        resourceId,
        JSON.stringify(input.snapshot ?? {}),
        embed.provider,
        embed.normalizedUrl,
        JSON.stringify(input.coAuthors ?? []),
        input.plcName ?? null,
        input.linkedObservationCount ?? 0,
        JSON.stringify(input.copyrightDeclarations ?? {}),
        signature,
        input.visibility === 'public' ? new Date() : null,
      ],
    );
    await q('UPDATE hub_resources SET latest_version_id = $1 WHERE id = $2', [versionId, resourceId]);
    for (const [index, checkpoint] of input.checkpoints.entries()) {
      await q(
        `INSERT INTO hub_video_checkpoints (version_id, trigger_type, trigger_value, prompt_type, payload_json)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [
          versionId,
          checkpoint.triggerType,
          checkpoint.triggerValue,
          checkpoint.promptType,
          JSON.stringify(checkpoint.payload ?? {}),
        ],
      );
      if (input.visibility === 'public' && index === 0) {
        await q(
          `INSERT INTO hub_contributor_credits (user_id, delta, reason, reference_resource_id)
           VALUES ($1, 2, 'checkpoint_remix', $2)`,
          [claims.sub, resourceId],
        );
      }
    }
    for (const tax of input.taxonomy) {
      await q(
        `INSERT INTO hub_resource_taxonomy (resource_id, publisher, unit_label, curriculum_codes, verified_by_count)
         VALUES ($1,$2,$3,$4::text[],$5)`,
        [resourceId, tax.publisher, tax.unitLabel, tax.curriculumCodes, tax.verifiedByCount],
      );
    }
    if (input.visibility === 'public') {
      await q(
        `INSERT INTO hub_contributor_credits (user_id, delta, reason, reference_resource_id)
         VALUES ($1, 10, 'publish_verified', $2)`,
        [claims.sub, resourceId],
      );
    }
    const row = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [resourceId]);
    const mapped = row ? mapResource(row) : null;
    return reply.status(201).send({
      ...(mapped ?? {}),
      resource: mapped,
      resourceId,
      versionId,
      versionNum: 1,
      provenanceSignature: signature,
    });
  });

  async function ownedResource(
    request: FastifyRequest,
    resourceId: string,
  ): Promise<{ claims: HubClaims; resource: Record<string, unknown> }> {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [resourceId]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    if (resource.author_id !== claims.sub) {
      const role = await userRole(claims);
      if (role !== 'admin' && role !== 'moderator') {
        throw new HubAppError('FORBIDDEN', '僅資源作者可操作', 403);
      }
    }
    return { claims, resource };
  }

  async function latestVersionIdFor(resource: Record<string, unknown>, requested?: string | null) {
    if (requested) return requested;
    if (resource.latest_version_id) return String(resource.latest_version_id);
    const row = await one<{ id: string }>(
      'SELECT id FROM hub_content_versions WHERE resource_id = $1 ORDER BY version_num DESC LIMIT 1',
      [resource.id],
    );
    return row?.id ?? null;
  }

  app.get('/hub-api/v1/resources/:id/checkpoints', async (request) => {
    const params = request.params as { id: string };
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [params.id]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    const versionId = await latestVersionIdFor(resource);
    if (!versionId) return { checkpoints: [] };
    const rows = await q<Record<string, unknown>>(
      'SELECT * FROM hub_video_checkpoints WHERE version_id = $1 ORDER BY trigger_value ASC, created_at ASC',
      [versionId],
    );
    return { checkpoints: rows.map(mapCheckpoint) };
  });

  app.post('/hub-api/v1/resources/:id/checkpoints', async (request, reply) => {
    const params = request.params as { id: string };
    const { claims, resource } = await ownedResource(request, params.id);
    const input = HubCheckpointSchema.parse(normalizeBody(request.body));
    const versionId = await latestVersionIdFor(resource, input.versionId);
    if (!versionId) throw new HubAppError('NOT_FOUND', '找不到版本', 404);
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_video_checkpoints (version_id, trigger_type, trigger_value, prompt_type, payload_json)
       VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING *`,
      [versionId, input.triggerType, input.triggerValue, input.promptType, JSON.stringify(input.payload ?? {})],
    );
    await q(
      `INSERT INTO hub_contributor_credits (user_id, delta, reason, reference_resource_id)
       VALUES ($1, 2, 'checkpoint_remix', $2)`,
      [claims.sub, resource.id],
    );
    const mapped = row ? mapCheckpoint(row) : null;
    return reply.status(201).send({ ...(mapped ?? {}), checkpoint: mapped });
  });

  app.patch('/hub-api/v1/resources/:id/checkpoints/:checkpointId', async (request) => {
    const params = request.params as { id: string; checkpointId: string };
    const { resource } = await ownedResource(request, params.id);
    const input = HubCheckpointUpdateSchema.parse(normalizeBody(request.body));
    const versionId = await latestVersionIdFor(resource, input.versionId);
    const existing = await one<Record<string, unknown>>(
      'SELECT * FROM hub_video_checkpoints WHERE id = $1',
      [params.checkpointId],
    );
    if (!existing || (versionId && existing.version_id !== versionId)) {
      throw new HubAppError('NOT_FOUND', '找不到檢核點', 404);
    }
    const row = await one<Record<string, unknown>>(
      `UPDATE hub_video_checkpoints SET
         trigger_type = COALESCE($2, trigger_type),
         trigger_value = COALESCE($3, trigger_value),
         prompt_type = COALESCE($4, prompt_type),
         payload_json = COALESCE($5::jsonb, payload_json),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        params.checkpointId,
        input.triggerType ?? null,
        input.triggerValue ?? null,
        input.promptType ?? null,
        input.payload ? JSON.stringify(input.payload) : null,
      ],
    );
    return { checkpoint: row ? mapCheckpoint(row) : null };
  });

  app.delete('/hub-api/v1/resources/:id/checkpoints/:checkpointId', async (request) => {
    const params = request.params as { id: string; checkpointId: string };
    await ownedResource(request, params.id);
    await q('DELETE FROM hub_video_checkpoints WHERE id = $1', [params.checkpointId]);
    return { deleted: true };
  });

  app.get('/hub-api/v1/resources/:id/progress', async (request) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const row = await one<Record<string, unknown>>(
      'SELECT * FROM hub_learner_progress WHERE user_id = $1 AND resource_id = $2',
      [claims.sub, params.id],
    );
    return {
      progress: row
        ? {
            id: row.id,
            resourceId: row.resource_id,
            versionId: row.version_id,
            completedCheckpoints: row.completed_checkpoints,
            watchedSeconds: row.watched_seconds,
            notesText: row.notes_text,
            updatedAt: iso(row.updated_at),
          }
        : null,
    };
  });

  async function updateProgress(request: FastifyRequest, resourceId: string) {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubProgressUpdateSchema.parse(normalizeBody(request.body));
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [resourceId]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    const versionId = input.versionId ?? (await latestVersionIdFor(resource));
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_learner_progress (user_id, resource_id, version_id, completed_checkpoints, watched_seconds, notes_text, updated_at)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,now())
       ON CONFLICT (user_id, resource_id) DO UPDATE SET
         version_id = EXCLUDED.version_id,
         completed_checkpoints = EXCLUDED.completed_checkpoints,
         watched_seconds = EXCLUDED.watched_seconds,
         notes_text = EXCLUDED.notes_text,
         updated_at = now()
       RETURNING *`,
      [
        claims.sub,
        resourceId,
        versionId,
        JSON.stringify(input.completedCheckpoints ?? []),
        input.watchedSeconds ?? 0,
        input.notesText ?? '',
      ],
    );
    return {
      progress: row
        ? {
            id: row.id,
            resourceId: row.resource_id,
            versionId: row.version_id,
            completedCheckpoints: row.completed_checkpoints,
            watchedSeconds: row.watched_seconds,
            notesText: row.notes_text,
            updatedAt: iso(row.updated_at),
          }
        : null,
    };
  }
  app.put('/hub-api/v1/resources/:id/progress', async (request) =>
    updateProgress(request, (request.params as { id: string }).id),
  );
  app.post('/hub-api/v1/resources/:id/progress', async (request) =>
    updateProgress(request, (request.params as { id: string }).id),
  );

  app.get('/hub-api/v1/resources/:id/reviews', async (request) => {
    const params = request.params as { id: string };
    const rows = await q<Record<string, unknown>>(
      'SELECT * FROM hub_practice_reviews WHERE resource_id = $1 ORDER BY created_at DESC',
      [params.id],
    );
    return {
      reviews: rows.map((row) => ({
        id: row.id,
        resourceId: row.resource_id,
        reviewerId: row.reviewer_id,
        easeScore: row.ease_score,
        fitLevel: row.fit_level,
        classroomNote: row.classroom_note,
        verifiedAdopted: row.verified_adopted,
        createdAt: iso(row.created_at),
      })),
    };
  });

  app.post('/hub-api/v1/resources/:id/reviews', async (request, reply) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubReviewCreateSchema.parse(normalizeBody(request.body));
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [params.id]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    const existing = await one<Record<string, unknown>>(
      'SELECT id FROM hub_practice_reviews WHERE resource_id = $1 AND reviewer_id = $2',
      [params.id, claims.sub],
    );
    if (existing) throw new HubAppError('CONFLICT', '同一教師僅能提交一次實戰回饋', 409);
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_practice_reviews (resource_id, reviewer_id, ease_score, fit_level, classroom_note, verified_adopted)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [params.id, claims.sub, input.easeScore, input.fitLevel, input.classroomNote, input.verifiedAdopted],
    );
    const adopted = await one<{ count: string }>(
      'SELECT count(*)::text AS count FROM hub_practice_reviews WHERE resource_id = $1 AND verified_adopted = true',
      [params.id],
    );
    const adoptedCount = Number(adopted?.count ?? 0);
    const nextTrust =
      adoptedCount >= 3
        ? 'peer_verified'
        : adoptedCount >= 1 && resource.trust_tier === 'ai_draft'
          ? 'classroom_tested'
          : resource.trust_tier;
    if (nextTrust !== resource.trust_tier) {
      await q('UPDATE hub_resources SET trust_tier = $1, updated_at = now() WHERE id = $2', [
        nextTrust,
        params.id,
      ]);
    }
    return reply.status(201).send({
      review: row
        ? {
            id: row.id,
            resourceId: row.resource_id,
            reviewerId: row.reviewer_id,
            easeScore: row.ease_score,
            fitLevel: row.fit_level,
            classroomNote: row.classroom_note,
            verifiedAdopted: row.verified_adopted,
            createdAt: iso(row.created_at),
          }
        : null,
      trustTier: nextTrust,
    });
  });

  // ---- NotebookLM ----
  app.get('/hub-api/v1/resources/:id/notebooklm-export', async (request) => {
    const params = request.params as { id: string };
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [params.id]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    if (resource.status === 'takedown' || resource.status === 'takedown_pending') {
      throw new HubAppError('GONE', '此資源已取下', 410);
    }
    const version = await one<Record<string, unknown>>(
      'SELECT * FROM hub_content_versions WHERE id = $1',
      [resource.latest_version_id],
    );
    const snapshot = (version?.snapshot_json ?? {}) as Record<string, unknown>;
    const links = new Set<string>();
    if (typeof version?.embed_url === 'string') links.add(version.embed_url);
    const collect = (value: unknown) => {
      if (typeof value === 'string') {
        const matches = value.match(/https?:\/\/[^\s)"'<>]+/g) ?? [];
        for (const match of matches) links.add(match);
      } else if (Array.isArray(value)) {
        value.forEach(collect);
      } else if (value && typeof value === 'object') {
        Object.values(value as Record<string, unknown>).forEach(collect);
      }
    };
    collect(snapshot);
    const lines = [
      `# ${String(resource.title)}`,
      '',
      String(resource.summary ?? ''),
      '',
      `學段：${String(resource.grade_band ?? '')}`,
      `學科：${String(resource.subject ?? '')}`,
      '',
      '## 學習內容',
      '',
      '```json',
      JSON.stringify(snapshot, null, 2),
      '```',
    ];
    const markdown = lines.join('\n');
    const referenceLinks = [...links];
    return {
      resourceId: resource.id,
      title: resource.title,
      markdown,
      lessonSourcesMarkdown: markdown,
      referenceLinks,
      referenceLinksText: referenceLinks.join('\n'),
      generatedAt: new Date().toISOString(),
    };
  });

  app.post('/hub-api/v1/notebooklm/import-flashcards', async (request) => {
    const body = normalizeBody(request.body) as Record<string, unknown>;
    const input = HubFlashcardCsvImportSchema.parse(body);
    const csv = input.csv ?? input.content ?? '';
    const cards = parseHubFlashcards(csv);
    const blocks = [
      {
        id: `hub-flashcards-${randomBytes(3).toString('hex')}`,
        type: 'quiz',
        phase: 'in_class',
        order: 0,
        title: 'NotebookLM 閃卡快問快答',
        curriculumCodes: [],
        payload: {
          showResultAfterSubmit: true,
          questions: cards.map((card, index) => ({
            id: `fc${index + 1}`,
            kind: 'short_text',
            prompt: card.front,
            acceptedAnswers: card.back ? [card.back] : [],
          })),
        },
      },
    ];
    return { cards, questions: cards, blocks };
  });

  app.post('/hub-api/v1/notebooklm/parse-text', async (request) => {
    const input = HubParseTextSchema.parse(normalizeBody(request.body));
    if (deps.notebookAdapter) {
      const result = await deps.notebookAdapter.parseTextToBlocks(input);
      return { blocks: result.blocks, source: result.source };
    }
    const blocks = parseHubStudyText(input.text, input.title ?? 'NotebookLM 學習指南');
    return { blocks, source: 'deterministic' };
  });

  // ---- Media ----
  app.post('/hub-api/v1/media/init', async (request, reply) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubMediaInitSchema.parse(normalizeBody(request.body));
    let versionId = input.versionId ?? null;
    if (!versionId && input.resourceId) {
      const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [input.resourceId]);
      if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
      if (resource.author_id !== claims.sub) {
        const role = await userRole(claims);
        if (role !== 'admin' && role !== 'moderator') throw new HubAppError('FORBIDDEN', '僅作者可上傳媒體', 403);
      }
      versionId = await latestVersionIdFor(resource);
    }
    if (!versionId) throw new HubAppError('VALIDATION_ERROR', '需要 versionId 或 resourceId', 400);
    const version = await one<Record<string, unknown>>('SELECT * FROM hub_content_versions WHERE id = $1', [versionId]);
    if (!version) throw new HubAppError('NOT_FOUND', '找不到版本', 404);
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [version.resource_id]);
    if (resource && resource.author_id !== claims.sub) {
      const role = await userRole(claims);
      if (role !== 'admin' && role !== 'moderator') throw new HubAppError('FORBIDDEN', '僅作者可上傳媒體', 403);
    }
    const assetId = randomUUID();
    const originalKey = `hub-media/${assetId}/original`;
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_media_assets (
        id, version_id, asset_type, original_key, mime_type, size_bytes, scan_status,
        exif_stripped, student_release_verified
      ) VALUES ($1,$2,$3,$4,$5,$6,'pending',false,$7) RETURNING *`,
      [
        assetId,
        versionId,
        input.assetType,
        originalKey,
        input.contentType,
        input.sizeBytes ?? null,
        input.studentReleaseVerified,
      ],
    );
    return reply.status(201).send({
      assetId,
      versionId,
      assetType: input.assetType,
      originalKey,
      uploadKey: originalKey,
      scanStatus: row?.scan_status ?? 'pending',
      uploadUrl: `/hub-api/v1/media/${assetId}/upload`,
    });
  });


  app.put('/hub-api/v1/media/:assetId/upload', async (request) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const assetId = (request.params as { assetId: string }).assetId;
    const asset = await one<Record<string, unknown>>('SELECT * FROM hub_media_assets WHERE id = $1', [assetId]);
    if (!asset || asset.deleted_at) throw new HubAppError('NOT_FOUND', '找不到媒體資產', 404);
    const version = await one<Record<string, unknown>>('SELECT * FROM hub_content_versions WHERE id = $1', [asset.version_id]);
    const resource = version
      ? await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [version.resource_id])
      : null;
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到媒體所屬資源', 404);
    if (resource.author_id !== claims.sub) {
      const role = await userRole(claims);
      if (role !== 'admin' && role !== 'moderator') throw new HubAppError('FORBIDDEN', '僅作者可上傳媒體', 403);
    }
    const originalKey = typeof asset.original_key === 'string' ? asset.original_key : '';
    if (!originalKey) throw new HubAppError('VALIDATION_ERROR', '媒體已無原始鍵', 400);
    const raw = request.body;
    let bytes: Uint8Array;
    if (Buffer.isBuffer(raw)) {
      bytes = raw;
    } else if (raw instanceof Uint8Array) {
      bytes = raw;
    } else if (raw && typeof raw === 'object' && typeof (raw as { bytesBase64?: unknown }).bytesBase64 === 'string') {
      bytes = Buffer.from((raw as { bytesBase64: string }).bytesBase64, 'base64');
    } else {
      throw new HubAppError('VALIDATION_ERROR', '缺少媒體檔案內容', 400);
    }
    if (bytes.length === 0) throw new HubAppError('VALIDATION_ERROR', '缺少媒體檔案內容', 400);
    const contentType =
      String(request.headers['content-type'] ?? asset.mime_type ?? 'application/octet-stream')
        .split(';')[0]
        ?.trim() || 'application/octet-stream';
    await mediaStore.putObject({ key: originalKey, body: bytes, contentType });
    await q('UPDATE hub_media_assets SET updated_at = now() WHERE id = $1', [assetId]);
    return { assetId, originalKey, uploaded: true, sizeBytes: bytes.length };
  });

  app.post('/hub-api/v1/media/finalize', async (request) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubMediaFinalizeSchema.parse(normalizeBody(request.body));
    const asset = await one<Record<string, unknown>>('SELECT * FROM hub_media_assets WHERE id = $1', [input.assetId]);
    if (!asset) throw new HubAppError('NOT_FOUND', '找不到媒體資產', 404);
    const version = await one<Record<string, unknown>>('SELECT * FROM hub_content_versions WHERE id = $1', [asset.version_id]);
    const resource = version
      ? await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [version.resource_id])
      : null;
    if (resource && resource.author_id !== claims.sub) {
      const role = await userRole(claims);
      if (role !== 'admin' && role !== 'moderator') throw new HubAppError('FORBIDDEN', '僅作者可完成媒體上傳', 403);
    }
    if (
      input.originalKey !== undefined &&
      input.originalKey !== null &&
      input.originalKey !== asset.original_key
    ) {
      throw new HubAppError('VALIDATION_ERROR', 'originalKey 與已建立媒體資產不符', 400);
    }
    if (!asset.original_key) throw new HubAppError('VALIDATION_ERROR', '媒體已無原始鍵', 400);
    const uploaded = await mediaStore.objectExists(String(asset.original_key));
    if (!uploaded) {
      throw new HubAppError('VALIDATION_ERROR', '尚未上傳媒體檔案，無法送交掃描', 400);
    }
    const row = await one<Record<string, unknown>>(
      `UPDATE hub_media_assets SET scan_status = 'scanning', updated_at = now()
       WHERE id = $1 RETURNING *`,
      [input.assetId],
    );
    if (deps.enqueueHubMedia) await deps.enqueueHubMedia({ assetId: input.assetId });
    return {
      asset: row
        ? {
            id: row.id,
            versionId: row.version_id,
            assetType: row.asset_type,
            originalKey: row.original_key,
            cleanKey: row.clean_key,
            scanStatus: row.scan_status,
            exifStripped: row.exif_stripped,
            studentReleaseVerified: row.student_release_verified,
          }
        : null,
    };
  });

  async function mediaDownload(request: FastifyRequest) {
    const params = request.params as { assetId: string };
    const asset = await one<Record<string, unknown>>('SELECT * FROM hub_media_assets WHERE id = $1', [params.assetId]);
    if (!asset || asset.deleted_at || asset.scan_status !== 'ready') {
      throw new HubAppError('NOT_FOUND', '媒體尚未通過安全掃描或已撤權', 404);
    }
    const version = await one<Record<string, unknown>>(
      'SELECT * FROM hub_content_versions WHERE id = $1',
      [asset.version_id],
    );
    const resource = version
      ? await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [version.resource_id])
      : null;
    if (!version || !resource) throw new HubAppError('NOT_FOUND', '找不到媒體所屬資源', 404);
    if (
      version.status === 'takedown' ||
      resource.status === 'takedown' ||
      resource.status === 'takedown_pending'
    ) {
      throw new HubAppError('GONE', '此資源已下架，媒體已撤權', 410);
    }
    if (resource.visibility === 'private') {
      let claims: HubClaims | null = null;
      try {
        claims = await requireHubAuth(request, deps.jwtSecret);
      } catch {
        claims = null;
      }
      if (!claims) throw new HubAppError('NOT_FOUND', '找不到媒體', 404);
      const role = await userRole(claims);
      if (claims.sub !== resource.author_id && role !== 'admin' && role !== 'moderator') {
        throw new HubAppError('FORBIDDEN', '僅資源作者或管理員可下載私人媒體', 403);
      }
    }
    return {
      assetId: asset.id,
      cleanKey: asset.clean_key,
      url: `/hub-api/v1/media/${asset.id}/file`,
      assetType: asset.asset_type,
      exifStripped: asset.exif_stripped,
    };
  }
  app.get('/hub-api/v1/media/:assetId/download', async (request) => mediaDownload(request));
  app.get('/hub-api/v1/media/:assetId', async (request) => mediaDownload(request));

  // ---- Bookmarks ----
  app.get('/hub-api/v1/bookmarks', async (request) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const rows = await q<Record<string, unknown>>(
      'SELECT * FROM hub_bookmarks WHERE user_id = $1 ORDER BY created_at DESC',
      [claims.sub],
    );
    return {
      bookmarks: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        resourceId: row.resource_id,
        tagLabel: row.tag_label,
        tagColor: row.tag_color,
        personalNote: row.personal_note,
        lastSeenVersionNum: row.last_seen_version_num,
        createdAt: iso(row.created_at),
      })),
    };
  });

  app.post('/hub-api/v1/bookmarks', async (request, reply) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubBookmarkUpsertSchema.parse(normalizeBody(request.body));
    const resource = await one<Record<string, unknown>>('SELECT id FROM hub_resources WHERE id = $1', [input.resourceId]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到資源', 404);
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_bookmarks (user_id, resource_id, tag_label, tag_color, personal_note, last_seen_version_num)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id, resource_id) DO UPDATE SET
         tag_label = EXCLUDED.tag_label, tag_color = EXCLUDED.tag_color,
         personal_note = EXCLUDED.personal_note, last_seen_version_num = EXCLUDED.last_seen_version_num,
         updated_at = now()
       RETURNING *`,
      [
        claims.sub,
        input.resourceId,
        input.tagLabel,
        input.tagColor,
        input.personalNote,
        input.lastSeenVersionNum ?? null,
      ],
    );
    await q('UPDATE hub_resources SET bookmark_count = (SELECT count(*) FROM hub_bookmarks WHERE resource_id = $1) WHERE id = $1', [
      input.resourceId,
    ]);
    const mappedBookmark = row
      ? {
          id: row.id,
          userId: row.user_id,
          resourceId: row.resource_id,
          tagLabel: row.tag_label,
          tagColor: row.tag_color,
          personalNote: row.personal_note,
          lastSeenVersionNum: row.last_seen_version_num,
          createdAt: iso(row.created_at),
        }
      : null;
    return reply.status(201).send({ ...(mappedBookmark ?? {}), bookmark: mappedBookmark });
  });

  app.patch('/hub-api/v1/bookmarks/:id', async (request) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubBookmarkUpsertSchema.partial().parse(normalizeBody(request.body));
    const existing = await one<Record<string, unknown>>('SELECT * FROM hub_bookmarks WHERE id = $1 AND user_id = $2', [
      params.id,
      claims.sub,
    ]);
    if (!existing) throw new HubAppError('NOT_FOUND', '找不到便利貼', 404);
    const row = await one<Record<string, unknown>>(
      `UPDATE hub_bookmarks SET
         tag_label = COALESCE($2, tag_label),
         tag_color = COALESCE($3, tag_color),
         personal_note = COALESCE($4, personal_note),
         last_seen_version_num = COALESCE($5, last_seen_version_num),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        params.id,
        input.tagLabel ?? null,
        input.tagColor ?? null,
        input.personalNote ?? null,
        input.lastSeenVersionNum ?? null,
      ],
    );
    return {
      bookmark: row
        ? {
            id: row.id,
            resourceId: row.resource_id,
            tagLabel: row.tag_label,
            tagColor: row.tag_color,
            personalNote: row.personal_note,
            lastSeenVersionNum: row.last_seen_version_num,
          }
        : null,
    };
  });

  app.delete('/hub-api/v1/bookmarks/:id', async (request) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const row = await one<{ resource_id: string }>(
      'DELETE FROM hub_bookmarks WHERE id = $1 AND user_id = $2 RETURNING resource_id',
      [params.id, claims.sub],
    );
    if (row) {
      await q('UPDATE hub_resources SET bookmark_count = (SELECT count(*) FROM hub_bookmarks WHERE resource_id = $1) WHERE id = $1', [
        row.resource_id,
      ]);
    }
    return { deleted: true };
  });

  // ---- Collections ----
  async function collectionWithItems(collectionId: string) {
    const collection = await one<Record<string, unknown>>('SELECT * FROM hub_collections WHERE id = $1', [collectionId]);
    if (!collection) throw new HubAppError('NOT_FOUND', '找不到策展清單', 404);
    const items = await q<Record<string, unknown>>(
      `SELECT ci.*, r.title AS resource_title, r.summary AS resource_summary, r.visibility AS resource_visibility
       FROM hub_collection_items ci JOIN hub_resources r ON r.id = ci.resource_id
       WHERE ci.collection_id = $1 ORDER BY ci.sort_order ASC, ci.created_at ASC`,
      [collectionId],
    );
    return {
      collection: {
        id: collection.id,
        ownerId: collection.owner_id,
        title: collection.title,
        description: collection.description,
        visibility: collection.visibility,
        plcName: collection.plc_name,
        countyCode: collection.county_code,
        createdAt: iso(collection.created_at),
      },
      items: items.map((item) => ({
        id: item.id,
        collectionId: item.collection_id,
        resourceId: item.resource_id,
        sortOrder: item.sort_order,
        curatorNote: item.curator_note,
        resourceTitle: item.resource_title,
      })),
    };
  }

  app.get('/hub-api/v1/collections', async (request) => {
    const claims = await optionalHubAuth(request, deps.jwtSecret);
    if (!claims) throw new HubAppError('UNAUTHORIZED', '請先登入 Learn Hub', 401);
    const rows = await q<Record<string, unknown>>(
      'SELECT * FROM hub_collections WHERE owner_id = $1 ORDER BY created_at DESC',
      [claims.sub],
    );
    return {
      collections: rows.map((row) => ({
        id: row.id,
        ownerId: row.owner_id,
        title: row.title,
        description: row.description,
        visibility: row.visibility,
        plcName: row.plc_name,
        countyCode: row.county_code,
        createdAt: iso(row.created_at),
      })),
    };
  });

  app.post('/hub-api/v1/collections', async (request, reply) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubCollectionCreateSchema.parse(normalizeBody(request.body));
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_collections (owner_id, title, description, visibility, plc_name, county_code)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [claims.sub, input.title, input.description, input.visibility, input.plcName ?? null, input.countyCode ?? null],
    );
    const mappedCollection = row
      ? {
          id: row.id,
          ownerId: row.owner_id,
          title: row.title,
          description: row.description,
          visibility: row.visibility,
          plcName: row.plc_name,
          countyCode: row.county_code,
          createdAt: iso(row.created_at),
        }
      : null;
    return reply.status(201).send({ ...(mappedCollection ?? {}), collection: mappedCollection });
  });

  app.get('/hub-api/v1/collections/:id', async (request) => {
    const params = request.params as { id: string };
    const collection = await one<Record<string, unknown>>('SELECT * FROM hub_collections WHERE id = $1', [params.id]);
    if (!collection) throw new HubAppError('NOT_FOUND', '找不到策展清單', 404);
    if (collection.visibility === 'private') {
      const claims = await requireHubAuth(request, deps.jwtSecret);
      if (claims.sub !== collection.owner_id) throw new HubAppError('FORBIDDEN', '此清單為私人', 403);
    }
    return collectionWithItems(params.id);
  });

  app.patch('/hub-api/v1/collections/:id', async (request) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubCollectionUpdateSchema.parse(normalizeBody(request.body));
    const existing = await one<Record<string, unknown>>('SELECT * FROM hub_collections WHERE id = $1', [params.id]);
    if (!existing) throw new HubAppError('NOT_FOUND', '找不到策展清單', 404);
    if (existing.owner_id !== claims.sub) throw new HubAppError('FORBIDDEN', '僅擁有者可修改', 403);
    const row = await one<Record<string, unknown>>(
      `UPDATE hub_collections SET
         title = COALESCE($2, title), description = COALESCE($3, description),
         visibility = COALESCE($4, visibility), plc_name = COALESCE($5, plc_name),
         county_code = COALESCE($6, county_code), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [params.id, input.title ?? null, input.description ?? null, input.visibility ?? null, input.plcName ?? null, input.countyCode ?? null],
    );
    return {
      collection: row
        ? {
            id: row.id,
            title: row.title,
            description: row.description,
            visibility: row.visibility,
            plcName: row.plc_name,
            countyCode: row.county_code,
          }
        : null,
    };
  });

  app.delete('/hub-api/v1/collections/:id', async (request) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const existing = await one<Record<string, unknown>>('SELECT * FROM hub_collections WHERE id = $1', [params.id]);
    if (!existing) throw new HubAppError('NOT_FOUND', '找不到策展清單', 404);
    if (existing.owner_id !== claims.sub) throw new HubAppError('FORBIDDEN', '僅擁有者可刪除', 403);
    await q('DELETE FROM hub_collections WHERE id = $1', [params.id]);
    return { deleted: true };
  });

  app.post('/hub-api/v1/collections/:id/items', async (request, reply) => {
    const params = request.params as { id: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const collection = await one<Record<string, unknown>>('SELECT * FROM hub_collections WHERE id = $1', [params.id]);
    if (!collection) throw new HubAppError('NOT_FOUND', '找不到策展清單', 404);
    if (collection.owner_id !== claims.sub) throw new HubAppError('FORBIDDEN', '僅擁有者可加入項目', 403);
    const input = HubCollectionItemSchema.parse(normalizeBody(request.body));
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_collection_items (collection_id, resource_id, sort_order, curator_note)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (collection_id, resource_id) DO UPDATE SET
         sort_order = EXCLUDED.sort_order, curator_note = EXCLUDED.curator_note
       RETURNING *`,
      [params.id, input.resourceId, input.sortOrder, input.curatorNote],
    );
    return reply.status(201).send({ item: row });
  });

  app.delete('/hub-api/v1/collections/:id/items/:itemId', async (request) => {
    const params = request.params as { id: string; itemId: string };
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const collection = await one<Record<string, unknown>>('SELECT * FROM hub_collections WHERE id = $1', [params.id]);
    if (!collection) throw new HubAppError('NOT_FOUND', '找不到策展清單', 404);
    if (collection.owner_id !== claims.sub) throw new HubAppError('FORBIDDEN', '僅擁有者可移除項目', 403);
    await q('DELETE FROM hub_collection_items WHERE id = $1 AND collection_id = $2', [params.itemId, params.id]);
    return { deleted: true };
  });

  // ---- Evidence report / credits ----
  app.get('/hub-api/v1/creators/me/evidence-report', async (request) => {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const user = await one<Record<string, unknown>>('SELECT * FROM hub_users WHERE id = $1', [claims.sub]);
    if (!user) throw new HubAppError('UNAUTHORIZED', 'Hub 使用者不存在', 401);
    const rows = await q<Record<string, unknown>>(
      `SELECT r.id, r.title, r.subject, r.grade_band, r.license_type, r.created_at,
              v.plc_name, v.co_authors, v.linked_observation_count
       FROM hub_resources r
       LEFT JOIN hub_content_versions v ON v.id = r.latest_version_id
       WHERE r.author_id = $1 AND r.status NOT IN ('takedown','takedown_pending')
       ORDER BY r.created_at DESC`,
      [claims.sub],
    );
    const resources = rows.map((row) => ({
      id: row.id,
      title: row.title,
      subject: row.subject,
      gradeBand: row.grade_band,
      licenseType: row.license_type,
      plcName: row.plc_name,
      coAuthors: row.co_authors,
      linkedObservationCount: row.linked_observation_count ?? 0,
    }));
    const coAuthors = [...new Set(rows.flatMap((row) => (Array.isArray(row.co_authors) ? row.co_authors.map(String) : [])))];
    const plcName = (rows.find((row) => typeof row.plc_name === 'string')?.plc_name as string | undefined) ?? null;
    const linkedObservationCount = rows.reduce((sum, row) => sum + Number(row.linked_observation_count ?? 0), 0);
    const generatedAt = new Date().toISOString();
    const markdown = [
      '# 108 課綱共備與公開授課佐證表',
      '',
      `教師：${String(user.display_name)}`,
      `社群：${plcName ?? '未填'}`,
      `共備成員：${coAuthors.length ? coAuthors.join('、') : '未填'}`,
      `公開觀議課場次：${linkedObservationCount}`,
      '',
      '| 資源 | 學科 | 學段 | 授權 | 公開觀課場次 |',
      '|---|---|---|---|---|',
      ...resources.map(
        (item) =>
          `| ${String(item.title)} | ${String(item.subject ?? '')} | ${String(item.gradeBand ?? '')} | ${String(item.licenseType ?? '')} | ${String(item.linkedObservationCount ?? 0)} |`,
      ),
    ].join('\n');
    return HubEvidenceReportSchema.parse({
      generatedAt,
      teacherName: String(user.display_name),
      plcName,
      coAuthors,
      resources,
      linkedObservationCount,
      totalResources: resources.length,
      markdown,
      filename: `108-curriculum-evidence-${String(user.id).slice(0, 8)}.md`,
    });
  });

  async function creditsFor(claims: HubClaims) {
    const rows = await q<Record<string, unknown>>(
      'SELECT * FROM hub_contributor_credits WHERE user_id = $1 ORDER BY created_at DESC',
      [claims.sub],
    );
    const total = rows.reduce((sum, row) => sum + Number(row.delta ?? 0), 0);
    return {
      total,
      entries: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        delta: row.delta,
        reason: row.reason,
        referenceResourceId: row.reference_resource_id,
        createdAt: iso(row.created_at),
      })),
    };
  }
  app.get('/hub-api/v1/contributor-credits', async (request) =>
    creditsFor(await requireHubAuth(request, deps.jwtSecret)),
  );
  app.get('/hub-api/v1/creators/me/credits', async (request) =>
    creditsFor(await requireHubAuth(request, deps.jwtSecret)),
  );

  // ---- Takedown / counter notice ----
  app.post('/hub-api/v1/takedown-notices', async (request, reply) => {
    const input = HubTakedownNoticeSchema.parse(normalizeBody(request.body));
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [input.resourceId]);
    if (!resource) throw new HubAppError('NOT_FOUND', '找不到被檢舉資源', 404);
    const audit = [{ event: 'notice_received', at: new Date().toISOString(), reporterEmail: input.reporterEmail }];
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_takedown_cases (resource_id, version_id, case_type, reporter_email, reporter_name, claim_detail, status, audit_trail_json)
       VALUES ($1,$2,$3,$4,$5,$6,'open',$7::jsonb) RETURNING *`,
      [
        input.resourceId,
        input.versionId ?? resource.latest_version_id ?? null,
        input.caseType,
        input.reporterEmail,
        input.reporterName,
        input.claimDetail,
        JSON.stringify(audit),
      ],
    );
    const mappedCase = row
      ? {
          id: row.id,
          resourceId: row.resource_id,
          versionId: row.version_id,
          caseType: row.case_type,
          status: row.status,
          createdAt: iso(row.created_at),
        }
      : null;
    return reply.status(201).send({ ...(mappedCase ?? {}), case: mappedCase });
  });

  app.get('/hub-api/v1/admin/takedown-cases', async (request) => {
    await requireAdminOrModerator(request);
    const rows = await q<Record<string, unknown>>('SELECT * FROM hub_takedown_cases ORDER BY created_at DESC');
    return {
      cases: rows.map((row) => ({
        id: row.id,
        resourceId: row.resource_id,
        versionId: row.version_id,
        caseType: row.case_type,
        reporterEmail: row.reporter_email,
        reporterName: row.reporter_name,
        claimDetail: row.claim_detail,
        status: row.status,
        takedownAt: iso(row.takedown_at),
        counterNoticeAt: iso(row.counter_notice_at),
        resolvedAt: iso(row.resolved_at),
        auditTrail: row.audit_trail_json,
        createdAt: iso(row.created_at),
      })),
    };
  });

  async function takeDownCase(request: FastifyRequest, caseId: string) {
    const claims = await requireAdminOrModerator(request);
    const row = await one<Record<string, unknown>>('SELECT * FROM hub_takedown_cases WHERE id = $1', [caseId]);
    if (!row) throw new HubAppError('NOT_FOUND', '找不到治理案件', 404);
    const now = new Date();
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [row.resource_id]);
    const audit = [
      ...(Array.isArray(row.audit_trail_json) ? (row.audit_trail_json as unknown[]) : []),
      { event: 'taken_down', at: now.toISOString(), actorUserId: claims.sub },
    ];
    const updatedCase = await one<Record<string, unknown>>(
      `UPDATE hub_takedown_cases SET status = 'taken_down', takedown_at = $2, resolved_at = $2, audit_trail_json = $3::jsonb
       WHERE id = $1 AND status <> 'taken_down' RETURNING *`,
      [caseId, now, JSON.stringify(audit)],
    );
    if (!updatedCase) {
      throw new HubAppError('CONFLICT', '此案件已取下，不可重複執行', 409);
    }
    await q(
      `UPDATE hub_resources SET status = 'takedown', search_tsv = NULL, updated_at = now() WHERE id = $1`,
      [row.resource_id],
    );
    await q(
      `UPDATE hub_content_versions SET status = 'takedown' WHERE resource_id = $1`,
      [row.resource_id],
    );
    await q(
      `UPDATE hub_media_assets SET deleted_at = COALESCE(deleted_at, now()), scan_status = 'quarantined', clean_key = NULL, updated_at = now()
       WHERE version_id IN (SELECT id FROM hub_content_versions WHERE resource_id = $1)`,
      [row.resource_id],
    );
    let author: Record<string, unknown> | null = null;
    if (resource?.author_id) {
      author = await one<Record<string, unknown>>(
        `UPDATE hub_users SET infringement_strikes = infringement_strikes + 1,
           publishing_suspended = CASE WHEN infringement_strikes + 1 >= 3 THEN true ELSE publishing_suspended END
         WHERE id = $1 RETURNING *`,
        [resource.author_id],
      );
    }
    return {
      case: updatedCase
        ? {
            id: updatedCase.id,
            resourceId: updatedCase.resource_id,
            status: updatedCase.status,
            takedownAt: iso(updatedCase.takedown_at),
            auditTrail: updatedCase.audit_trail_json,
          }
        : null,
      author: author
        ? {
            id: author.id,
            infringementStrikes: author.infringement_strikes,
            publishingSuspended: author.publishing_suspended,
          }
        : null,
    };
  }
  app.post('/hub-api/v1/admin/takedown-cases/:id/take-down', async (request) =>
    takeDownCase(request, (request.params as { id: string }).id),
  );
  app.post('/hub-api/v1/admin/takedown-cases/:id/takedown', async (request) =>
    takeDownCase(request, (request.params as { id: string }).id),
  );

  async function counterNotice(request: FastifyRequest, caseId: string) {
    const claims = await requireHubAuth(request, deps.jwtSecret);
    const input = HubCounterNoticeSchema.parse(normalizeBody(request.body));
    const row = await one<Record<string, unknown>>('SELECT * FROM hub_takedown_cases WHERE id = $1', [caseId]);
    if (!row) throw new HubAppError('NOT_FOUND', '找不到治理案件', 404);
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [row.resource_id]);
    const role = await userRole(claims);
    if (resource?.author_id !== claims.sub && role !== 'admin' && role !== 'moderator') {
      throw new HubAppError('FORBIDDEN', '僅原作者或管理員可提交反通知', 403);
    }
    const now = new Date();
    const audit = [
      ...(Array.isArray(row.audit_trail_json) ? (row.audit_trail_json as unknown[]) : []),
      { event: 'counter_notice', at: now.toISOString(), actorUserId: claims.sub, detail: input.counterDetail },
    ];
    const updated = await one<Record<string, unknown>>(
      `UPDATE hub_takedown_cases SET status = 'counter_noticed', counter_notice_at = $2, audit_trail_json = $3::jsonb
       WHERE id = $1 RETURNING *`,
      [caseId, now, JSON.stringify(audit)],
    );
    return {
      case: updated
        ? {
            id: updated.id,
            resourceId: updated.resource_id,
            status: updated.status,
            counterNoticeAt: iso(updated.counter_notice_at),
            auditTrail: updated.audit_trail_json,
          }
        : null,
    };
  }
  app.post('/hub-api/v1/takedown-cases/:id/counter-notice', async (request) =>
    counterNotice(request, (request.params as { id: string }).id),
  );
  app.post('/hub-api/v1/admin/takedown-cases/:id/counter-notice', async (request) =>
    counterNotice(request, (request.params as { id: string }).id),
  );

  // ---- Partner applications ----
  app.post('/hub-api/v1/partner-applications', async (request, reply) => {
    const input = HubPartnerApplicationSchema.parse(normalizeBody(request.body));
    const row = await one<Record<string, unknown>>(
      `INSERT INTO hub_partner_applications (partner_type, org_name, county_code, contact_name, contact_email, subject_focus)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        input.partnerType,
        input.orgName,
        input.countyCode ?? null,
        input.contactName,
        input.contactEmail,
        input.subjectFocus,
      ],
    );
    const mappedApplication = row
      ? {
          id: row.id,
          partnerType: row.partner_type,
          orgName: row.org_name,
          countyCode: row.county_code,
          contactName: row.contact_name,
          contactEmail: row.contact_email,
          subjectFocus: row.subject_focus,
          status: row.status,
          createdAt: iso(row.created_at),
        }
      : null;
    return reply.status(201).send({ ...(mappedApplication ?? {}), application: mappedApplication });
  });

  app.get('/hub-api/v1/admin/partner-applications', async (request) => {
    await requireAdminOrModerator(request);
    const rows = await q<Record<string, unknown>>('SELECT * FROM hub_partner_applications ORDER BY created_at DESC');
    return {
      applications: rows.map((row) => ({
        id: row.id,
        partnerType: row.partner_type,
        orgName: row.org_name,
        countyCode: row.county_code,
        contactName: row.contact_name,
        contactEmail: row.contact_email,
        subjectFocus: row.subject_focus,
        status: row.status,
        createdAt: iso(row.created_at),
      })),
    };
  });

  // ---- Internal signed bridge endpoints ----
  function verifyBridgeRequest(signature: unknown, payload: unknown): void {
    if (!bridgeSecret) throw new HubAppError('INTERNAL_ERROR', 'Hub 橋接密鑰未設定', 500);
    if (!verifyHmacSignature(bridgeSecret, payload, signature)) {
      throw new HubAppError('UNAUTHORIZED', '橋接簽章驗證失敗', 401);
    }
  }

  app.post('/hub-api/v1/bridge/publish', async (request, reply) => {
    const raw = normalizeBody(request.body) as Record<string, unknown>;
    const signature =
      (request.headers['x-hub-signature'] as string | undefined) ?? (raw.signature as string | undefined);
    const bodyForVerify = { ...raw };
    delete bodyForVerify.signature;
    verifyBridgeRequest(signature, bodyForVerify);
    const snapshot = raw.snapshot ?? {};
    const authorEmail = String(raw.authorEmail ?? raw.email ?? 'bridge@hub.local').toLowerCase();
    const authorDisplayName = String(raw.authorDisplayName ?? raw.displayName ?? '校內教師');
    let author = await one<Record<string, unknown>>('SELECT * FROM hub_users WHERE email = $1', [authorEmail]);
    if (!author) {
      author = await one<Record<string, unknown>>(
        `INSERT INTO hub_users (email, password_hash, display_name, role, linked_school_org_hash, county_code)
         VALUES ($1,$2,$3,'creator',$4,$5) RETURNING *`,
        [
          authorEmail,
          hashPassword(randomUUID()),
          authorDisplayName,
          raw.linkedSchoolOrgHash ?? null,
          raw.countyCode ?? null,
        ],
      );
    }
    if (author?.publishing_suspended === true) {
      throw new HubAppError('FORBIDDEN', '此作者帳號已暫停公開發佈', 403);
    }
    const parsed = HubBridgePublishSchema.partial().parse(raw);
    const embed = validateHubEmbedUrl(parsed.embedUrl);
    if (parsed.embedUrl && !embed.ok) {
      throw new HubAppError('VALIDATION_ERROR', '嵌入網址不在安全白名單內', 400);
    }
    const resourceId = randomUUID();
    const versionId = randomUUID();
    const title = parsed.title ?? '校內公開資源';
    await q(
      `INSERT INTO hub_resources (id, author_id, slug, resource_type, title, summary, subject, grade_band,
        duration_bucket, hardware_tier, trust_tier, ai_provenance, license_type, visibility, commerce_eligible, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ai_draft',$11,$12,'public',false,'active')`,
      [
        resourceId,
        author!.id,
        slugify(title),
        parsed.resourceType ?? 'lesson_pack',
        title,
        parsed.summary ?? '',
        parsed.subject ?? '',
        parsed.gradeBand ?? '',
        parsed.durationBucket ?? '',
        parsed.hardwareTier ?? 'projector_only',
        parsed.aiProvenance ?? 'human',
        parsed.licenseType ?? 'cc_by',
      ],
    );
    await q(
      `INSERT INTO hub_content_versions (id, resource_id, version_num, snapshot_json, embed_provider, embed_url,
        co_authors, plc_name, linked_observation_count, copyright_declaration_json, provenance_signature, published_at, status)
       VALUES ($1,$2,1,$3::jsonb,$4,$5,$6::jsonb,$7,$8,$9::jsonb,$10,now(),'active')`,
      [
        versionId,
        resourceId,
        JSON.stringify(snapshot),
        embed.provider,
        embed.normalizedUrl,
        JSON.stringify(parsed.coAuthors ?? []),
        parsed.plcName ?? null,
        parsed.linkedObservationCount ?? 0,
        JSON.stringify(parsed.copyrightDeclarations ?? {}),
        bridgeSignature(bridgeSecret, snapshot),
      ],
    );
    await q('UPDATE hub_resources SET latest_version_id = $1 WHERE id = $2', [versionId, resourceId]);
    return reply.status(201).send({
      resourceId,
      versionId,
      versionNum: 1,
      provenanceSignature: bridgeSignature(bridgeSecret, snapshot),
    });
  });

  app.get('/hub-api/v1/bridge/versions/:id', async (request) => {
    const params = request.params as { id: string };
    const signature = request.headers['x-hub-signature'];
    verifyBridgeRequest(signature, params.id);
    const version = await one<Record<string, unknown>>('SELECT * FROM hub_content_versions WHERE id = $1', [params.id]);
    if (!version) throw new HubAppError('NOT_FOUND', '找不到版本', 404);
    const resource = await one<Record<string, unknown>>('SELECT * FROM hub_resources WHERE id = $1', [version.resource_id]);
    if (
      version.status === 'takedown' ||
      resource?.status === 'takedown' ||
      resource?.status === 'takedown_pending'
    ) {
      throw new HubAppError('GONE', '此 Hub 版本已依第 90-4 條下架，禁止 Fork', 410);
    }
    const author = resource
      ? await one<Record<string, unknown>>('SELECT id, display_name, email FROM hub_users WHERE id = $1', [resource.author_id])
      : null;
    return {
      version: mapVersion(version),
      resource: resource ? mapResource(resource) : null,
      author: author
        ? { id: author.id, displayName: author.display_name }
        : null,
    };
  });

  app.post('/hub-api/v1/bridge/fork-stats', async (request) => {
    const raw = normalizeBody(request.body) as Record<string, unknown>;
    const signature = request.headers['x-hub-signature'];
    const payload = {
      versionId: raw.versionId,
      linkedSchoolOrgHash: raw.linkedSchoolOrgHash,
      countyCode: raw.countyCode ?? null,
    };
    verifyBridgeRequest(signature, payload);
    const version = await one<Record<string, unknown>>('SELECT * FROM hub_content_versions WHERE id = $1', [raw.versionId]);
    if (!version) throw new HubAppError('NOT_FOUND', '找不到版本', 404);
    const schoolOrgHash = String(raw.linkedSchoolOrgHash ?? '').trim() || 'unknown-school';
    const countyCode =
      typeof raw.countyCode === 'string' && raw.countyCode.trim() ? raw.countyCode.trim() : null;
    await q(
      `INSERT INTO hub_resource_adoptions (resource_id, school_org_hash, county_code)
       VALUES ($1,$2,$3)
       ON CONFLICT (resource_id, school_org_hash) DO NOTHING`,
      [version.resource_id, schoolOrgHash, countyCode],
    );
    const row = await one<Record<string, unknown>>(
      `UPDATE hub_resources SET
         fork_count = fork_count + 1,
         adopted_schools_count = (
           SELECT COUNT(DISTINCT school_org_hash)::int FROM hub_resource_adoptions WHERE resource_id = $1
         ),
         adopted_counties_count = (
           SELECT COUNT(DISTINCT NULLIF(county_code, ''))::int FROM hub_resource_adoptions WHERE resource_id = $1
         ),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [version.resource_id],
    );
    return {
      forkCount: row?.fork_count,
      adoptedSchoolsCount: row?.adopted_schools_count,
      adoptedCountiesCount: row?.adopted_counties_count,
    };
  });

  return app;
}
