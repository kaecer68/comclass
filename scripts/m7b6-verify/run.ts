import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import {
  courseEnrollments,
  createDb,
  users,
  videoCaptions,
  videoDeletionAssets,
  videoRecordings,
  withTenantContext,
} from '@comclass/db';
import { buildApiApp } from '@comclass/api/src/app.js';
import type { EgressClient } from '@comclass/api/src/modules/video/egress.js';
import { signToken } from '@comclass/api/src/modules/auth/jwt.js';
import { createPlaybackToken } from '@comclass/api/src/modules/video/playback-token.js';
import {
  captionKeys,
  contentTypeForSegment,
  playlistDurationSeconds,
} from '@comclass/worker/src/video-ingest.js';
import { processPendingDeletionAssets } from '@comclass/worker/src/video-deletion.js';
import {
  ensureHlsMaster,
  syntheticVtt,
  SYNTHETIC_DURATIONS_MINUTES,
  type HlsMaster,
  type SyntheticDuration,
} from './ffmpeg.js';
import { createDeletionStore, createFsVideoStore } from './store.js';
import { summarize, type Sample } from './stats.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');
const WORK_ROOT = path.join(os.tmpdir(), 'comclass-m7b6-verify');
const DEFAULT_DATABASE_URL =
  process.env.M7B6_DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  'postgres://comclass_app:comclass_app@127.0.0.1:5432/comclass_test';
const JWT_SECRET =
  process.env.M7B6_JWT_SECRET ?? 'm7b6-local-harness-secret-at-least-32-chars!!';

type EndpointKey = 'playbackSession' | 'manifest' | 'firstSegment' | 'captions';
type JsonObject = Record<string, unknown>;

interface CliOptions {
  runId: string;
  samples: number;
  dataDir: string;
  outJson: string;
  outMarkdown: string | null;
}

interface OrgAccount {
  orgId: string;
  userId: string;
  token: string;
}

interface StudentAccount {
  id: string;
  token: string;
}

interface RecordingFixture {
  id: string;
  sessionId: string;
  courseId: string;
  classKey: 'A1' | 'A2';
  minutes: SyntheticDuration;
  durationSeconds: number;
  title: string;
  hlsPrefix: string;
  sizeBytes: number;
  enrolled: StudentAccount;
  nonEnrolled: StudentAccount;
}

interface TimedResult {
  status: number;
  ttfbMs: number;
  totalMs: number;
  bodyText: string;
  bytes: number;
}

interface PlaybackSessionResponse {
  url: string;
  captions: Array<{ language: string; status: string; url: string | null }>;
  expiresAt: string;
}

interface ReceiptAsset {
  objectKey: string;
  kind: string;
  status: string;
  attempts: number;
  lastError: string | null;
  deletedAt: string | null;
}

interface ReceiptResponse {
  recordingId: string;
  status: string;
  withdrawnAt: string | null;
  deletedAt: string | null;
  deletionDueAt: string | null;
  assets: ReceiptAsset[];
}

interface SampleBucket {
  playbackSession: Sample[];
  manifest: Sample[];
  firstSegment: Sample[];
  captions: Sample[];
}

function parseCli(): CliOptions {
  const args = process.argv.slice(2);
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  let runId = `${stamp}-${Math.random().toString(36).slice(2, 7)}`;
  let samples = 10;
  let dataDir = '';
  let outJson = '';
  let outMarkdown: string | null = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--') continue;
    if (arg === '--run-id') runId = args[++i] ?? runId;
    else if (arg === '--samples') samples = Number(args[++i] ?? samples);
    else if (arg === '--data-dir') dataDir = args[++i] ?? '';
    else if (arg === '--out') outJson = args[++i] ?? '';
    else if (arg === '--md') outMarkdown = args[++i] ?? null;
    else if (arg === '--help') {
      console.log('用法：tsx run.ts [--samples 10] [--run-id id] [--data-dir dir] [--out json] [--md md]');
      process.exit(0);
    } else {
      throw new Error(`未知參數：${arg}`);
    }
  }
  if (!Number.isInteger(samples) || samples < 1) throw new Error('--samples 必須是正整數');
  const resolveFromRepo = (value: string) =>
    path.isAbsolute(value) ? value : path.resolve(REPO_ROOT, value);
  const resolvedDataDir = dataDir
    ? resolveFromRepo(dataDir)
    : path.join(WORK_ROOT, 'runs', runId);
  return {
    runId,
    samples,
    dataDir: resolvedDataDir,
    outJson: outJson ? resolveFromRepo(outJson) : path.join(HERE, '.out', `${runId}.json`),
    outMarkdown: outMarkdown ? resolveFromRepo(outMarkdown) : null,
  };
}

function redactDatabaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`;
  } catch {
    return 'invalid-url';
  }
}

async function readJson(response: Response): Promise<JsonObject> {
  const text = await response.text();
  try {
    return JSON.parse(text) as JsonObject;
  } catch {
    throw new Error(`回應不是 JSON（HTTP ${response.status}）：${text.slice(0, 200)}`);
  }
}

function headers(token?: string): Record<string, string> {
  return token ? { authorization: `Bearer ${token}`, 'content-type': 'application/json' } : { 'content-type': 'application/json' };
}

async function expectJson(
  response: Response,
  label: string,
  expected: number | number[],
): Promise<JsonObject> {
  const allowed = Array.isArray(expected) ? expected : [expected];
  const body = await readJson(response);
  if (!allowed.includes(response.status)) {
    throw new Error(`${label} 預期 HTTP ${allowed.join('/')}，實際 ${response.status}：${JSON.stringify(body).slice(0, 400)}`);
  }
  return body;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function timedRequest(url: string, init: RequestInit = {}): Promise<TimedResult> {
  const started = performance.now();
  const response = await fetch(url, init);
  const chunks: Buffer[] = [];
  let firstByteAt: number | null = null;
  let bytes = 0;
  const reader = response.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (firstByteAt === null) firstByteAt = performance.now();
      if (value) {
        bytes += value.byteLength;
        if (bytes <= 2_000_000) chunks.push(Buffer.from(value));
      }
    }
    reader.releaseLock();
  }
  const ended = performance.now();
  return {
    status: response.status,
    ttfbMs: (firstByteAt ?? ended) - started,
    totalMs: ended - started,
    bodyText: Buffer.concat(chunks).toString('utf8'),
    bytes,
  };
}

function sampleOf(result: TimedResult, expected = 200): Sample {
  const ok = result.status === expected;
  return {
    ms: result.ttfbMs,
    status: result.status,
    ok,
    error: ok ? undefined : `HTTP ${result.status}`,
  };
}

function firstSegmentUri(playlist: string): string | null {
  for (const line of playlist.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    return trimmed;
  }
  return null;
}

function emptyBuckets(): Record<SyntheticDuration, SampleBucket> {
  const buckets = {} as Record<SyntheticDuration, SampleBucket>;
  for (const minutes of SYNTHETIC_DURATIONS_MINUTES) {
    buckets[minutes] = {
      playbackSession: [],
      manifest: [],
      firstSegment: [],
      captions: [],
    };
  }
  return buckets;
}


function endpointReport(buckets: Record<SyntheticDuration, SampleBucket>, key: EndpointKey) {
  const byDurationMinutes: Record<string, ReturnType<typeof summarize>> = {};
  const all: Sample[] = [];
  for (const minutes of SYNTHETIC_DURATIONS_MINUTES) {
    const samples = buckets[minutes][key];
    byDurationMinutes[`${minutes}m`] = summarize(samples);
    all.push(...samples);
  }
  return { overall: summarize(all), byDurationMinutes };
}

function pct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)} ms`;
}

function formatRate(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

function markdownTableRow(label: string, summary: ReturnType<typeof summarize>): string {
  return `| ${label} | ${summary.samples} | ${summary.succeeded} | ${summary.failed} | ${formatRate(summary.failureRate)} | ${pct(summary.p50)} | ${pct(summary.p95)} |`;
}

function renderMarkdown(report: Record<string, unknown>): string {
  const playback = report.playback as Record<string, ReturnType<typeof endpointReport>>;
  const captions = report.captions as ReturnType<typeof endpointReport>;
  const isolation = report.isolation as JsonObject;
  const withdrawal = report.withdrawal as JsonObject;
  const dataset = report.dataset as JsonObject;
  const environment = report.environment as JsonObject;
  const lines: string[] = [];
  lines.push('# M7B-6 驗收：校內錄影播放、字幕、隔離與撤回（本地合成）');
  lines.push('');
  lines.push(`- 產生時間：${String(report.generatedAt)}`);
  lines.push(`- Harness：\`${String(report.harness)}\``);
  lines.push(`- Git commit：\`${String(report.gitCommit)}\``);
  lines.push(`- 樣本數：每段每端點 ${String((dataset.samplesPerRecordingPerEndpoint))} 次（另 1 次 warm-up 不計）`);
  lines.push('');
  lines.push('> **這是 local synthetic 量測，不是生產 20 堂實錄，也不是 S3／CDN 實測。** 播放與字幕走本機 Fastify HTTP；儲存是本機檔案系統的 `VideoStore` 測試替身；Egress 是 deterministic fake，只提供 egressId。');
  lines.push('');
  lines.push('## 環境與方法');
  lines.push('');
  lines.push(`- API：${String(environment.api)}`);
  lines.push(`- DB：${String(environment.database)}`);
  lines.push(`- 儲存：${String(environment.storage)}`);
  lines.push(`- HLS：${String((dataset.hls as JsonObject).codec)}，${String((dataset.hls as JsonObject).resolution)}，${String((dataset.hls as JsonObject).framesPerSecond)} fps，${String((dataset.hls as JsonObject).segmentSeconds)} 秒分段；4 個長度母帶複製到 20 個錄影前綴。`);
  lines.push('- 延遲定義：從送出請求到收到回應 body 第一個 chunk（TTFB）。p50/p95 以成功樣本計算，nearest-rank；失敗率另列。');
  lines.push('- 分組：5／15／30／45 分鐘各 5 段，共 20 段。');
  lines.push('');
  lines.push('## 播放 SLO（與字幕分開）');
  lines.push('');
  lines.push('| 端點 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const key of ['playbackSession', 'manifest', 'firstSegment'] as EndpointKey[]) {
    const entry = playback[key];
    if (!entry) continue;
    lines.push(markdownTableRow(
      key === 'playbackSession' ? 'playback-session' : key === 'manifest' ? 'manifest' : '首個 segment',
      entry.overall,
    ));
  }
  lines.push('');
  lines.push('### 播放：依長度分組');
  lines.push('');
  for (const key of ['playbackSession', 'manifest', 'firstSegment'] as EndpointKey[]) {
    lines.push(`**${key === 'playbackSession' ? 'playback-session' : key === 'manifest' ? 'manifest' : '首個 segment'}**`);
    lines.push('');
    lines.push('| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const minutes of SYNTHETIC_DURATIONS_MINUTES) {
      lines.push(markdownTableRow(`${minutes} 分鐘`, playback[key]!.byDurationMinutes[`${minutes}m`] as ReturnType<typeof summarize>));
    }
    lines.push('');
  }
  lines.push('## 字幕 SLO（VTT，獨立統計）');
  lines.push('');
  lines.push('| 端點 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  lines.push(markdownTableRow('字幕 VTT', captions.overall));
  lines.push('');
  lines.push('| 長度 | 樣本 | 成功 | 失敗 | 失敗率 | p50 | p95 |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const minutes of SYNTHETIC_DURATIONS_MINUTES) {
    lines.push(markdownTableRow(`${minutes} 分鐘`, captions.byDurationMinutes[`${minutes}m`] as ReturnType<typeof summarize>));
  }
  lines.push('');
  lines.push('## 跨班／跨機構隔離');
  lines.push('');
  lines.push(`- 非修課學生（另一班）請求 20 段：成功 ${String((isolation.crossClass as JsonObject).successes)} 次，狀態分佈 ${JSON.stringify((isolation.crossClass as JsonObject).statuses)}。`);
  lines.push(`- 另一 org 使用者請求 20 段：成功 ${String((isolation.crossOrg as JsonObject).successes)} 次，狀態分佈 ${JSON.stringify((isolation.crossOrg as JsonObject).statuses)}。`);
  lines.push(`- \`/me/recordings\` 交叉洩漏：${String(isolation.meRecordingsLeaks)} 次。`);
  lines.push(`- 無效 token：${JSON.stringify((isolation.invalidToken as JsonObject).statuses)}；過期 token：${JSON.stringify((isolation.expiredToken as JsonObject).statuses)}；錯綁 videoId token：${JSON.stringify((isolation.wrongVideoToken as JsonObject).statuses)}。`);
  lines.push('');
  lines.push('## 撤回與刪除（spot check 2 段）');
  lines.push('');
  lines.push(`- 撤回後新 playback-session：${JSON.stringify((withdrawal.immediate as JsonObject).playbackSessionStatuses)}`);
  lines.push(`- 撤回後舊 token manifest／segment／字幕：${JSON.stringify((withdrawal.immediate as JsonObject).oldTokenStatuses)}`);
  lines.push(`- 撤回後 delete-receipt：${String((withdrawal.receipt as JsonObject).assetsBefore)} 件資產，全部 pending = ${String((withdrawal.receipt as JsonObject).allPending)}`);
  lines.push(`- 執行真實 worker \`processPendingDeletionAssets\`（${String((withdrawal.worker as JsonObject).runs)} 輪）：deleted ${String((withdrawal.worker as JsonObject).deleted)}、failed ${String((withdrawal.worker as JsonObject).failed)}、skipped ${String((withdrawal.worker as JsonObject).skipped)}。此為測試 DB 全域佇列總數，可能含同 DB 先前 harness 執行殘留；本輪以兩段錄影的 receipt 為準。`);
  lines.push(`- 刪除後 receipt：status=\`${String((withdrawal.receipt as JsonObject).statusAfter)}\`，全部 deleted = ${String((withdrawal.receipt as JsonObject).allDeleted)}，deletedAt 非空 = ${String((withdrawal.receipt as JsonObject).deletedAtPresent)}，completedAt 非空 = ${String((withdrawal.receipt as JsonObject).completedAtPresent)}`);
  lines.push('');
  lines.push('## 限制與不能由此 harness 宣稱的項目');
  lines.push('');
  for (const item of asArray(report.notClaimed)) lines.push(`- ${String(item)}`);
  lines.push('');
  lines.push('## 重跑');
  lines.push('');
  lines.push('```bash');
  lines.push('pnpm install');
  lines.push('pnpm verify:m7b6 -- --samples 10 --out docs/progress/2026-12-11-m7b6-verification.json --md docs/progress/2026-12-11-m7b6-verification.md');
  lines.push('```');
  lines.push('');
  return `${lines.join('\n')}\n`;
}

async function writeAtomic(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  await writeFile(temp, content, 'utf8');
  await import('node:fs/promises').then((fs) => fs.rename(temp, file));
}

async function main() {
  const options = parseCli();
  const objectRoot = path.join(options.dataDir, 'objects');
  const hlsCache = path.join(WORK_ROOT, 'hls-cache');
  const localEgressRoot = path.join(options.dataDir, 'egress-out');
  await mkdir(objectRoot, { recursive: true });
  await mkdir(hlsCache, { recursive: true });
  await mkdir(localEgressRoot, { recursive: true });

  const store = createFsVideoStore(objectRoot);
  const deletionStore = createDeletionStore(store);
  const { db, pool } = createDb(DEFAULT_DATABASE_URL);
  let egressCounter = 0;
  const egress: EgressClient = {
    async startRoomComposite() {
      egressCounter += 1;
      return { egressId: `m7b6-synthetic-egress-${options.runId}-${egressCounter}` };
    },
    async stop() {
      return undefined;
    },
  };
  const app = buildApiApp({
    db,
    jwtSecret: JWT_SECRET,
    videoStore: store,
    egress,
    egressWebhook: null,
    livekit: null,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('無法取得 API 埠');
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const runStamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const register = async (label: string): Promise<OrgAccount> => {
      const response = await fetch(`${base}/api/v1/auth/register`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          orgName: `M7B6 合成驗收 ${label}`,
          orgSlug: `m7b6-${label}-${runStamp}`,
          email: `m7b6-${label}-${runStamp}@example.test`,
          password: 'Password123!',
          displayName: `合成教師 ${label}`,
        }),
      });
      const body = await expectJson(response, `register ${label}`, 201);
      const user = body.user as JsonObject;
      return {
        orgId: asString(user.orgId),
        userId: asString(user.id),
        token: asString(body.token),
      };
    };

    console.log('[m7b6] 建立兩個測試 org…');
    const orgA = await register('a');
    const orgB = await register('b');

    console.log('[m7b6] 建立班級、學生與課程…');
    const studentSeeds = [
      { key: 'a1', email: `m7b6-a1-${runStamp}@example.test`, displayName: '合成甲班生' },
      { key: 'a2', email: `m7b6-a2-${runStamp}@example.test`, displayName: '合成乙班生' },
      { key: 'outsider', email: `m7b6-outsider-${runStamp}@example.test`, displayName: '合成未修課生' },
    ];
    const studentsA = await withTenantContext(
      db,
      { orgId: orgA.orgId, userId: orgA.userId },
      (tx) => tx.insert(users).values(studentSeeds.map((seed) => ({
        orgId: orgA.orgId,
        email: seed.email,
        displayName: seed.displayName,
        role: 'student' as const,
      }))).returning({ id: users.id, email: users.email }),
    );
    const studentB = await withTenantContext(
      db,
      { orgId: orgB.orgId, userId: orgB.userId },
      (tx) => tx.insert(users).values({
        orgId: orgB.orgId,
        email: `m7b6-b-student-${runStamp}@example.test`,
        displayName: '合成他校生',
        role: 'student' as const,
      }).returning({ id: users.id }),
    );
    const findStudent = (email: string) => {
      const row = studentsA.find((student) => student.email === email);
      if (!row) throw new Error(`找不到學生 ${email}`);
      return row.id;
    };
    const studentA1 = await signToken({ sub: findStudent(studentSeeds[0]!.email), orgId: orgA.orgId, role: 'student' }, JWT_SECRET);
    const studentA2 = await signToken({ sub: findStudent(studentSeeds[1]!.email), orgId: orgA.orgId, role: 'student' }, JWT_SECRET);
    const outsider = await signToken({ sub: findStudent(studentSeeds[2]!.email), orgId: orgA.orgId, role: 'student' }, JWT_SECRET);
    const studentBRole = await signToken({ sub: studentB[0]!.id, orgId: orgB.orgId, role: 'student' }, JWT_SECRET);

    const createCourse = async (name: string): Promise<string> => {
      const response = await fetch(`${base}/api/v1/courses`, {
        method: 'POST',
        headers: headers(orgA.token),
        body: JSON.stringify({ name, subject: '物理', gradeBand: '高中', academicTerm: '115上' }),
      });
      const body = await expectJson(response, 'create course', 201);
      return asString(body.id);
    };
    const courseA1 = await createCourse('M7B6 合成甲班');
    const courseA2 = await createCourse('M7B6 合成乙班');
    await withTenantContext(db, { orgId: orgA.orgId, userId: orgA.userId }, (tx) =>
      tx.insert(courseEnrollments).values([
        { orgId: orgA.orgId, courseId: courseA1, userId: findStudent(studentSeeds[0]!.email), courseRole: 'student' as const },
        { orgId: orgA.orgId, courseId: courseA2, userId: findStudent(studentSeeds[1]!.email), courseRole: 'student' as const },
      ]),
    );

    const createLesson = async (title: string): Promise<string> => {
      const response = await fetch(`${base}/api/v1/lessons`, {
        method: 'POST',
        headers: headers(orgA.token),
        body: JSON.stringify({
          title,
          subject: '物理',
          gradeBand: '高中',
          ast: {
            schemaVersion: 1,
            blocks: [{
              id: `0193f000-0000-7000-8000-${String(egressCounter + 100).padStart(12, '0')}`,
              type: 'presentation',
              phase: 'in_class',
              order: 0,
              title: '開場',
              curriculumCodes: [],
              payload: { slides: [{ title: '開始', markdown: '合成內容' }] },
            }],
          },
        }),
      });
      const body = await expectJson(response, 'create lesson', 201);
      return asString(body.id);
    };
    const lessonA1 = await createLesson('M7B6 合成課甲');
    const lessonA2 = await createLesson('M7B6 合成課乙');

    const policyResponse = await fetch(`${base}/api/v1/admin/video-policy`, {
      method: 'PATCH',
      headers: headers(orgA.token),
      body: JSON.stringify({ recordingDefault: 'on', recordingRetentionDays: 30 }),
    });
    await expectJson(policyResponse, 'video policy', 200);

    const createSession = async (lessonId: string, courseId: string): Promise<string> => {
      const response = await fetch(`${base}/api/v1/sessions`, {
        method: 'POST',
        headers: headers(orgA.token),
        body: JSON.stringify({ lessonId, courseId, startMode: 'live' }),
      });
      const body = await expectJson(response, 'create session', 201);
      return asString(body.sessionId);
    };

    console.log('[m7b6] 產生 4 個長度母帶（ffmpeg）…');
    const masters = {} as Record<SyntheticDuration, HlsMaster>;
    for (const minutes of SYNTHETIC_DURATIONS_MINUTES) {
      process.stdout.write(`[m7b6]   ${minutes} 分鐘母帶…`);
      masters[minutes] = await ensureHlsMaster(hlsCache, minutes);
      console.log(`完成（${masters[minutes].relativeFiles.length} 檔，${(masters[minutes].sizeBytes / 1024 / 1024).toFixed(2)} MiB）`);
    }

    // 每班 10 段，合計每個長度 5 段。
    const schedule: Array<{ classKey: 'A1' | 'A2'; minutes: SyntheticDuration }> = [
      ...([5, 15, 30, 45, 5, 15, 30, 45, 5, 15] as SyntheticDuration[]).map((minutes) => ({ classKey: 'A1' as const, minutes })),
      ...([30, 45, 5, 15, 30, 45, 5, 15, 30, 45] as SyntheticDuration[]).map((minutes) => ({ classKey: 'A2' as const, minutes })),
    ];

    const fixtures: RecordingFixture[] = [];
    for (let index = 0; index < schedule.length; index += 1) {
      const entry = schedule[index];
      if (!entry) continue;
      const isA1 = entry.classKey === 'A1';
      const sessionId = await createSession(isA1 ? lessonA1 : lessonA2, isA1 ? courseA1 : courseA2);
      const title = `[synthetic] ${entry.classKey} ${entry.minutes} 分鐘 #${index + 1}`;
      const startResponse = await fetch(`${base}/api/v1/sessions/${sessionId}/recordings`, {
        method: 'POST',
        headers: headers(orgA.token),
        body: JSON.stringify({ title }),
      });
      const recording = await expectJson(startResponse, 'start recording', 201);
      const recordingId = asString(recording.id);
      const stopResponse = await fetch(`${base}/api/v1/videos/${recordingId}/stop`, {
        method: 'POST',
        headers: headers(orgA.token),
        body: JSON.stringify({}),
      });
      await expectJson(stopResponse, 'stop recording', 200);
      const master = masters[entry.minutes];
      const row = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
        tx.select({ hlsPrefix: videoRecordings.hlsPrefix }).from(videoRecordings).where(eq(videoRecordings.id, recordingId)),
      );
      const hlsPrefix = row[0]?.hlsPrefix;
      if (!hlsPrefix) throw new Error(`找不到 hlsPrefix：${recordingId}`);
      for (const relative of master.relativeFiles) {
        await store.putObject({
          key: `${hlsPrefix}${relative}`,
          body: await readFile(path.join(master.directory, relative)),
          contentType: contentTypeForSegment(relative),
        });
      }
      const durationSeconds = playlistDurationSeconds(master.playlist);
      const vttKey = captionKeys(orgA.orgId, recordingId, 'zh-TW').vttKey;
      await store.putObject({
        key: vttKey,
        body: Buffer.from(syntheticVtt(durationSeconds), 'utf8'),
        contentType: 'text/vtt; charset=utf-8',
      });
      await withTenantContext(db, { orgId: orgA.orgId, userId: null }, async (tx) => {
        await tx.update(videoRecordings).set({
          status: 'ready',
          readyAt: new Date(),
          durationSeconds,
          sizeBytes: master.sizeBytes,
          captionsStatus: 'ready',
          error: null,
          updatedAt: new Date(),
        }).where(eq(videoRecordings.id, recordingId));
        await tx.insert(videoCaptions).values({
          orgId: orgA.orgId,
          recordingId,
          language: 'zh-TW',
          status: 'ready',
          vttKey,
        });
      });
      const enrolledId = isA1 ? findStudent(studentSeeds[0]!.email) : findStudent(studentSeeds[1]!.email);
      const nonEnrolledId = isA1 ? findStudent(studentSeeds[1]!.email) : findStudent(studentSeeds[0]!.email);
      const enrolledToken = isA1 ? studentA1 : studentA2;
      const nonEnrolledToken = isA1 ? studentA2 : studentA1;
      fixtures.push({
        id: recordingId,
        sessionId,
        courseId: isA1 ? courseA1 : courseA2,
        classKey: entry.classKey,
        minutes: entry.minutes,
        durationSeconds,
        title,
        hlsPrefix,
        sizeBytes: master.sizeBytes,
        enrolled: { id: enrolledId, token: enrolledToken },
        nonEnrolled: { id: nonEnrolledId, token: nonEnrolledToken },
      });
      if ((index + 1) % 5 === 0) console.log(`[m7b6]   已建立 ${index + 1}/20 段`);
    }

    console.log('[m7b6] 開始量測（warm-up 不計入統計）…');
    const buckets = emptyBuckets();
    const failures: Array<{ recordingId: string; endpoint: EndpointKey; status: number }> = [];
    const playbackSession = async (videoId: string, token: string): Promise<PlaybackSessionResponse> => {
      const response = await fetch(`${base}/api/v1/videos/${videoId}/playback-session`, {
        method: 'POST',
        headers: headers(token),
        body: JSON.stringify({}),
      });
      return (await expectJson(response, 'playback-session', 200)) as unknown as PlaybackSessionResponse;
    };

    for (const fixture of fixtures) {
      const warmup = await playbackSession(fixture.id, fixture.enrolled.token);
      const warmupManifestUrl = new URL(warmup.url, base).href;
      const warmupManifest = await timedRequest(warmupManifestUrl);
      const warmupSegmentUri = firstSegmentUri(warmupManifest.bodyText);
      if (!warmupSegmentUri) throw new Error(`warm-up manifest 沒有 segment：${fixture.id}`);
      await timedRequest(new URL(warmupSegmentUri, warmupManifestUrl).href);
      const warmupCaption = warmup.captions[0]?.url;
      if (!warmupCaption) throw new Error(`warm-up 沒有字幕：${fixture.id}`);
      await timedRequest(new URL(warmupCaption, base).href);

      for (let sampleIndex = 0; sampleIndex < options.samples; sampleIndex += 1) {
        const playback = await timedRequest(`${base}/api/v1/videos/${fixture.id}/playback-session`, {
          method: 'POST',
          headers: headers(fixture.enrolled.token),
          body: JSON.stringify({}),
        });
        buckets[fixture.minutes].playbackSession.push(sampleOf(playback));
        if (playback.status !== 200) {
          failures.push({ recordingId: fixture.id, endpoint: 'playbackSession', status: playback.status });
          continue;
        }
        const session = JSON.parse(playback.bodyText) as PlaybackSessionResponse;
        const manifestUrl = new URL(session.url, base).href;
        const manifest = await timedRequest(manifestUrl);
        buckets[fixture.minutes].manifest.push(sampleOf(manifest));
        if (manifest.status !== 200) {
          failures.push({ recordingId: fixture.id, endpoint: 'manifest', status: manifest.status });
          continue;
        }
        const segmentUri = firstSegmentUri(manifest.bodyText);
        if (!segmentUri) {
          failures.push({ recordingId: fixture.id, endpoint: 'firstSegment', status: -1 });
          continue;
        }
        const segment = await timedRequest(new URL(segmentUri, manifestUrl).href);
        buckets[fixture.minutes].firstSegment.push(sampleOf(segment));
        if (segment.status !== 200) {
          failures.push({ recordingId: fixture.id, endpoint: 'firstSegment', status: segment.status });
        }
        const captionUrl = session.captions[0]?.url;
        if (!captionUrl) {
          buckets[fixture.minutes].captions.push({ ms: 0, status: null, ok: false, error: 'no-caption-url' });
          failures.push({ recordingId: fixture.id, endpoint: 'captions', status: -1 });
          continue;
        }
        const caption = await timedRequest(new URL(captionUrl, base).href);
        buckets[fixture.minutes].captions.push(sampleOf(caption));
        if (caption.status !== 200) {
          failures.push({ recordingId: fixture.id, endpoint: 'captions', status: caption.status });
        }
      }
    }

    console.log('[m7b6] 跨班／跨機構檢查…');
    const attempt = async (videoId: string, token: string): Promise<{ status: number }> => {
      const response = await fetch(`${base}/api/v1/videos/${videoId}/playback-session`, {
        method: 'POST',
        headers: headers(token),
        body: JSON.stringify({}),
      });
      await response.text();
      return { status: response.status };
    };
    const statusCount = (statuses: number[]) => {
      const counts: Record<string, number> = {};
      for (const status of statuses) counts[String(status)] = (counts[String(status)] ?? 0) + 1;
      return counts;
    };
    const crossClassStatuses: number[] = [];
    const crossOrgStatuses: number[] = [];
    const outsiderStatuses: number[] = [];
    for (const fixture of fixtures) {
      crossClassStatuses.push((await attempt(fixture.id, fixture.nonEnrolled.token)).status);
      crossOrgStatuses.push((await attempt(fixture.id, studentBRole)).status);
      outsiderStatuses.push((await attempt(fixture.id, outsider)).status);
    }
    const meRecordings = async (token: string): Promise<string[]> => {
      const response = await fetch(`${base}/api/v1/me/recordings`, { headers: headers(token) });
      const body = await expectJson(response, 'me recordings', 200);
      return asArray(body.recordings).map((item) => asString((item as JsonObject).id));
    };
    const a1Ids = new Set(fixtures.filter((fixture) => fixture.classKey === 'A1').map((fixture) => fixture.id));
    const a2Ids = new Set(fixtures.filter((fixture) => fixture.classKey === 'A2').map((fixture) => fixture.id));
    const a2Visible = await meRecordings(studentA2);
    const a1Visible = await meRecordings(studentA1);
    const bVisible = await meRecordings(studentBRole);
    const meRecordingsLeaks =
      a2Visible.filter((id) => a1Ids.has(id)).length +
      a1Visible.filter((id) => a2Ids.has(id)).length +
      bVisible.filter((id) => a1Ids.has(id) || a2Ids.has(id)).length;

    const invalidTokenResponse = await fetch(`${base}/api/v1/videos/${fixtures[0]!.id}/hls/index.m3u8?token=invalid`);
    const invalidTokenStatus = invalidTokenResponse.status;
    await invalidTokenResponse.text();
    const expired = createPlaybackToken(
      { videoId: fixtures[0]!.id, orgId: orgA.orgId, userId: fixtures[0]!.enrolled.id, exp: Date.now() - 1000 },
      JWT_SECRET,
    );
    const expiredTokenResponse = await fetch(`${base}/api/v1/videos/${fixtures[0]!.id}/hls/index.m3u8?token=${encodeURIComponent(expired)}`);
    const expiredTokenStatus = expiredTokenResponse.status;
    await expiredTokenResponse.text();
    const wrongVideo = createPlaybackToken(
      { videoId: fixtures[1]!.id, orgId: orgA.orgId, userId: fixtures[0]!.enrolled.id, exp: Date.now() + 60_000 },
      JWT_SECRET,
    );
    const wrongVideoResponse = await fetch(`${base}/api/v1/videos/${fixtures[0]!.id}/hls/index.m3u8?token=${encodeURIComponent(wrongVideo)}`);
    const wrongVideoStatus = wrongVideoResponse.status;
    await wrongVideoResponse.text();

    console.log('[m7b6] 撤回 spot check…');
    const withdrawalFixtures = [fixtures[0]!, fixtures[fixtures.length - 1]!];
    const withdrawalRows: Array<JsonObject> = [];
    const preTokens: Array<{ fixture: RecordingFixture; manifestUrl: string; segmentUrl: string; captionUrl: string; token: string }> = [];
    for (const fixture of withdrawalFixtures) {
      const playback = await playbackSession(fixture.id, fixture.enrolled.token);
      const manifestUrl = new URL(playback.url, base).href;
      const manifestResult = await timedRequest(manifestUrl);
      const segmentUri = firstSegmentUri(manifestResult.bodyText);
      if (!segmentUri) throw new Error(`撤回前 manifest 沒有 segment：${fixture.id}`);
      const captionUrl = playback.captions[0]?.url;
      if (!captionUrl) throw new Error(`撤回前沒有字幕：${fixture.id}`);
      preTokens.push({
        fixture,
        manifestUrl,
        segmentUrl: new URL(segmentUri, manifestUrl).href,
        captionUrl: new URL(captionUrl, base).href,
        token: new URL(manifestUrl).searchParams.get('token') ?? '',
      });
      const withdrawResponse = await fetch(`${base}/api/v1/videos/${fixture.id}/withdraw`, {
        method: 'POST',
        headers: headers(orgA.token),
        body: JSON.stringify({}),
      });
      const withdrawn = await expectJson(withdrawResponse, 'withdraw', 200);
      const started = performance.now();
      const newPlayback = await fetch(`${base}/api/v1/videos/${fixture.id}/playback-session`, {
        method: 'POST',
        headers: headers(fixture.enrolled.token),
        body: JSON.stringify({}),
      });
      await newPlayback.text();
      const oldManifest = await fetch(manifestUrl);
      await oldManifest.text();
      const oldSegment = await fetch(preTokens[preTokens.length - 1]!.segmentUrl);
      await oldSegment.text();
      const oldCaption = await fetch(preTokens[preTokens.length - 1]!.captionUrl);
      await oldCaption.text();
      const elapsedMs = performance.now() - started;
      const receiptResponse = await fetch(`${base}/api/v1/videos/${fixture.id}/delete-receipt`, { headers: headers(orgA.token) });
      const receipt = (await expectJson(receiptResponse, 'delete-receipt', 200)) as unknown as ReceiptResponse;
      withdrawalRows.push({
        recordingId: fixture.id,
        title: fixture.title,
        withdrawStatus: withdrawn.status,
        newPlaybackSessionStatus: newPlayback.status,
        oldManifestStatus: oldManifest.status,
        oldSegmentStatus: oldSegment.status,
        oldCaptionStatus: oldCaption.status,
        elapsedTo404Ms: elapsedMs,
        receipt,
      });
    }
    let workerResult = { deleted: 0, failed: 0, skipped: 0 };
    let workerRuns = 0;
    // 真實 worker 每輪最多撈 100 件；45 分鐘錄影可能超過，因此反覆跑到清空為止。
    for (let runIndex = 0; runIndex < 20; runIndex += 1) {
      const result = await processPendingDeletionAssets({
        db,
        store: deletionStore,
        localRootDir: localEgressRoot,
        sttEnabled: false,
      });
      workerRuns += 1;
      workerResult = {
        deleted: workerResult.deleted + result.deleted,
        failed: workerResult.failed + result.failed,
        skipped: workerResult.skipped + result.skipped,
      };
      if (result.deleted === 0 && result.failed === 0) break;
    }
    const receiptsAfter: ReceiptResponse[] = [];
    for (const fixture of withdrawalFixtures) {
      const response = await fetch(`${base}/api/v1/videos/${fixture.id}/delete-receipt`, { headers: headers(orgA.token) });
      receiptsAfter.push((await expectJson(response, 'delete-receipt after worker', 200)) as unknown as ReceiptResponse);
    }
    const dbRows = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
      tx.select({
        id: videoRecordings.id,
        status: videoRecordings.status,
        receipt: videoRecordings.deleteReceiptJson,
        localCleanedAt: videoRecordings.localCleanedAt,
      }).from(videoRecordings).where(eq(videoRecordings.id, withdrawalFixtures[0]!.id)),
    );
    const remainingAssets = await withTenantContext(db, { orgId: orgA.orgId, userId: null }, (tx) =>
      tx.select({ id: videoDeletionAssets.id, status: videoDeletionAssets.status }).from(videoDeletionAssets).where(eq(videoDeletionAssets.recordingId, withdrawalFixtures[0]!.id)),
    );

    const immediate = {
      playbackSessionStatuses: statusCount(
        withdrawalRows.map((row) => Number(row.newPlaybackSessionStatus)),
      ),
      oldTokenStatuses: {
        manifest: statusCount(withdrawalRows.map((row) => Number(row.oldManifestStatus))),
        segment: statusCount(withdrawalRows.map((row) => Number(row.oldSegmentStatus))),
        captions: statusCount(withdrawalRows.map((row) => Number(row.oldCaptionStatus))),
      },
    };
    const receiptsBefore = withdrawalRows.map((row) => row.receipt as ReceiptResponse);
    const receiptSummary = {
      assetsBefore: receiptsBefore.reduce((total, receipt) => total + receipt.assets.length, 0),
      allPending: receiptsBefore.every((receipt) => receipt.assets.every((asset) => asset.status === 'pending')),
      statusAfter: receiptsAfter[0]?.status ?? null,
      allDeleted: receiptsAfter.every((receipt) => receipt.assets.every((asset) => asset.status === 'deleted')),
      deletedAtPresent: receiptsAfter.every((receipt) => receipt.deletedAt !== null),
      completedAtPresent: Boolean(
        (dbRows[0]?.receipt as JsonObject | null)?.completedAt,
      ),
    };
    const report = {
      harness: 'scripts/m7b6-verify/run.ts',
      generatedAt: new Date().toISOString(),
      gitCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim(),
      runId: options.runId,
      environment: {
        api: 'buildApiApp() → Fastify listen 127.0.0.1，真實 HTTP 請求',
        database: redactDatabaseUrl(DEFAULT_DATABASE_URL),
        storage: 'local filesystem VideoStore adapter（非 S3/CDN）',
        egress: 'deterministic fake，只回傳 egressId；未連 LiveKit',
        synthetic: true,
      },
      dataset: {
        recordings: fixtures.length,
        samplesPerRecordingPerEndpoint: options.samples,
        warmupPerRecordingPerEndpoint: 1,
        durationMixMinutes: { '5': 5, '15': 5, '30': 5, '45': 5 },
        titlesPrefix: '[synthetic]',
        hls: {
          codec: 'H.264 + AAC（ffmpeg testsrc2 + sine）',
          resolution: '160x90',
          framesPerSecond: 2,
          segmentSeconds: 30,
          masters: 4,
          copiedToRecordingPrefixes: fixtures.length,
        },
        captions: '合成 VTT，每 60 秒一句，內容含 [synthetic]',
        recordingsDetail: fixtures.map((fixture) => ({
          id: fixture.id,
          classKey: fixture.classKey,
          minutes: fixture.minutes,
          durationSeconds: fixture.durationSeconds,
          hlsPrefix: fixture.hlsPrefix,
        })),
      },
      playback: {
        playbackSession: endpointReport(buckets, 'playbackSession'),
        manifest: endpointReport(buckets, 'manifest'),
        firstSegment: endpointReport(buckets, 'firstSegment'),
      },
      captions: endpointReport(buckets, 'captions'),
      isolation: {
        crossClass: { attempts: crossClassStatuses.length, successes: crossClassStatuses.filter((status) => status >= 200 && status < 300).length, statuses: statusCount(crossClassStatuses) },
        crossOrg: { attempts: crossOrgStatuses.length, successes: crossOrgStatuses.filter((status) => status >= 200 && status < 300).length, statuses: statusCount(crossOrgStatuses) },
        sameOrgOutsider: { attempts: outsiderStatuses.length, successes: outsiderStatuses.filter((status) => status >= 200 && status < 300).length, statuses: statusCount(outsiderStatuses) },
        meRecordingsLeaks,
        invalidToken: { statuses: statusCount([invalidTokenStatus]) },
        expiredToken: { statuses: statusCount([expiredTokenStatus]) },
        wrongVideoToken: { statuses: statusCount([wrongVideoStatus]) },
      },
      withdrawal: {
        fixtures: withdrawalRows,
        workerTotalsScope: '全域佇列總數，可能含同測試 DB 先前 harness 執行的殘留；以 fixtures 的 receipt 為準',
        immediate,
        receipt: receiptSummary,
        worker: { ...workerResult, runs: workerRuns },
        receiptsAfter: receiptsAfter.map((receipt) => ({
          recordingId: receipt.recordingId,
          status: receipt.status,
          deletedAt: receipt.deletedAt,
          allDeleted: receipt.assets.every((asset) => asset.status === 'deleted'),
          assets: receipt.assets.length,
        })),
        dbAfter: {
          status: dbRows[0]?.status ?? null,
          localCleanedAt: dbRows[0]?.localCleanedAt?.toISOString() ?? null,
          receiptCompletedAt:
            (dbRows[0]?.receipt as JsonObject | null)?.completedAt ?? null,
          remainingDeletionAssetRows: remainingAssets.length,
          remainingDeletedStatuses: remainingAssets.map((row) => row.status),
        },
        storeKeysRemaining: (await store.listKeys(withdrawalFixtures[0]!.hlsPrefix)).length,
        captionObjectRemaining: await store.getObject(captionKeys(orgA.orgId, withdrawalFixtures[0]!.id, 'zh-TW').vttKey),
        failures,
      },
      failures,
      limitations: [
        '本 harness 使用本機 Postgres 測試 DB、本機檔案系統 VideoStore 與 fake Egress；不是生產 S3/Garage/CDN 或 LiveKit 實測。',
        '20 段全部是 ffmpeg 合成畫面與合成 VTT，不是 20 堂真實課堂錄影。',
        '播放延遲量測在同一台 Mac、同一 process 的 API 上，沒有 CDN 邊緣、跨區網路或真實瀏覽器 hls.js 解碼成本。',
        '跨班／跨機構只驗 API 授權與 token 簽發閘門；未驗 CDN 快取外洩或已洩漏 token 的例外處置。',
        '未涵蓋 Hub、公開觀課、observer 同意、單一學生中途踢出（本輪明確排除）。',
        '撤回 spot check 只抽 2 段；不是全量撤回 SLA 統計。',
      ],
      notClaimed: [
        '不得宣稱「生產環境 20 堂實錄通過」。',
        '不得宣稱 CDN／S3 儲存延遲或成本已驗證。',
        '不得宣稱 Hub／公開觀課／observer 同意流程已完成。',
        '不得宣稱單一學生中途踢出、即時撤權在媒體層生效。',
        '不得宣稱全量撤回 SLA 或 24 小時刪除 SLA 已統計。',
      ],
    };

    const markdown = renderMarkdown(report as unknown as Record<string, unknown>);
    await writeAtomic(options.outJson, `${JSON.stringify(report, null, 2)}\n`);
    if (options.outMarkdown) await writeAtomic(options.outMarkdown, markdown);
    console.log(`[m7b6] JSON 已寫入 ${options.outJson}`);
    if (options.outMarkdown) console.log(`[m7b6] Markdown 已寫入 ${options.outMarkdown}`);
    const summary = {
      samplesPerEndpoint: report.playback.playbackSession.overall.samples,
      playback: {
        playbackSession: { p50: report.playback.playbackSession.overall.p50, p95: report.playback.playbackSession.overall.p95, failureRate: report.playback.playbackSession.overall.failureRate },
        manifest: { p50: report.playback.manifest.overall.p50, p95: report.playback.manifest.overall.p95, failureRate: report.playback.manifest.overall.failureRate },
        firstSegment: { p50: report.playback.firstSegment.overall.p50, p95: report.playback.firstSegment.overall.p95, failureRate: report.playback.firstSegment.overall.failureRate },
      },
      captions: { p50: report.captions.overall.p50, p95: report.captions.overall.p95, failureRate: report.captions.overall.failureRate },
      isolation: {
        crossClassSuccesses: report.isolation.crossClass.successes,
        crossOrgSuccesses: report.isolation.crossOrg.successes,
        sameOrgOutsiderSuccesses: report.isolation.sameOrgOutsider.successes,
        meRecordingsLeaks: report.isolation.meRecordingsLeaks,
      },
      withdrawal: report.withdrawal.receiptsAfter,
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await app.close();
    await pool.end();
  }
}

await main();
