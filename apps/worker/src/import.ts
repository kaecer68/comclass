import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { lessonImportJobs, withTenantContext, type Database } from '@comclass/db';
import { LessonImportDraftSchema, LessonASTSchema } from '@comclass/contracts';
import type { MediaObjectStore } from './processor.js';

export interface ImportDeps {
  db: Database;
  store: MediaObjectStore;
  aiBaseUrl?: string;
  aiApiKey?: string;
  visionModel?: string;
}

const MAX_PAGES = 40;
const CONCURRENCY = 3;
const OFFICE_TIMEOUT_MS = 60_000;
const LLM_TIMEOUT_MS = 60_000;
const LLM_MAX_TOKENS = 4096;
const IMPORT_SRC_PREFIX = 'import-src';

const OFFICE_MIMES = new Set([
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

function log(message: string) {
  console.log(`import: ${message}`);
}

export function runCommand(
  command: string,
  args: string[],
  timeoutMs: number,
): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: true,
    });
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, timeoutMs);
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-2000);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stderr });
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: String(error) });
    });
  });
}

function extensionForMime(mime: string): string {
  if (mime === 'application/pdf') return '.pdf';
  if (OFFICE_MIMES.has(mime)) return mime.includes('presentationml') ? '.pptx' : '.docx';
  return '.bin';
}

async function convertToPdf(inputPath: string, scratch: string, sofficeProfile: string) {
  const result = await runCommand(
    'soffice',
    [
      '--headless',
      '--norestore',
      `-env:UserInstallation=file://${sofficeProfile}`,
      '--convert-to',
      'pdf',
      '--outdir',
      scratch,
      inputPath,
    ],
    OFFICE_TIMEOUT_MS,
  );
  if (result.code !== 0) {
    throw new Error(`LibreOffice 轉檔失敗（code=${result.code}）：${result.stderr}`);
  }
  const base = path.basename(inputPath, path.extname(inputPath));
  return path.join(scratch, `${base}.pdf`);
}

async function renderPdfPages(pdfPath: string, scratch: string): Promise<string[]> {
  const outPrefix = path.join(scratch, 'page');
  const result = await runCommand(
    'pdftoppm',
    ['-png', '-r', '100', '-f', '1', '-l', String(MAX_PAGES), pdfPath, outPrefix],
    OFFICE_TIMEOUT_MS,
  );
  if (result.code !== 0) {
    throw new Error(`PDF 轉 PNG 失敗（code=${result.code}）：${result.stderr}`);
  }
  const files = (await readdir(scratch))
    .filter((name) => name.startsWith('page') && name.endsWith('.png'))
    .sort((a, b) => {
      const na = Number(a.match(/(\d+)\.png$/)?.[1] ?? 0);
      const nb = Number(b.match(/(\d+)\.png$/)?.[1] ?? 0);
      return na - nb;
    });
  return files.slice(0, MAX_PAGES).map((name) => path.join(scratch, name));
}

export interface PageDraft {
  title: string;
  subject: string;
  markdown: string;
  ok: boolean;
}

export async function draftPage(
  imagePath: string,
  pageNumber: number,
  deps: ImportDeps,
): Promise<PageDraft> {
  const fallback: PageDraft = {
    title: `第 ${pageNumber} 頁`,
    subject: '未分類',
    markdown: '（此頁待校對：AI 未回應或解析失敗，請教師補寫重點）',
    ok: false,
  };
  if (!deps.aiBaseUrl || !deps.visionModel) return fallback;
  try {
    const image = await readFile(imagePath);
    const dataUrl = `data:image/png;base64,${image.toString('base64')}`;
    const response = await fetch(`${deps.aiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(deps.aiApiKey ? { authorization: `Bearer ${deps.aiApiKey}` } : {}),
      },
      body: JSON.stringify({
        model: deps.visionModel,
        max_tokens: LLM_MAX_TOKENS,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: [
                  '這是教材的一頁。請用臺灣正體中文（繁體）整理成講義草稿。',
                  '只輸出 JSON：{"title":"此頁標題","subject":"科目","markdown":"重點整理，可用 Markdown 列點"}。',
                  '不得出現簡體字；若此頁無文字內容，請描述圖片重點。',
                ].join(''),
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200);
      log(`第 ${pageNumber} 頁 LLM 非 200（${response.status}）：${detail || '無回應內容'}`);
      return fallback;
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
    };
    const choice = payload.choices?.[0];
    const content = choice?.message?.content ?? '';
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) {
      log(
        `第 ${pageNumber} 頁 LLM 非 JSON（finish_reason=${choice?.finish_reason ?? 'unknown'}）：${content.slice(0, 120)}`,
      );
      return fallback;
    }
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    const title = typeof parsed.title === 'string' ? parsed.title.trim().slice(0, 60) : '';
    const subject = typeof parsed.subject === 'string' ? parsed.subject.trim().slice(0, 40) : '';
    const markdown = typeof parsed.markdown === 'string' ? parsed.markdown.trim() : '';
    if (!title || !markdown) return fallback;
    return { title, subject: subject || '未分類', markdown: markdown.slice(0, 4000), ok: true };
  } catch (error) {
    log(`第 ${pageNumber} 頁 LLM 失敗：${String(error).slice(0, 200)}`);
    return fallback;
  }
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function pull(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]!, index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => pull()));
  return results;
}

async function tenant<T>(
  deps: ImportDeps,
  orgId: string,
  fn: (tx: Parameters<Parameters<typeof withTenantContext>[2]>[0]) => Promise<T>,
): Promise<T> {
  return withTenantContext(deps.db, { orgId, userId: null }, fn) as Promise<T>;
}

export async function processImportJob(orgId: string, jobId: string, deps: ImportDeps): Promise<void> {
  const rows = await tenant(deps, orgId, async (tx) =>
    tx.select().from(lessonImportJobs).where(eq(lessonImportJobs.id, jobId)).limit(1),
  );
  const job = rows[0];
  if (!job) {
    log(`工作 ${jobId} 不存在，略過`);
    return;
  }
  const scratch = path.join(tmpdir(), `import-${jobId}`);
  const sofficeProfile = path.join(tmpdir(), `lo-${jobId}`);
  try {
    await tenant(deps, orgId, async (tx) =>
      tx
        .update(lessonImportJobs)
        .set({ status: 'processing', updatedAt: new Date() })
        .where(eq(lessonImportJobs.id, jobId)),
    );

    const source = await deps.store.getObject(`${IMPORT_SRC_PREFIX}/${jobId}`);
    await mkdir(scratch, { recursive: true });
    await mkdir(sofficeProfile, { recursive: true });
    const inputPath = path.join(scratch, `source${extensionForMime(job.mimeType)}`);
    await writeFile(inputPath, Buffer.from(source));

    let pdfPath = inputPath;
    if (OFFICE_MIMES.has(job.mimeType)) {
      pdfPath = await convertToPdf(inputPath, scratch, sofficeProfile);
    }
    const pageFiles = await renderPdfPages(pdfPath, scratch);
    if (pageFiles.length === 0) throw new Error('PDF 沒有任何頁面');

    const pageDrafts = await mapWithConcurrency(pageFiles, CONCURRENCY, (file, index) =>
      draftPage(file, index + 1, deps),
    );
    const aiPages = pageDrafts.filter((page) => page.ok).length;
    const subject = pageDrafts.find((page) => page.ok && page.subject !== '未分類')?.subject ?? '未分類';
    const ast = LessonASTSchema.parse({
      schemaVersion: 1,
      blocks: pageDrafts.map((page, index) => ({
        id: randomUUID(),
        type: 'presentation',
        phase: 'in_class',
        order: index,
        title: page.title,
        curriculumCodes: [],
        payload: { slides: [{ id: randomUUID(), title: page.title, markdown: page.markdown }] },
      })),
    });
    const draft = LessonImportDraftSchema.parse({
      title: job.filename.replace(/\.[^.]+$/, '').slice(0, 60) || pageDrafts[0]?.title || '匯入教案',
      subject,
      gradeBand: '國中',
      ast,
      mode: aiPages > 0 ? 'ai' : 'fallback',
      notes: `共 ${pageDrafts.length} 頁，AI 解析 ${aiPages} 頁；未解析頁已標記待校對。`,
    });

    await tenant(deps, orgId, async (tx) =>
      tx
        .update(lessonImportJobs)
        .set({
          status: 'draft',
          pageCount: pageDrafts.length,
          draft: draft as unknown as Record<string, unknown>,
          error: null,
          updatedAt: new Date(),
        })
        .where(eq(lessonImportJobs.id, jobId)),
    );
    await deps.store.deleteObject(`${IMPORT_SRC_PREFIX}/${jobId}`);
    log(`工作 ${jobId} 完成草案（${pageDrafts.length} 頁，AI ${aiPages} 頁）`);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error).slice(0, 500);
    log(`工作 ${jobId} 失敗：${message}`);
    await tenant(deps, orgId, async (tx) =>
      tx
        .update(lessonImportJobs)
        .set({ status: 'failed', error: message, updatedAt: new Date() })
        .where(eq(lessonImportJobs.id, jobId)),
    ).catch(() => undefined);
    await deps.store.deleteObject(`${IMPORT_SRC_PREFIX}/${jobId}`).catch(() => undefined);
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
    await rm(sofficeProfile, { recursive: true, force: true }).catch(() => undefined);
  }
}
