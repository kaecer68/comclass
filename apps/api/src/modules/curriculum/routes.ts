import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  CurriculumSearchQuerySchema,
  CurriculumSearchResponseSchema,
  createApiError,
} from '@comclass/contracts';
import type { CurriculumSearchQuery } from '@comclass/contracts';
import type { Database } from '@comclass/db';
import { requireAuth, requireTeacher } from '../auth/guard.js';
import type { EmbeddingClient } from '../ai/embeddings.js';
import { toVectorLiteral } from '../ai/embeddings.js';

export function registerCurriculumRoutes(
  app: FastifyInstance,
  deps: { db: Database; jwtSecret: string; embedding?: EmbeddingClient | null },
) {
  app.get('/api/v1/curriculum/search', async (request, reply) => {
    const auth = await requireAuth(request, deps.jwtSecret);
    requireTeacher(auth);
    const parsed = CurriculumSearchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply
        .status(400)
        .send(createApiError('VALIDATION_ERROR', '課綱檢索參數錯誤', request.id, parsed.error.issues));
    }
    const query = parsed.data as CurriculumSearchQuery;

    const vector = deps.embedding ? await deps.embedding.embed(query.q) : null;
    if (vector) {
      const literal = toVectorLiteral(vector);
      const rows = await deps.db.execute(sql`
        SELECT id, code, subject, stage, domain, text,
               1 - (embedding <=> ${sql.raw(`'${literal}'::vector`)}) AS score
        FROM curriculum_standards
        WHERE embedding IS NOT NULL
          ${query.subject ? sql`AND subject = ${query.subject}` : sql``}
          ${query.stage ? sql`AND stage = ${query.stage}` : sql``}
        ORDER BY embedding <=> ${sql.raw(`'${literal}'::vector`)}
        LIMIT ${query.limit}
      `);
      return reply.send(
        CurriculumSearchResponseSchema.parse({
          query: query.q,
          mode: 'vector',
          results: mapRows(rows),
        }),
      );
    }

    // 降級：pg_trgm 詞彙相似度（開發／測試無 embeddings 端點）
    const rows = await deps.db.execute(sql`
      SELECT id, code, subject, stage, domain, text,
             similarity(text, ${query.q}) AS score
      FROM curriculum_standards
      WHERE (
        text ILIKE '%' || ${query.q} || '%'
        OR code ILIKE ${query.q} || '%'
        OR similarity(text, ${query.q}) > 0.05
      )
        ${query.subject ? sql`AND subject = ${query.subject}` : sql``}
        ${query.stage ? sql`AND stage = ${query.stage}` : sql``}
      ORDER BY score DESC, code
      LIMIT ${query.limit}
    `);
    return reply.send(
      CurriculumSearchResponseSchema.parse({
        query: query.q,
        mode: 'lexical',
        results: mapRows(rows),
      }),
    );
  });
}

function mapRows(result: unknown) {
  const rows = (result as { rows?: Array<Record<string, unknown>> }).rows ?? [];
  return rows.map((row) => ({
    id: String(row.id),
    code: String(row.code),
    subject: String(row.subject),
    stage: String(row.stage),
    domain: row.domain === null || row.domain === undefined ? null : String(row.domain),
    text: String(row.text),
    score: Number(row.score ?? 0),
  }));
}
