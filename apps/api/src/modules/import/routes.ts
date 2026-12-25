import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  LessonImportChunkParamsSchema,
  LessonImportInitSchema,
  LessonImportStatusSchema,
  LessonASTSchema,
  LessonImportAllowedMimeTypes,
  createApiError,
} from '@comclass/contracts';
import type { LessonImportInitInput, LessonImportStatus } from '@comclass/contracts';
import { lessonImportJobs, lessons, withTenantContext } from '@comclass/db';
import type { Database } from '@comclass/db';
import { AppError } from '../../errors.js';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { AuthClaims } from '../auth/jwt.js';
import type { MediaService } from '../media/service.js';

export const IMPORT_CHUNK_SIZE = 512 * 1024;
export const IMPORT_MAX_BYTES = 30 * 1024 * 1024;

const ImportIdParamsSchema = z.object({ id: z.string().uuid() });

const IMPORT_TMP_PREFIX = 'import-tmp';
const IMPORT_SRC_PREFIX = 'import-src';

function ensureImportMimeAllowed(mime: string): void {
  if (!(LessonImportAllowedMimeTypes as readonly string[]).includes(mime)) {
    throw new AppError('VALIDATION_ERROR', '僅支援 PPTX／DOCX／PDF', 400);
  }
}

/** 依檔頭驗證 magic bytes：PDF 需 %PDF；OOXML 需 ZIP（PK\x03\x04）且含 Content_Types。 */
/** 依檔頭驗證 magic bytes：PDF 需 %PDF；OOXML 需 ZIP 且整份檔含 [Content_Types].xml 與對應目錄。 */
function checkMagic(bytes: Buffer, mime: string): boolean {
  if (bytes.length < 4) return false;
  if (mime === 'application/pdf') {
    return bytes.subarray(0, 4).toString('latin1') === '%PDF';
  }
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (!zip) return false;
  if (!bytes.includes(Buffer.from('[Content_Types].xml'))) return false;
  if (mime.includes('presentationml')) return bytes.includes(Buffer.from('ppt/'));
  if (mime.includes('wordprocessingml')) return bytes.includes(Buffer.from('word/'));
  return false;
}

function toStatus(row: {
  id: string;
  filename: string;
  status: 'uploading' | 'queued' | 'processing' | 'draft' | 'failed' | 'applied';
  error: string | null;
  pageCount: number | null;
  draft: unknown;
}): LessonImportStatus {
  const draft =
    row.draft && typeof row.draft === 'object'
      ? LessonImportStatusSchema.shape.draft.safeParse(row.draft)
      : null;
  return {
    id: row.id,
    filename: row.filename,
    status: row.status,
    error: row.error,
    pageCount: row.pageCount,
    draft: draft?.success ? draft.data : null,
  };
}

export function registerImportRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    jwtSecret: string;
    media: MediaService;
    enqueueImport: (orgId: string, jobId: string) => Promise<void>;
  },
) {
  async function findOwnedJob(auth: AuthClaims, id: string) {
    const rows = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .select()
          .from(lessonImportJobs)
          .where(
            and(
              eq(lessonImportJobs.id, id),
              eq(lessonImportJobs.orgId, auth.orgId),
              eq(lessonImportJobs.userId, auth.sub),
            ),
          )
          .limit(1),
    );
    const row = rows[0];
    if (!row) throw new AppError('NOT_FOUND', '找不到匯入工作', 404);
    return row;
  }

  app.post('/api/v1/lessons/imports', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const parsed = LessonImportInitSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '匯入參數錯誤', request.id, parsed.error.issues));
    }
    const input = parsed.data as LessonImportInitInput;
    ensureImportMimeAllowed(input.mimeType);
    const id = randomUUID();
    await withTenantContext(deps.db, { orgId: auth.orgId, userId: auth.sub }, async (tx) => {
      await tx.insert(lessonImportJobs).values({
        id,
        orgId: auth.orgId,
        userId: auth.sub,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        status: 'uploading',
      });
    });
    return reply.status(201).send({
      id,
      chunkSize: IMPORT_CHUNK_SIZE,
      maxBytes: IMPORT_MAX_BYTES,
    });
  });

  // 分片為 application/octet-stream（content type parser 於 field 路由註冊）
  app.put(
    '/api/v1/lessons/imports/:id/chunks/:offset',
    { schema: { params: LessonImportChunkParamsSchema } },
    async (request, reply) => {
      const auth = await requireAuth(request, deps.jwtSecret);
      requireTeacher(auth);
      const { id, offset } = request.params as { id: string; offset: number };
      const row = await findOwnedJob(auth, id);
      if (row.status !== 'uploading') {
        throw new AppError('CONFLICT', '此匯入工作已結束上傳', 409);
      }
      const body = request.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        throw new AppError('VALIDATION_ERROR', '分片內容為空', 400);
      }
      if (body.length > IMPORT_CHUNK_SIZE) {
        throw new AppError('VALIDATION_ERROR', '分片過大', 400);
      }
      if (offset + body.length > row.sizeBytes || offset + body.length > IMPORT_MAX_BYTES) {
        throw new AppError('VALIDATION_ERROR', '檔案超過大小上限', 400);
      }
      await deps.media.putTempObject({
        key: `${IMPORT_TMP_PREFIX}/${id}/${String(offset).padStart(12, '0')}`,
        body,
      });
      return reply.send({ receivedBytes: offset + body.length });
    },
  );

  app.post(
    '/api/v1/lessons/imports/:id/finalize',
    { schema: { params: ImportIdParamsSchema } },
    async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const { id } = request.params as { id: string };
    const row = await findOwnedJob(auth, id);
    if (row.status !== 'uploading') {
      return reply.send(toStatus(row));
    }
    const keys = (await deps.media.listTempKeys(`${IMPORT_TMP_PREFIX}/${id}/`)).sort();
    const chunks: Buffer[] = [];
    for (const key of keys) {
      chunks.push(await deps.media.getTempObject(key));
    }
    const assembled = Buffer.concat(chunks);
    if (assembled.length === 0) {
      throw new AppError('VALIDATION_ERROR', '沒有收到任何檔案內容', 400);
    }
    if (assembled.length > IMPORT_MAX_BYTES) {
      throw new AppError('VALIDATION_ERROR', '檔案超過大小上限', 400);
    }
    if (assembled.length !== row.sizeBytes) {
      await deps.media.deleteTempObjects(`${IMPORT_TMP_PREFIX}/${id}/`);
      throw new AppError('VALIDATION_ERROR', '分片不齊，檔案長度與宣告不符', 400);
    }
    if (!checkMagic(assembled, row.mimeType)) {
      await deps.media.deleteTempObjects(`${IMPORT_TMP_PREFIX}/${id}/`);
      throw new AppError('VALIDATION_ERROR', '檔案格式與副檔名不符', 400);
    }
    await deps.media.putTempObject({ key: `${IMPORT_SRC_PREFIX}/${id}`, body: assembled });
    await deps.media.deleteTempObjects(`${IMPORT_TMP_PREFIX}/${id}/`);
    const updated = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) =>
        tx
          .update(lessonImportJobs)
          .set({ status: 'queued', updatedAt: new Date() })
          .where(eq(lessonImportJobs.id, id))
          .returning(),
    );
    await deps.enqueueImport(auth.orgId, id);
    return reply.send(toStatus(updated[0]!));
    },
  );

  app.get(
    '/api/v1/lessons/imports/:id',
    { schema: { params: ImportIdParamsSchema } },
    async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const { id } = request.params as { id: string };
    const row = await findOwnedJob(auth, id);
    return reply.send(toStatus(row));
    },
  );

  app.post(
    '/api/v1/lessons/imports/:id/apply',
    { schema: { params: ImportIdParamsSchema } },
    async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const { id } = request.params as { id: string };
    const outcome = await withTenantContext(
      deps.db,
      { orgId: auth.orgId, userId: auth.sub },
      async (tx) => {
        // 原子化：只有 draft 且屬於本人者能轉 applied（防併發連點重複建課）
        const updated = await tx
          .update(lessonImportJobs)
          .set({ status: 'applied', updatedAt: new Date() })
          .where(
            and(
              eq(lessonImportJobs.id, id),
              eq(lessonImportJobs.orgId, auth.orgId),
              eq(lessonImportJobs.userId, auth.sub),
              eq(lessonImportJobs.status, 'draft'),
            ),
          )
          .returning();
        const row = updated[0];
        if (!row) return { conflict: true as const };

        const parsed = LessonImportStatusSchema.shape.draft.safeParse(row.draft);
        if (!parsed.success || !parsed.data) {
          throw new AppError('VALIDATION_ERROR', '草案內容無效', 400);
        }
        const draft = parsed.data;
        const ast = LessonASTSchema.parse(draft.ast);
        const inserted = await tx
          .insert(lessons)
          .values({
            orgId: auth.orgId,
            authorId: auth.sub,
            title: draft.title.slice(0, 120),
            subject: draft.subject.slice(0, 40),
            gradeBand: draft.gradeBand.slice(0, 20),
            visibility: 'private',
            contentLicense: 'cc_by_sa',
            astJson: ast,
          })
          .returning();
        const lesson = inserted[0];
        if (!lesson) throw new AppError('INTERNAL_ERROR', '建立教案失敗', 500);
        return { lessonId: lesson.id };
      },
    );
    if ('conflict' in outcome) {
      throw new AppError('CONFLICT', '草案尚未就緒或已套用', 409);
    }
    return reply.status(201).send({ lessonId: outcome.lessonId });
  });
}
