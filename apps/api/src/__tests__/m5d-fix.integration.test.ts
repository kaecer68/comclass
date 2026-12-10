import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { buildApiApp } from '../app.js';
import {
  createDb,
  impactAttestations,
  lessons,
  sessionEvents,
  sessionMetrics,
  sessionParticipants,
  sessions,
  users,
  withTenantContext,
  backfillSessionMetrics,
} from '@comclass/db';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function fakeMedia(options: { missing?: boolean } = {}) {
  return {
    async putObject() {},
    async createUpload() {
      return { key: 'k', uploadUrl: 'http://s3', expiresInSeconds: 300 };
    },
    async createDownload() {
      return 'http://s3/download';
    },
    async putTempObject() {},
    async getTempObject() {
      if (options.missing) throw new Error('NoSuchKey');
      return Buffer.from('%PDF-1.7');
    },
    async deleteTempObjects() {},
    async listTempKeys() {
      return [];
    },
    async enqueue() {},
    async close() {},
  };
}

function ast() {
  return {
    schemaVersion: 1 as const,
    blocks: [
      {
        id: 'block-1',
        type: 'presentation' as const,
        phase: 'in_class' as const,
        order: 0,
        title: '測試頁',
        curriculumCodes: [],
        payload: { slides: [{ id: 'slide-1', title: '測試頁', markdown: '重點' }] },
      },
    ],
  };
}

describe('M5-D-fix 計量補算與防灌水', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const media = fakeMedia();
  const app = buildApiApp({ db, jwtSecret: SECRET, media, enqueueImpact: async () => undefined });
  const cleanup: Array<() => Promise<void>> = [];

  afterAll(async () => {
    for (const run of cleanup.reverse()) await run().catch(() => undefined);
    await app.close();
    await pool.end();
  });

  async function register(slug: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        orgName: '補算測試學校',
        orgSlug: slug,
        email: `${slug}@edu.tw`,
        password: 'Password123!',
        displayName: '補算老師',
      },
    });
    const body = res.json();
    return { token: body.token as string, orgId: body.user.orgId as string, userId: body.user.id as string };
  }

  async function seedLesson(orgId: string, userId: string) {
    const rows = await withTenantContext(db, { orgId, userId }, async (tx) =>
      tx
        .insert(lessons)
        .values({
          orgId,
          authorId: userId,
          title: '補算測試教案',
          subject: '自然',
          gradeBand: '國中',
          visibility: 'private',
          contentLicense: 'cc_by_sa',
          astJson: ast(),
        })
        .returning(),
    );
    return rows[0]!.id;
  }

  async function seedSession(input: {
    orgId: string;
    userId: string;
    lessonId: string;
    status: 'live' | 'ended';
    startedMinutesAgo: number;
    endedMinutesAgo?: number;
  }) {
    const rows = await withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) =>
      tx
        .insert(sessions)
        .values({
          orgId: input.orgId,
          lessonId: input.lessonId,
          leadTeacherId: input.userId,
          lessonSnapshotJson: ast(),
          status: input.status,
          joinCode: `J-${randomUUID().slice(0, 8)}`,
          pairingCode: `P-${randomUUID().slice(0, 8)}`,
          pairingExpiresAt: new Date(Date.now() + 3_600_000),
          startedAt: new Date(Date.now() - input.startedMinutesAgo * 60_000),
          endedAt:
            input.endedMinutesAgo != null
              ? new Date(Date.now() - input.endedMinutesAgo * 60_000)
              : null,
        })
        .returning(),
    );
    return rows[0]!.id;
  }

  async function seedStudents(orgId: string, teacherId: string, count: number) {
    return withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      const ids: string[] = [];
      for (let index = 0; index < count; index += 1) {
        const inserted = await tx
          .insert(users)
          .values({
            orgId,
            email: `fix-student-${Date.now()}-${index}-${randomUUID().slice(0, 4)}@edu.tw`,
            displayName: `學生 ${index + 1}`,
            role: 'student',
          })
          .returning({ id: users.id });
        ids.push(inserted[0]!.id);
      }
      return ids;
    });
  }

  async function seedParticipation(orgId: string, userId: string, sessionId: string, studentIds: string[]) {
    await withTenantContext(db, { orgId, userId }, async (tx) => {
      for (const [index, studentId] of studentIds.entries()) {
        const participant = await tx
          .insert(sessionParticipants)
          .values({
            sessionId,
            orgId,
            userId: studentId,
            displayName: `學生 ${index + 1}`,
            anonAlias: `匿名-${randomUUID().slice(0, 6)}`,
            nodeRole: 'student',
            isGuest: false,
          })
          .returning({ id: sessionParticipants.id });
        await tx.insert(sessionEvents).values({
          sessionId,
          orgId,
          version: index + 1,
          actorParticipantId: participant[0]!.id,
          verb: 'answer_submitted',
          objectType: 'quiz',
          objectId: 'q1',
          payloadJson: {},
        });
      }
    });
  }

  it('重呼 /end 不覆寫 endedAt、不延長短課堂', async () => {
    const { token, orgId, userId } = await register(`fix-end-${Date.now()}`);
    const lessonId = await seedLesson(orgId, userId);
    const students = await seedStudents(orgId, userId, 5);
    const sessionId = await seedSession({ orgId, userId, lessonId, status: 'live', startedMinutesAgo: 5 });
    await seedParticipation(orgId, userId, sessionId, students);

    const first = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/end`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(first.statusCode).toBe(200);
    const before = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select({ endedAt: sessions.endedAt }).from(sessions).where(eq(sessions.id, sessionId)),
    );

    const second = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${sessionId}/end`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(second.statusCode).toBe(200);
    const after = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx
        .select({ endedAt: sessions.endedAt, metricDuration: sessionMetrics.durationMinutes })
        .from(sessions)
        .leftJoin(sessionMetrics, eq(sessionMetrics.sessionId, sessions.id))
        .where(eq(sessions.id, sessionId)),
    );
    expect(after[0]!.endedAt!.getTime()).toBe(before[0]!.endedAt!.getTime());
    expect(after[0]!.metricDuration).toBe(5);
  });

  it('PATCH status 切 ended 會補上 metrics；延遲補算處理 WS 結課缺漏', async () => {
    const { token, orgId, userId } = await register(`fix-patch-${Date.now()}`);
    const lessonId = await seedLesson(orgId, userId);
    const students = await seedStudents(orgId, userId, 6);
    const live = await seedSession({ orgId, userId, lessonId, status: 'live', startedMinutesAgo: 30 });
    await seedParticipation(orgId, userId, live, students);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/sessions/${live}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: 'ended' },
    });
    expect(patched.statusCode).toBe(200);
    const direct = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, live)),
    );
    expect(direct[0]?.counted).toBe(true);

    // 模擬 realtime WS 結課：直接寫 status=ended 但沒有 metrics
    const missing = await seedSession({
      orgId,
      userId,
      lessonId,
      status: 'ended',
      startedMinutesAgo: 60,
      endedMinutesAgo: 20,
    });
    await seedParticipation(orgId, userId, missing, students);
    const backfilled = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      backfillSessionMetrics(tx, {
        orgId,
        teacherId: userId,
        periodStart: new Date(Date.now() - 24 * 3_600_000),
        periodEnd: new Date(),
      }),
    );
    expect(backfilled).toBeGreaterThanOrEqual(1);
    const rows = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, missing)),
    );
    expect(rows[0]?.counted).toBe(false);
    expect(rows[0]?.excludedReason).toBe('duplicate_within_24h');
  });

  it('跨機構私有 Fork 以 SECURITY DEFINER 計數（含期間過濾）', async () => {
    const a = await register(`fix-fork-a-${Date.now()}`);
    const b = await register(`fix-fork-b-${Date.now()}`);
    const lessonId = await seedLesson(a.orgId, a.userId);
    await withTenantContext(db, { orgId: a.orgId, userId: a.userId }, async (tx) =>
      tx.update(lessons).set({ visibility: 'public' }).where(eq(lessons.id, lessonId)),
    );

    const forked = await app.inject({
      method: 'POST',
      url: `/api/v1/lessons/${lessonId}/fork`,
      headers: { authorization: `Bearer ${b.token}` },
      payload: {},
    });
    expect(forked.statusCode).toBe(201);
    const forkId = forked.json().id as string;
    expect(forkId).toBeTruthy();

    const count = await withTenantContext(db, { orgId: a.orgId, userId: null }, async (tx) =>
      tx.execute(
        `SELECT count_cross_org_forks('${a.userId}'::uuid, '${a.orgId}'::uuid, '${new Date(Date.now() - 3_600_000).toISOString()}', '${new Date(Date.now() + 3_600_000).toISOString()}') AS count`,
      ),
    );
    expect(Number((count as unknown as { rows: Array<{ count: string }> }).rows[0]!.count)).toBe(1);

    const excluded = await withTenantContext(db, { orgId: a.orgId, userId: null }, async (tx) =>
      tx.execute(
        `SELECT count_cross_org_forks('${a.userId}'::uuid, '${a.orgId}'::uuid, '2020-01-01', '2020-02-01') AS count`,
      ),
    );
    expect(Number((excluded as unknown as { rows: Array<{ count: string }> }).rows[0]!.count)).toBe(0);
  });

  it('歷史清單 API 與 S3 缺檔回 404', async () => {
    const { token, orgId } = await register(`fix-list-${Date.now()}`);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/impact/attestations',
      headers: { authorization: `Bearer ${token}` },
      payload: { periodStart: '2026-01-01', periodEnd: '2026-02-01' },
    });
    const id = created.json().id as string;
    cleanup.push(async () => {
      await withTenantContext(db, { orgId, userId: null }, async (tx) =>
        tx.delete(impactAttestations).where(eq(impactAttestations.id, id)),
      );
    });

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/impact/attestations',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().some((row: { id: string }) => row.id === id)).toBe(true);

    const missingMediaApp = buildApiApp({
      db,
      jwtSecret: SECRET,
      media: fakeMedia({ missing: true }),
      enqueueImpact: async () => undefined,
    });
    await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx
        .update(impactAttestations)
        .set({
          status: 'ready',
          payloadJson: { teacher: '補算老師' },
          signature: 'c2ln',
          publicKey: 'cHVi',
          pdfSha256: 'a'.repeat(64),
          pdfKey: `impact/${orgId}/${id}.pdf`,
        })
        .where(eq(impactAttestations.id, id)),
    );
    const pdf = await missingMediaApp.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${id}/pdf`,
    });
    expect(pdf.statusCode).toBe(404);
    await missingMediaApp.close();
  });
});
