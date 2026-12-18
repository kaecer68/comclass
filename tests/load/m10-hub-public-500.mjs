#!/usr/bin/env node
/**
 * M10-A Learn Hub 公開高併發壓測（本機隔離環境）。
 * 500 個並發虛擬使用者混合讀取：探索列表、年級／科目篩選、全文搜尋、資源詳情。
 */
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Client as PgClient } from 'pg';
import http from 'node:http';
import https from 'node:https';

const HUB_BASE_URL = process.env.HUB_BASE_URL || 'http://127.0.0.1:18080';
const HUB_DATABASE_URL =
  process.env.HUB_DATABASE_URL ||
  'postgres://comclass_hub_app:comclass_hub_app@127.0.0.1:55432/comclass_hub_test';
const REPORT_PATH = process.env.REPORT_PATH || 'docs/progress/m10a-hub-500-report.json';
const VIRTUAL_USERS = Number(process.env.VIRTUAL_USERS || 500);
const DURATION_MS = Number(process.env.DURATION_MS || 15_000);
const WARMUP_MS = Number(process.env.WARMUP_MS || 2_000);
const WARMUP_USERS = Number(process.env.WARMUP_USERS || 100);
const RAMP_UP_MS = Number(process.env.RAMP_UP_MS || 2_000);
const P95_BUDGET_MS = Number(process.env.P95_BUDGET_MS || 300);
const ERROR_RATE_BUDGET = Number(process.env.ERROR_RATE_BUDGET || 0.001);
const SEARCH_QUERY = process.env.SEARCH_QUERY || '牛頓';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

function summary(values) {
  if (values.length === 0) return { count: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0, meanMs: 0 };
  const total = values.reduce((sum, value) => sum + value, 0);
  return {
    count: values.length,
    p50Ms: Number(percentile(values, 0.5).toFixed(2)),
    p95Ms: Number(percentile(values, 0.95).toFixed(2)),
    p99Ms: Number(percentile(values, 0.99).toFixed(2)),
    maxMs: Number(Math.max(...values).toFixed(2)),
    meanMs: Number((total / values.length).toFixed(2)),
  };
}

const baseUrl = new URL(HUB_BASE_URL);
const transport = baseUrl.protocol === 'https:' ? https : http;
const requestAgent = new transport.Agent({
  keepAlive: true,
  maxSockets: Math.max(100, VIRTUAL_USERS + 100),
  maxFreeSockets: Math.max(50, VIRTUAL_USERS),
});
const basePath = baseUrl.pathname.replace(/\/$/, '');

function fetchJson(path, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    const started = performance.now();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const request = transport.request(
      {
        protocol: baseUrl.protocol,
        hostname: baseUrl.hostname,
        port: baseUrl.port || undefined,
        path: `${basePath}${path}`,
        method: 'GET',
        agent: requestAgent,
        headers: { accept: 'application/json' },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const latencyMs = performance.now() - started;
          let body = null;
          let parseError;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch (error) {
            parseError = String(error);
          }
          finish({
            ok: (response.statusCode ?? 0) >= 200 && (response.statusCode ?? 0) < 300 && !parseError,
            status: response.statusCode ?? 0,
            latencyMs,
            body,
            ...(parseError ? { error: parseError } : {}),
          });
        });
      },
    );
    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error('request timeout'));
    });
    request.on('error', (error) => {
      finish({
        ok: false,
        status: 0,
        latencyMs: performance.now() - started,
        body: null,
        error: String(error),
      });
    });
    request.end();
  });
}

function collectPlanNodes(plan, nodes = []) {
  if (!plan || typeof plan !== 'object') return nodes;
  nodes.push(plan);
  for (const child of plan.Plans ?? []) collectPlanNodes(child, nodes);
  return nodes;
}

function planSummary(planJson) {
  const root = Array.isArray(planJson) ? planJson[0] : planJson;
  const nodes = collectPlanNodes(root?.Plan);
  const indexNames = nodes.map((node) => node['Index Name']).filter(Boolean);
  return {
    executionTimeMs: Number(root?.['Execution Time'] ?? 0),
    nodeTypes: [...new Set(nodes.map((node) => node['Node Type']).filter(Boolean))],
    indexNames: [...new Set(indexNames)],
    usesGinIndex: indexNames.some((name) => String(name).includes('search_tsv_gin')),
    rows: root?.Plan?.['Actual Rows'] ?? null,
  };
}

async function explainPlan(db, label, sql, params, { forceIndex = false } = {}) {
  await db.query('BEGIN');
  try {
    if (forceIndex) await db.query('SET LOCAL enable_seqscan = off');
    const result = await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, params);
    const plan = result.rows[0]?.['QUERY PLAN'];
    return { label, forcedSeqscanOff: forceIndex, ...planSummary(plan) };
  } finally {
    await db.query('ROLLBACK').catch(() => undefined);
  }
}

async function main() {
  const startedAt = new Date();
  const startedPerf = performance.now();
  const report = {
    test: 'm10-hub-public-500',
    startedAt: startedAt.toISOString(),
    environment: {
      hubBaseUrl: HUB_BASE_URL,
      nodeVersion: process.version,
      databaseHost: (() => {
        try {
          const url = new URL(HUB_DATABASE_URL);
          return `${url.hostname}:${url.port || '5432'}/${url.pathname.replace('/', '')}`;
        } catch {
          return 'unknown';
        }
      })(),
    },
    thresholds: {
      virtualUsers: VIRTUAL_USERS,
      durationMs: DURATION_MS,
      p95BudgetMs: P95_BUDGET_MS,
      errorRateBudget: ERROR_RATE_BUDGET,
      server5xxBudget: 0,
    },
    load: {},
    pool: {},
    queryPlans: {},
    passed: false,
  };
  const db = new PgClient({ connectionString: HUB_DATABASE_URL });
  let fatalError = null;
  let monitorTimer = null;
  let monitorActive = false;

  try {
    await db.connect();
    const versionRow = await db.query('SELECT version() AS version');
    report.environment.postgresVersion = versionRow.rows[0]?.version ?? 'unknown';
    const dataset = await db.query(`
      SELECT
        (SELECT count(*)::int FROM hub_resources WHERE visibility = 'public' AND status NOT IN ('takedown','takedown_pending')) AS resources,
        (SELECT count(*)::int FROM hub_content_versions) AS versions,
        (SELECT count(*)::int FROM hub_video_checkpoints) AS checkpoints
    `);
    report.environment.dataset = dataset.rows[0];
    if (!dataset.rows[0] || dataset.rows[0].resources === 0) {
      throw new Error('Hub 公開資源為 0，請先載入台灣 K12 seed 或壓測資料集');
    }

    const initial = await fetchJson('/hub-api/v1/resources?limit=100');
    if (!initial.ok || !Array.isArray(initial.body?.items) || initial.body.items.length === 0) {
      throw new Error(`Hub 探索列表無法取得資源：status=${initial.status}`);
    }
    const resources = initial.body.items;
    const resourceIds = resources.map((item) => item.id);
    const gradeBands = [...new Set(resources.map((item) => item.gradeBand).filter(Boolean))];
    const subjects = [...new Set(resources.map((item) => item.subject).filter(Boolean))];
    report.environment.dataset.sampledResourceIds = resourceIds.length;
    report.environment.dataset.gradeBands = gradeBands;
    report.environment.dataset.subjects = subjects;

    const searchSql = `
      SELECT r.id, r.title, r.trust_tier, r.updated_at
      FROM hub_resources r
      LEFT JOIN hub_content_versions v ON v.id = r.latest_version_id
      WHERE r.visibility = 'public' AND r.status NOT IN ('takedown','takedown_pending')
        AND (r.search_tsv @@ plainto_tsquery('simple', $1) OR r.title ILIKE '%' || $1 || '%' OR r.summary ILIKE '%' || $1 || '%')
      ORDER BY
        CASE WHEN v.link_status = 'broken' THEN 1 ELSE 0 END ASC,
        CASE r.trust_tier WHEN 'peer_verified' THEN 0 WHEN 'classroom_tested' THEN 1 ELSE 2 END,
        r.updated_at DESC
      LIMIT 20 OFFSET 0`;
    const exploreSql = `
      SELECT r.id, r.title, r.trust_tier, r.updated_at
      FROM hub_resources r
      LEFT JOIN hub_content_versions v ON v.id = r.latest_version_id
      WHERE r.visibility = 'public' AND r.status NOT IN ('takedown','takedown_pending')
      ORDER BY
        CASE WHEN v.link_status = 'broken' THEN 1 ELSE 0 END ASC,
        CASE r.trust_tier WHEN 'peer_verified' THEN 0 WHEN 'classroom_tested' THEN 1 ELSE 2 END,
        r.updated_at DESC
      LIMIT 20 OFFSET 0`;
    report.queryPlans.searchDefault = await explainPlan(db, 'searchDefault', searchSql, [SEARCH_QUERY]);
    report.queryPlans.searchForcedIndex = await explainPlan(db, 'searchForcedIndex', searchSql, [SEARCH_QUERY], { forceIndex: true });
    report.queryPlans.searchTsvOnly = await explainPlan(
      db,
      'searchTsvOnly',
      `SELECT r.id FROM hub_resources r WHERE r.visibility = 'public' AND r.search_tsv @@ plainto_tsquery('simple', $1) LIMIT 20`,
      [SEARCH_QUERY],
    );
    report.queryPlans.searchTsvOnlyForcedIndex = await explainPlan(
      db,
      'searchTsvOnlyForcedIndex',
      `SELECT r.id FROM hub_resources r WHERE r.visibility = 'public' AND r.search_tsv @@ plainto_tsquery('simple', $1) LIMIT 20`,
      [SEARCH_QUERY],
      { forceIndex: true },
    );
    report.queryPlans.exploreDefault = await explainPlan(db, 'exploreDefault', exploreSql, []);

    const maxConnectionsRow = await db.query('SHOW max_connections');
    report.pool.maxConnections = Number(maxConnectionsRow.rows[0]?.max_connections ?? 0);
    report.pool.monitorSamples = 0;
    report.pool.peakConnections = 0;
    report.pool.peakActiveConnections = 0;

    const routeLatencies = {
      explore: [],
      filter: [],
      search: [],
      detail: [],
    };
    const statusDistribution = {};
    const errors = [];
    let totalRequests = 0;
    let server5xx = 0;
    let validationFailures = 0;

    const makePath = (route, vuIndex, iteration) => {
      if (route === 'explore') return `/hub-api/v1/resources?limit=20&offset=${(iteration % 3) * 20}`;
      if (route === 'filter') {
        const gradeBand = gradeBands[vuIndex % Math.max(1, gradeBands.length)] ?? '國中';
        const subject = subjects[(vuIndex + iteration) % Math.max(1, subjects.length)] ?? '自然科學';
        const params = new URLSearchParams({ gradeBand, subject, limit: '20' });
        return `/hub-api/v1/resources?${params.toString()}`;
      }
      if (route === 'search') {
        const params = new URLSearchParams({ q: SEARCH_QUERY, limit: '20' });
        return `/hub-api/v1/resources?${params.toString()}`;
      }
      const id = resourceIds[(vuIndex + iteration) % resourceIds.length];
      return `/hub-api/v1/resources/${id}`;
    };

    const validateBody = (route, body) => {
      if (route === 'detail') return body && typeof body.id === 'string' && Array.isArray(body.versions);
      return body && Array.isArray(body.items);
    };

    const runLoad = async (users, durationMs, measure, rampUpMs) => {
      const loadStartedAt = performance.now();
      const measureStart = loadStartedAt + rampUpMs;
      const deadline = measureStart + durationMs;
      await Promise.all(
        Array.from({ length: users }, async (_, vuIndex) => {
          if (rampUpMs > 0) await sleep((vuIndex / users) * rampUpMs);
          let iteration = 0;
          while (performance.now() < deadline) {
            const bucket = (vuIndex + iteration) % 10;
            const route = bucket < 3 ? 'explore' : bucket < 6 ? 'filter' : bucket < 8 ? 'search' : 'detail';
            const path = makePath(route, vuIndex, iteration);
            const requestStartedAt = performance.now();
            const result = await fetchJson(path);
            if (measure && requestStartedAt >= measureStart) {
              totalRequests += 1;
              const statusKey = String(result.status);
              statusDistribution[statusKey] = (statusDistribution[statusKey] ?? 0) + 1;
              if (result.status >= 500) server5xx += 1;
              if (!result.ok) {
                if (errors.length < 50) errors.push({ path, status: result.status, error: result.error });
              } else if (!validateBody(route, result.body)) {
                validationFailures += 1;
              }
              if (result.ok) routeLatencies[route].push(result.latencyMs);
            }
            iteration += 1;
          }
        }),
      );
      return performance.now() - measureStart;
    };

    if (WARMUP_MS > 0) await runLoad(WARMUP_USERS, WARMUP_MS, false, 500);

    monitorActive = true;
    monitorTimer = setInterval(() => {
      if (!monitorActive) return;
      void db
        .query(`
          SELECT count(*)::int AS total,
                 count(*) FILTER (WHERE state = 'active')::int AS active
          FROM pg_stat_activity
          WHERE datname = current_database()
        `)
        .then((result) => {
          const row = result.rows[0] ?? {};
          report.pool.monitorSamples += 1;
          report.pool.peakConnections = Math.max(report.pool.peakConnections, Number(row.total ?? 0));
          report.pool.peakActiveConnections = Math.max(report.pool.peakActiveConnections, Number(row.active ?? 0));
        })
        .catch(() => undefined);
    }, 250);

    const mainDurationMs = await runLoad(VIRTUAL_USERS, DURATION_MS, true, RAMP_UP_MS);
    monitorActive = false;
    if (monitorTimer) clearInterval(monitorTimer);

    const allLatencies = [...routeLatencies.explore, ...routeLatencies.filter, ...routeLatencies.search, ...routeLatencies.detail];
    const latency = summary(allLatencies);
    const errorCount = totalRequests - allLatencies.length;
    const errorRate = totalRequests === 0 ? 0 : errorCount / totalRequests;
    const throughputRps = totalRequests / (mainDurationMs / 1000);
    const byRoute = Object.fromEntries(
      Object.entries(routeLatencies).map(([route, values]) => [route, summary(values)]),
    );
    report.load = {
      virtualUsers: VIRTUAL_USERS,
      durationMs: Number(mainDurationMs.toFixed(1)),
      warmupMs: WARMUP_MS,
      warmupUsers: WARMUP_USERS,
      rampUpMs: RAMP_UP_MS,
      totalRequests,
      throughputRps: Number(throughputRps.toFixed(2)),
      statusDistribution,
      errorCount,
      errorRate: Number(errorRate.toFixed(6)),
      server5xx,
      validationFailures,
      sampleErrors: errors,
      latency,
      byRoute,
    };
    report.pool.observedPeakConnections = report.pool.peakConnections;
    report.pool.observedPeakActiveConnections = report.pool.peakActiveConnections;
    report.passed =
      totalRequests > 0 &&
      server5xx === 0 &&
      validationFailures === 0 &&
      errorRate < ERROR_RATE_BUDGET &&
      latency.p95Ms < P95_BUDGET_MS;
  } catch (error) {
    fatalError = error;
    report.fatalError = String(error?.stack || error);
  } finally {
    monitorActive = false;
    if (monitorTimer) clearInterval(monitorTimer);
    await db.end().catch(() => undefined);
    report.durationMs = Number((performance.now() - startedPerf).toFixed(1));
    report.finishedAt = new Date().toISOString();
    if (fatalError) report.passed = false;
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify({
      reportPath: REPORT_PATH,
      passed: report.passed,
      load: report.load,
      pool: report.pool,
      queryPlans: report.queryPlans,
      fatalError: report.fatalError,
    }, null, 2));
  }
  process.exit(report.passed ? 0 : 1);
}

main().catch((error) => {
  console.error(String(error?.stack || error));
  process.exit(1);
});
