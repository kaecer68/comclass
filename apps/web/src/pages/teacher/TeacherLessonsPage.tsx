import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import type { Lesson, LessonImportStatus } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { RoleShell } from '../../components/RoleShell.js';

const LICENSE_LABELS: Record<string, string> = {
  cc_by: 'CC BY',
  cc_by_sa: 'CC BY-SA',
  cc_by_nc_sa: 'CC BY-NC-SA',
  all_rights_reserved: '保留所有權利',
};

interface CurriculumHit {
  id: string;
  code: string;
  subject: string;
  stage: string;
  domain: string | null;
  text: string;
  score: number;
}

interface PublicLesson {
  id: string;
  title: string;
  subject: string;
  gradeBand: string;
  contentLicense: 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'all_rights_reserved';
  forkedFromId: string | null;
  version: number;
  updatedAt: string;
}

const IMPORT_MIME_BY_EXT: Record<string, string> = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};
const IMPORT_MAX_BYTES = 30 * 1024 * 1024;

const IMPORT_STATUS_LABELS: Record<string, string> = {
  uploading: '上傳中',
  queued: '排隊等待轉檔…',
  processing: '轉檔與切片中…',
  draft: '草案就緒',
  failed: '匯入失敗',
  applied: '已套用',
};

export function TeacherLessonsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [curriculumQuery, setCurriculumQuery] = useState('');
  const [curriculumHits, setCurriculumHits] = useState<CurriculumHit[]>([]);
  const [publicLessons, setPublicLessons] = useState<PublicLesson[]>([]);
  const [publicQuery, setPublicQuery] = useState('');
  const [publicBusy, setPublicBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importStatus, setImportStatus] = useState<LessonImportStatus | null>(null);
  const importAbortRef = useRef(false);

  useEffect(() => {
    importAbortRef.current = false;
    return () => {
      importAbortRef.current = true;
    };
  }, []);

  async function load() {
    const token = getToken();
    if (!token) return;
    try {
      setLessons(await apiClient.listLessons(token));
    } catch (error) {
      toast.show({ title: '載入教案失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  useEffect(() => {
    void load();
    const token = getToken();
    if (!token) return;
    void apiClient
      .listPublicLessons({ limit: 6 }, token)
      .then(setPublicLessons)
      .catch(() => undefined);
  }, []);

  async function searchCurriculum() {
    const token = getToken();
    const q = curriculumQuery.trim();
    if (!token || !q) return;
    try {
      const result = await apiClient.searchCurriculum({ q, limit: 5 }, token);
      setCurriculumHits(result.results);
      if (result.results.length === 0) {
        toast.show({ title: '沒有符合的課綱條目', variant: 'error' });
      }
    } catch (error) {
      toast.show({ title: '課綱檢索失敗', description: getErrorMessage(error), variant: 'error' });
    }
  }

  async function handleImportFile(file: File) {
    const token = getToken();
    if (!token) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const mimeType = IMPORT_MIME_BY_EXT[ext];
    if (!mimeType) {
      toast.show({ title: '僅支援 PPTX／DOCX／PDF', variant: 'error' });
      return;
    }
    if (file.size > IMPORT_MAX_BYTES) {
      toast.show({ title: '檔案超過 30MB 上限', variant: 'error' });
      return;
    }
    setImportBusy(true);
    setImportProgress(0);
    setImportStatus(null);
    try {
      const init = await apiClient.initLessonImport(
        { filename: file.name, mimeType, sizeBytes: file.size },
        token,
      );
      let offset = 0;
      while (offset < file.size) {
        const chunk = file.slice(offset, Math.min(offset + init.chunkSize, file.size));
        await apiClient.uploadLessonImportChunk(init.id, offset, chunk, token);
        offset += chunk.size;
        setImportProgress(Math.min(100, Math.round((offset / file.size) * 100)));
      }
      await apiClient.finalizeLessonImport(init.id, token);
      let settled = false;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        if (importAbortRef.current) return;
        const status = await apiClient.getLessonImport(init.id, token);
        setImportStatus(status);
        if (status.status === 'draft' || status.status === 'failed') {
          settled = true;
          break;
        }
      }
      if (!settled && !importAbortRef.current) {
        toast.show({ title: '轉檔逾時', description: '請稍後重新整理查看，或重新匯入', variant: 'error' });
      }
    } catch (error) {
      toast.show({ title: '匯入失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setImportBusy(false);
    }
  }

  async function applyImport() {
    const token = getToken();
    if (!token || !importStatus || applying) return;
    setApplying(true);
    try {
      const result = await apiClient.applyLessonImport(importStatus.id, token);
      toast.show({ title: '草案已套用為新教案', variant: 'success' });
      navigate(`/teacher/lessons/${result.lessonId}/edit`);
    } catch (error) {
      toast.show({ title: '套用失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setApplying(false);
    }
  }

  async function searchPublicLessons() {
    const token = getToken();
    if (!token) return;
    setPublicBusy(true);
    try {
      setPublicLessons(
        await apiClient.listPublicLessons(
          { q: publicQuery.trim() || undefined, limit: 12 },
          token,
        ),
      );
    } catch (error) {
      toast.show({ title: '載入公開教案失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setPublicBusy(false);
    }
  }

  async function fork(id: string) {
    const token = getToken();
    if (!token) return;
    setBusyId(id);
    try {
      const forked = await apiClient.forkLesson(id, {}, token);
      toast.show({ title: '已建立衍生教案', variant: 'success' });
      navigate(`/teacher/lessons/${forked.id}/edit`);
    } catch (error) {
      toast.show({ title: '衍生失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  async function duplicate(id: string) {
    const token = getToken();
    if (!token) return;
    setBusyId(id);
    try {
      await apiClient.duplicateLesson(id, token);
      toast.show({ title: '已建立教案副本', variant: 'success' });
      await load();
    } catch (error) {
      toast.show({ title: '複製失敗', description: getErrorMessage(error), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">教師工作台</p>
          <h1 className="mt-1 text-3xl font-bold">教案庫</h1>
          <Button className="mt-4 min-h-12" onClick={() => navigate('/teacher/lessons/new')}>
            建立新教案
          </Button>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">108 課綱檢索</h2>
          <p className="mt-1 text-sm text-text-secondary">
            輸入主題關鍵字，取得課綱條目建議（可貼入教案的課綱代碼）。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              className="min-h-12 min-w-64 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              placeholder="例如：水循環、一元一次方程式"
              value={curriculumQuery}
              onChange={(event) => setCurriculumQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void searchCurriculum();
              }}
            />
            <Button className="min-h-12" onClick={() => void searchCurriculum()}>
              檢索
            </Button>
          </div>
          <div className="mt-3 grid gap-2">
            {curriculumHits.map((hit) => (
              <div key={hit.id} className="rounded-xl bg-surface-panel px-3 py-2">
                <p className="text-sm font-bold">
                  {hit.code} · {hit.subject} · {hit.stage}
                </p>
                <p className="mt-1 text-sm text-text-secondary">{hit.text}</p>
              </div>
            ))}
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">公開教案庫</h2>
          <p className="mt-1 text-sm text-text-secondary">
            依授權條款可衍生（Fork）的社群教案；衍生後為你機構的私有副本並保留溯源。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              aria-label="公開教案關鍵詞"
              className="min-h-12 min-w-64 flex-1 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              placeholder="以標題關鍵詞搜尋公開教案"
              value={publicQuery}
              onChange={(event) => setPublicQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void searchPublicLessons();
              }}
            />
            <Button variant="secondary" className="min-h-12" onClick={() => void searchPublicLessons()} disabled={publicBusy}>
              {publicBusy ? '搜尋中…' : '搜尋公開教案'}
            </Button>
          </div>
          <div className="mt-3 grid gap-2">
            {publicLessons.length === 0 ? (
              <p className="text-sm text-text-secondary">目前沒有公開教案。</p>
            ) : (
              publicLessons.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-panel px-3 py-2"
                >
                  <div>
                    <p className="font-semibold">{item.title}</p>
                    <p className="text-sm text-text-secondary">
                      {item.subject} · {item.gradeBand} · {LICENSE_LABELS[item.contentLicense] ?? item.contentLicense}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    disabled={busyId === item.id || item.contentLicense === 'all_rights_reserved'}
                    onClick={() => void fork(item.id)}
                  >
                    衍生此教案
                  </Button>
                </div>
              ))
            )}
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <h2 className="text-xl font-bold">匯入舊教案</h2>
          <p className="mt-1 text-sm text-text-secondary">
            PPTX／DOCX／PDF（上限 30MB、40 頁）。worker 於容器內轉檔與多模態切片，產出 AST 草案後由你確認套用，不覆蓋既有教案。
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="min-h-12 cursor-pointer rounded-xl border border-border-subtle bg-surface-canvas px-4 py-3 text-sm font-semibold">
              選擇檔案
              <input
                type="file"
                accept=".pptx,.docx,.pdf"
                className="sr-only"
                disabled={importBusy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleImportFile(file);
                  event.target.value = '';
                }}
              />
            </label>
            <span className="text-sm text-text-secondary">
              {importBusy
                ? importStatus?.status === 'queued' || importStatus?.status === 'processing'
                  ? IMPORT_STATUS_LABELS[importStatus.status]
                  : `上傳中 ${importProgress}%`
                : importStatus
                  ? `狀態：${IMPORT_STATUS_LABELS[importStatus.status] ?? importStatus.status}`
                  : '尚未匯入'}
            </span>
          </div>
          {importStatus?.status === 'draft' && importStatus.draft ? (
            <div className="mt-4 rounded-xl bg-surface-panel p-4">
              <p className="font-semibold">
                {importStatus.draft.title} · {importStatus.draft.subject} · {importStatus.draft.gradeBand}
              </p>
              <p className="mt-1 text-sm text-text-secondary">
                {importStatus.pageCount ?? importStatus.draft.ast.blocks.length} 頁 ·{' '}
                {importStatus.draft.mode === 'ai' ? 'AI 解析' : '降級模板'}
                {importStatus.draft.notes ? ` · ${importStatus.draft.notes}` : ''}
              </p>
              <ul className="mt-2 grid gap-1 text-sm">
                {importStatus.draft.ast.blocks.slice(0, 8).map((block) => (
                  <li key={block.id}>· {block.title}</li>
                ))}
                {importStatus.draft.ast.blocks.length > 8 ? (
                  <li>…另有 {importStatus.draft.ast.blocks.length - 8} 個積木</li>
                ) : null}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button className="min-h-12" disabled={applying} onClick={() => void applyImport()}>
                  {applying ? '套用中…' : '套用為新教案'}
                </Button>
                <Button variant="ghost" className="min-h-12" onClick={() => setImportStatus(null)}>
                  捨棄草案
                </Button>
              </div>
            </div>
          ) : null}
          {importStatus?.status === 'failed' ? (
            <p className="mt-3 rounded-xl bg-surface-panel px-4 py-3 text-sm font-semibold">
              匯入失敗：{importStatus.error ?? '未知錯誤'}
            </p>
          ) : null}
        </GlassPanel>

        <div className="grid gap-3">
          {lessons.map((lesson) => (
            <GlassPanel key={lesson.id} className="rounded-2xl p-5">
              <h2 className="text-xl font-bold">{lesson.title}</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {lesson.subject} · {lesson.gradeBand} · 版本 {lesson.version} ·{' '}
                {LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}
                {lesson.forkedFromId ? ' · 衍生教案' : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" className="min-h-12" onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit`)}>
                  編輯
                </Button>
                <Button variant="ghost" className="min-h-12" disabled={busyId === lesson.id} onClick={() => void duplicate(lesson.id)}>
                  複製
                </Button>
                <Button className="min-h-12" onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit?launch=1`)}>
                  開課
                </Button>
              </div>
            </GlassPanel>
          ))}
        </div>
      </div>
    </RoleShell>
  );
}
