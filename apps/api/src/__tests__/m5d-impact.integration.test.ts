import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../modules/auth/password.js';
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
} from '@comclass/db';

const SECRET = 'test-secret-must-be-at-least-32-chars!!';

function fakeMedia() {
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
      return Buffer.from('%PDF-1.7 fake');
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

describe('M5-D 防灌水計量與影響力證明', () => {
  const { db, pool } = createDb(process.env.TEST_DATABASE_URL!);
  const enqueued: string[] = [];
  const app = buildApiApp({
    db,
    jwtSecret: SECRET,
    media: fakeMedia(),
    enqueueImpact: async (orgId, attestationId) => {
      enqueued.push(`${orgId}:${attestationId}`);
    },
  });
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
        orgName: '計量測試學校',
        orgSlug: slug,
        email: `${slug}@edu.tw`,
        password: 'Password123!',
        displayName: '計量老師',
      },
    });
    expect(res.statusCode).toBe(201);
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
          title: '計量測試教案',
          subject: '自然',
          gradeBand: '國中',
          visibility: 'private',
          contentLicense: 'cc_by_sa',
          astJson: ast(),
        })
        .returning(),
    );
    const lessonId = rows[0]!.id;
    cleanup.push(async () => {
      await withTenantContext(db, { orgId, userId: null }, async (tx) =>
        tx.delete(lessons).where(eq(lessons.id, lessonId)),
      );
    });
    return lessonId;
  }

  async function seedStudents(orgId: string, teacherId: string, count: number) {
    const ids: string[] = [];
    await withTenantContext(db, { orgId, userId: teacherId }, async (tx) => {
      for (let index = 0; index < count; index += 1) {
        const inserted = await tx
          .insert(users)
          .values({
            orgId,
            email: `metric-student-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}@edu.tw`,
            displayName: `學生 ${index + 1}`,
            role: 'student',
          })
          .returning({ id: users.id });
        ids.push(inserted[0]!.id);
      }
    });
    return ids;
  }

  async function seedSession(input: {
    orgId: string;
    userId: string;
    lessonId: string;
    startedMinutesAgo: number;
    status?: 'live' | 'ended';
    ended?: boolean;
  }) {
    const marker = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const startedAt = new Date(Date.now() - input.startedMinutesAgo * 60_000);
    const rows = await withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) =>
      tx
        .insert(sessions)
        .values({
          orgId: input.orgId,
          lessonId: input.lessonId,
          leadTeacherId: input.userId,
          lessonSnapshotJson: ast(),
          status: input.status ?? 'live',
          joinCode: `J-${randomUUID().slice(0, 8)}`,
          pairingCode: `P-${randomUUID().slice(0, 8)}`,
          pairingExpiresAt: new Date(Date.now() + 3_600_000),
          startedAt,
        })
        .returning(),
    );
    const sessionId = rows[0]!.id;
    cleanup.push(async () => {
      await withTenantContext(db, { orgId: input.orgId, userId: null }, async (tx) => {
        await tx.delete(sessionEvents).where(eq(sessionEvents.sessionId, sessionId));
        await tx.delete(sessionMetrics).where(eq(sessionMetrics.sessionId, sessionId));
        await tx.delete(sessionParticipants).where(eq(sessionParticipants.sessionId, sessionId));
        await tx.delete(sessions).where(eq(sessions.id, sessionId));
      });
    });
    return sessionId;
  }

  async function seedParticipation(input: {
    orgId: string;
    userId: string;
    sessionId: string;
    studentIds: string[];
    includeGuests?: boolean;
    withEvents?: boolean;
  }) {
    await withTenantContext(db, { orgId: input.orgId, userId: input.userId }, async (tx) => {
      let version = 1;
      for (const [index, studentId] of input.studentIds.entries()) {
        const participant = await tx
          .insert(sessionParticipants)
          .values({
            sessionId: input.sessionId,
            orgId: input.orgId,
            userId: studentId,
            displayName: `學生 ${index + 1}`,
            anonAlias: `匿名${index + 1}-${Math.random().toString(36).slice(2, 6)}`,
            nodeRole: 'student',
            isGuest: false,
          })
          .returning({ id: sessionParticipants.id });
        if (input.withEvents !== false) {
          await tx.insert(sessionEvents).values({
            sessionId: input.sessionId,
            orgId: input.orgId,
            version: version += 1,
            actorParticipantId: participant[0]!.id,
            verb: 'answer_submitted',
            objectType: 'quiz',
            objectId: 'q1',
            payloadJson: {},
          });
        }
      }
      if (input.includeGuests) {
        await tx.insert(sessionParticipants).values({
          sessionId: input.sessionId,
          orgId: input.orgId,
          displayName: '訪客',
          anonAlias: `訪客-${Math.random().toString(36).slice(2, 6)}`,
          nodeRole: 'student',
          isGuest: true,
        });
      }
    });
  }

  it('有效課堂計入；缺時長／學生不足／24 小時重複被排除', async () => {
    const { token, orgId, userId } = await register(`impact-a-${Date.now()}`);
    const lessonId = await seedLesson(orgId, userId);
    const students = await seedStudents(orgId, userId, 6);

    const valid = await seedSession({ orgId, userId, lessonId, startedMinutesAgo: 30 });
    await seedParticipation({ orgId, userId, sessionId: valid, studentIds: students.slice(0, 6) });
    const ended = await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${valid}/end`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(ended.statusCode).toBe(200);
    const metricRows = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, valid)),
    );
    expect(metricRows[0]?.counted).toBe(true);
    expect(metricRows[0]?.studentCount).toBe(6);
    expect(metricRows[0]?.durationMinutes).toBeGreaterThanOrEqual(29);

    const duplicate = await seedSession({ orgId, userId, lessonId, startedMinutesAgo: 25 });
    await seedParticipation({ orgId, userId, sessionId: duplicate, studentIds: students.slice(0, 5) });
    await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${duplicate}/end`,
      headers: { authorization: `Bearer ${token}` },
    });
    const duplicateRows = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, duplicate)),
    );
    expect(duplicateRows[0]?.counted).toBe(false);
    expect(duplicateRows[0]?.excludedReason).toBe('duplicate_within_24h');

    const shortSession = await seedSession({ orgId, userId, lessonId, startedMinutesAgo: 5 });
    await seedParticipation({ orgId, userId, sessionId: shortSession, studentIds: students.slice(0, 5) });
    await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${shortSession}/end`,
      headers: { authorization: `Bearer ${token}` },
    });
    const shortRows = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, shortSession)),
    );
    expect(shortRows[0]?.excludedReason).toBe('duration_below_minimum');

    const idle = await seedSession({ orgId, userId, lessonId, startedMinutesAgo: 30 });
    await seedParticipation({
      orgId,
      userId,
      sessionId: idle,
      studentIds: students.slice(0, 4),
      includeGuests: true,
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/sessions/${idle}/end`,
      headers: { authorization: `Bearer ${token}` },
    });
    const idleRows = await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx.select().from(sessionMetrics).where(eq(sessionMetrics.sessionId, idle)),
    );
    expect(idleRows[0]?.excludedReason).toBe('students_below_minimum');
    expect(idleRows[0]?.studentCount).toBe(4);
  });

  it('證明建立需教師、期間驗證、公開驗證只在 ready 後可用', async () => {
    const { token, orgId, userId } = await register(`impact-b-${Date.now()}`);
    const studentEmail = `impact-student-${Date.now()}@edu.tw`;
    await withTenantContext(db, { orgId, userId }, async (tx) =>
      tx.insert(users).values({
        orgId,
        email: studentEmail,
        passwordHash: await hashPassword('Password123!'),
        displayName: '學生',
        role: 'student',
      }),
    );
    const studentLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: studentEmail, password: 'Password123!' },
    });
    const studentToken = studentLogin.json().token as string;

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/v1/impact/attestations',
      headers: { authorization: `Bearer ${studentToken}` },
      payload: { periodStart: '2026-01-01', periodEnd: '2026-02-01' },
    });
    expect(forbidden.statusCode).toBe(403);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/impact/attestations',
      headers: { authorization: `Bearer ${token}` },
      payload: { periodStart: '2026-02-01', periodEnd: '2026-01-01' },
    });
    expect(invalid.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/impact/attestations',
      headers: { authorization: `Bearer ${token}` },
      payload: { periodStart: '2026-01-01', periodEnd: '2026-02-01' },
    });
    expect(created.statusCode).toBe(202);
    const attestationId = created.json().id as string;
    expect(enqueued.some((entry) => entry.endsWith(`:${attestationId}`))).toBe(true);
    cleanup.push(async () => {
      await withTenantContext(db, { orgId, userId: null }, async (tx) =>
        tx.delete(impactAttestations).where(eq(impactAttestations.id, attestationId)),
      );
    });

    const pendingVerify = await app.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${attestationId}/verify`,
    });
    expect(pendingVerify.statusCode).toBe(404);

    const payload = {
      version: 1,
      attestationId,
      issuedAt: new Date().toISOString(),
      period: { start: '2026-01-01T00:00:00.000Z', end: '2026-02-01T00:00:00.000Z' },
      teacher: '計量老師',
      organization: '計量測試學校',
      metrics: {
        countedSessions: 1,
        distinctStudents: 6,
        distinctLessons: 1,
        totalMinutes: 30,
        crossOrgForks: 0,
      },
    };
    await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx
        .update(impactAttestations)
        .set({
          status: 'ready',
          payloadJson: payload,
          signature: 'c2lnbmF0dXJl',
          publicKey: 'cHVibGlja2V5',
          pdfSha256: 'a'.repeat(64),
          pdfKey: `impact/${orgId}/${attestationId}.pdf`,
        })
        .where(eq(impactAttestations.id, attestationId)),
    );

    const verify = await app.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${attestationId}/verify`,
    });
    expect(verify.statusCode).toBe(200);
    expect(verify.json().algorithm).toBe('Ed25519');
    expect(verify.json().payload.teacher).toBe('計量老師');

    const pdf = await app.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${attestationId}/pdf`,
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    const own = await app.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${attestationId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(own.json().status).toBe('ready');

    const other = await register(`impact-c-${Date.now()}`);
    const crossTenant = await app.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${attestationId}`,
      headers: { authorization: `Bearer ${other.token}` },
    });
    expect(crossTenant.statusCode).toBe(404);
  });

  it('非同步證明失敗會回報原因', async () => {
    const { token, orgId, userId } = await register(`impact-d-${Date.now()}`);
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/impact/attestations',
      headers: { authorization: `Bearer ${token}` },
      payload: { periodStart: '2026-01-01', periodEnd: '2026-02-01' },
    });
    const attestationId = created.json().id as string;
    cleanup.push(async () => {
      await withTenantContext(db, { orgId, userId: null }, async (tx) =>
        tx.delete(impactAttestations).where(eq(impactAttestations.id, attestationId)),
      );
    });
    await withTenantContext(db, { orgId, userId: null }, async (tx) =>
      tx
        .update(impactAttestations)
        .set({ status: 'failed', error: '未設定簽章金鑰' })
        .where(eq(impactAttestations.id, attestationId)),
    );
    const own = await app.inject({
      method: 'GET',
      url: `/api/v1/impact/attestations/${attestationId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(own.json().status).toBe('failed');
    expect(own.json().error).toBe('未設定簽章金鑰');
  });
});
