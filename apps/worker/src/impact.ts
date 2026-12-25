import { createHash, createPrivateKey, createPublicKey, sign as cryptoSign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import {
  impactAttestations,
  organizations,
  sessionEvents,
  sessionMetrics,
  sessionParticipants,
  users,
  withTenantContext,
  backfillSessionMetrics,
  type Database,
  type TenantTransaction,
} from '@comclass/db';
import { runCommand } from './import.js';
import type { MediaObjectStore } from './processor.js';

export interface ImpactDeps {
  db: Database;
  store: MediaObjectStore;
}

const OFFICE_TIMEOUT_MS = 60_000;

/** 穩定序列化：物件鍵遞迴排序、無多餘空白（簽章用）。 */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export interface AttestationPayload {
  version: 1;
  attestationId: string;
  issuedAt: string;
  period: { start: string; end: string };
  teacher: string;
  organization: string;
  metrics: {
    countedSessions: number;
    distinctStudents: number;
    distinctLessons: number;
    totalMinutes: number;
    crossOrgForks: number;
  };
}

export function signPayload(
  payload: AttestationPayload,
  privateKeyB64: string,
): { canonical: string; signature: string; publicKey: string } {
  const privateKey = createPrivateKey({
    key: Buffer.from(privateKeyB64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const canonical = stableStringify(payload);
  const signature = cryptoSign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64');
  const publicKey = createPublicKey(privateKey)
    .export({ format: 'der', type: 'spki' })
    .toString('base64');
  return { canonical, signature, publicKey };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderAttestationHtml(
  payload: AttestationPayload,
  extra: { signature: string; publicKey: string; verifyUrl: string },
): string {
  const m = payload.metrics;
  const rows: Array<[string, string]> = [
    ['有效課堂次數', `${m.countedSessions} 次`],
    ['不重複學生人數', `${m.distinctStudents} 人`],
    ['使用教案數', `${m.distinctLessons} 份`],
    ['累計有效時長', `${m.totalMinutes} 分鐘`],
    ['跨機構 Fork 次數', `${m.crossOrgForks} 次`],
  ];
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>數位教案共創與影響力證明</title>
<style>
  @page { size: A4; margin: 20mm; }
  body { font-family: "Noto Sans CJK TC", "Noto Sans TC", sans-serif; color: black; line-height: 1.6; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  .sub { color: gray; font-size: 12px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid lightgray; padding: 8px 10px; text-align: left; font-size: 13px; }
  th { background: whitesmoke; width: 40%; }
  .sig { font-family: monospace; font-size: 9px; word-break: break-all; color: dimgray; }
  .foot { margin-top: 24px; font-size: 11px; color: gray; }
</style></head><body>
<h1>數位教案共創與影響力證明</h1>
<div class="sub">本證明由 ComClass 依防灌水計量規則產生，並以 Ed25519 簽章；PDF 雜湊與公開金鑰可於驗證網址核對。</div>
<table>
  <tr><th>教師</th><td>${escapeHtml(payload.teacher)}</td></tr>
  <tr><th>機構</th><td>${escapeHtml(payload.organization)}</td></tr>
  <tr><th>證明期間</th><td>${escapeHtml(payload.period.start.slice(0, 10))} 至 ${escapeHtml(payload.period.end.slice(0, 10))}</td></tr>
  ${rows.map(([label, value]) => `<tr><th>${label}</th><td>${escapeHtml(value)}</td></tr>`).join('\n  ')}
</table>
<div class="foot">計量規則：有效課堂需 ≥15 分鐘、≥5 名實際參與學生（非訪客且有課堂事件），同教師同教案 24 小時內僅計一次；Fork 僅計其他機構且非同人。</div>
<p class="foot">證明編號：${escapeHtml(payload.attestationId)}<br/>簽章時間：${escapeHtml(payload.issuedAt)}</p>
<p class="foot">Ed25519 公開金鑰（SPKI, base64）：<br/><span class="sig">${escapeHtml(extra.publicKey)}</span></p>
<p class="foot">簽章值（base64）：<br/><span class="sig">${escapeHtml(extra.signature)}</span></p>
<p class="foot">公開驗證：${escapeHtml(extra.verifyUrl)}</p>
</body></html>`;
}

interface Aggregates {
  countedSessions: number;
  distinctStudents: number;
  distinctLessons: number;
  totalMinutes: number;
  crossOrgForks: number;
}

export async function processAttestation(
  orgId: string,
  attestationId: string,
  deps: ImpactDeps,
): Promise<void> {
  const tenant = <T>(fn: (tx: TenantTransaction) => Promise<T>): Promise<T> =>
    withTenantContext(deps.db, { orgId, userId: null }, fn) as Promise<T>;

  try {
    const row = await tenant(async (tx) => {
      const found = await tx
        .select()
        .from(impactAttestations)
        .where(eq(impactAttestations.id, attestationId));
      if (!found[0]) throw new Error('找不到影響力證明');
      await tx
        .update(impactAttestations)
        .set({ status: 'processing', updatedAt: new Date() })
        .where(eq(impactAttestations.id, attestationId));
      return found[0];
    });

    // 延遲補算：任何結課路徑（API PATCH／/end、realtime WS）都可能缺 metrics
    await tenant(async (tx) =>
      backfillSessionMetrics(tx, {
        orgId,
        teacherId: row.userId,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
      }),
    );

    const [teacherRows, orgRows, metricsRows] = await Promise.all([
      tenant(async (tx) =>
        tx
          .select({ displayName: users.displayName })
          .from(users)
          .where(eq(users.id, row.userId)),
      ),
      tenant(async (tx) =>
        tx
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, orgId)),
      ),
      tenant(async (tx) =>
        tx
          .select()
          .from(sessionMetrics)
          .where(
            and(
              eq(sessionMetrics.leadTeacherId, row.userId),
              eq(sessionMetrics.counted, true),
              gte(sessionMetrics.startedAt, row.periodStart),
              lte(sessionMetrics.startedAt, row.periodEnd),
            ),
          ),
      ),
    ]);

    const sessionIds = metricsRows.map((metric) => metric.sessionId);
    let distinctStudents = 0;
    if (sessionIds.length > 0) {
      const students = await tenant(async (tx) =>
        tx
          .select({ userId: sessionParticipants.userId })
          .from(sessionParticipants)
          .innerJoin(
            sessionEvents,
            and(
              eq(sessionEvents.actorParticipantId, sessionParticipants.id),
              eq(sessionEvents.sessionId, sessionParticipants.sessionId),
            ),
          )
          .where(
            and(
              inArray(sessionParticipants.sessionId, sessionIds),
              eq(sessionParticipants.nodeRole, 'student'),
              eq(sessionParticipants.isGuest, false),
            ),
          )
          .groupBy(sessionParticipants.userId),
      );
      distinctStudents = students.filter((student) => student.userId !== null).length;
    }

    // 跨機構 Fork 以 SECURITY DEFINER 計數函式讀取，避免 RLS 遮蔽他校私有副本或洩漏內容
    const forkRows = await tenant(async (tx) =>
      tx.execute(sql`SELECT count_cross_org_forks(
        ${row.userId}::uuid, ${orgId}::uuid, ${row.periodStart}, ${row.periodEnd}
      ) AS count`),
    );
    const forkRow = (forkRows as unknown as { rows: Array<{ count: string | number }> }).rows[0];
    const crossOrgForks = Number(forkRow?.count ?? 0);

    const metrics: Aggregates = {
      countedSessions: metricsRows.length,
      distinctStudents,
      distinctLessons: new Set(metricsRows.map((metric) => metric.lessonId)).size,
      totalMinutes: metricsRows.reduce((sum, metric) => sum + metric.durationMinutes, 0),
      crossOrgForks,
    };

    const payload: AttestationPayload = {
      version: 1,
      attestationId,
      issuedAt: new Date().toISOString(),
      period: { start: row.periodStart.toISOString(), end: row.periodEnd.toISOString() },
      teacher: teacherRows[0]?.displayName ?? '教師',
      organization: orgRows[0]?.name ?? '機構',
      metrics,
    };

    const privateKeyB64 = process.env.IMPACT_SIGNING_PRIVATE_KEY_B64;
    if (!privateKeyB64) throw new Error('未設定 IMPACT_SIGNING_PRIVATE_KEY_B64，無法簽章');
    const { signature, publicKey } = signPayload(payload, privateKeyB64);

    const publicBase = (process.env.PUBLIC_BASE_URL ?? 'https://comclass.goluck.uk').replace(
      /\/$/,
      '',
    );
    const verifyUrl = `${publicBase}/api/v1/impact/attestations/${attestationId}/verify`;

    const workDir = join(tmpdir(), `impact-${attestationId}`);
    await mkdir(workDir, { recursive: true });
    let pdf: Buffer;
    try {
      const html = renderAttestationHtml(payload, { signature, publicKey, verifyUrl });
      const htmlPath = join(workDir, 'attestation.html');
      await writeFile(htmlPath, html, 'utf-8');
      if (!existsSync('/usr/bin/soffice')) throw new Error('環境缺少 LibreOffice（soffice）');
      const result = await runCommand(
        '/usr/bin/soffice',
        [
          '--headless',
          '--norestore',
          `-env:UserInstallation=file://${workDir}/profile`,
          '--convert-to',
          'pdf',
          htmlPath,
          '--outdir',
          workDir,
        ],
        OFFICE_TIMEOUT_MS,
      );
      if (result.code !== 0) throw new Error(`LibreOffice 轉檔失敗：${result.stderr}`);
      pdf = await readFile(join(workDir, 'attestation.pdf'));
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }

    const pdfSha256 = createHash('sha256').update(pdf).digest('hex');
    const pdfKey = `impact/${orgId}/${attestationId}.pdf`;
    await deps.store.putObject({ key: pdfKey, body: pdf, contentType: 'application/pdf' });

    await tenant(async (tx) =>
      tx
        .update(impactAttestations)
        .set({
          status: 'ready',
          payloadJson: payload as unknown as Record<string, unknown>,
          signature,
          publicKey,
          pdfSha256,
          pdfKey,
          error: null,
          updatedAt: new Date(),
        })
        .where(eq(impactAttestations.id, attestationId)),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await tenant(async (tx) =>
      tx
        .update(impactAttestations)
        .set({ status: 'failed', error: message.slice(0, 500), updatedAt: new Date() })
        .where(eq(impactAttestations.id, attestationId)),
    ).catch(() => undefined);
    throw error;
  }
}
