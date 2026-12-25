import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useToast } from '@comclass/ui';
import type { Lesson, LessonImportStatus } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { LICENSE_LABELS, VISIBILITY_LABELS } from '../../lib/license-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { SystemCapabilityGate } from '../../components/ui/SystemCapabilitiesGate.js';
import { Card, PageTitleCard, Row, SectionHeader } from '../../components/ui/Card.js';
import { Chip } from '../../components/ui/Chip.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { EmptyState } from '../../components/ui/StateViews.js';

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

type LessonsTab = 'mine' | 'share' | 'market';

const IMPORT_MIME_BY_EXT: Record<string, string> = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};
const IMPORT_MAX_BYTES = 30 * 1024 * 1024;

const IMPORT_STATUS_LABELS: Record<string, string> = {
  uploading: '上傳中',
  queued: '排隊等待轉檔…',
  processing: '解析檔案內容中…',
  draft: '草案就緒',
  failed: '匯入失敗',
  applied: '已套用',
};

export function TeacherLessonsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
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

  const tabParam = searchParams.get('tab');
  const activeTab: LessonsTab =
    tabParam === 'share' || tabParam === 'market' ? tabParam : 'mine';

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
  }, []);

  useEffect(() => {
    if (activeTab !== 'market') return;
    const token = getToken();
    if (!token) return;
    void apiClient
      .listPublicLessons({ limit: 6 }, token)
      .then(setPublicLessons)
      .catch(() => undefined);
  }, [activeTab]);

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
      toast.show({ title: '已建立改編教案', variant: 'success' });
      navigate(`/teacher/lessons/${forked.id}/edit`);
    } catch (error) {
      toast.show({ title: '改編失敗', description: getErrorMessage(error), variant: 'error' });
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
      <div className="grid gap-6">
        <PageTitleCard
          role="teacher"
          badge="教師專屬空間"
          title="校內共備教案 × 108 課綱"
          action={
            <AppButton variant="primary" role="teacher" onClick={() => navigate('/teacher/lessons/new')}>
              建立教案
            </AppButton>
          }
        />

        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-title font-bold text-text-primary">延伸免費資源：班聯網 Learn Hub</p>
            <p className="mt-1 text-body text-text-secondary">
              校內教案管理與市集列表保留在下方；想找全台免費教案或快速把影片、簡報變成互動課，可前往班聯網 Learn Hub。
            </p>
          </div>
          {activeTab !== 'market' ? (
            <SystemCapabilityGate flag="learnHub">
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/hub"
                  className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  前往班聯網 Learn Hub 探索全台免費教案
                </Link>
                <Link
                  to="/hub/create"
                  className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-panel px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  15 秒把影片／簡報變互動課
                </Link>
              </div>
            </SystemCapabilityGate>
          ) : null}
        </Card>

        <div className="grid gap-4">
          {activeTab === 'mine' ? (
            <>
              <Card>
                <SectionHeader title="108 課綱檢索" />
                <p className="mt-1 text-body text-text-secondary">
                  輸入主題關鍵字，取得課綱條目建議（可貼入教案的課綱代碼）。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    aria-label="108 課綱關鍵詞"
                    className="min-h-12 min-w-64 flex-1 rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                    placeholder="例如：水循環、一元一次方程式"
                    value={curriculumQuery}
                    onChange={(event) => setCurriculumQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void searchCurriculum();
                    }}
                  />
                  <AppButton variant="secondary" onClick={() => void searchCurriculum()}>
                    檢索
                  </AppButton>
                </div>
                <div className="mt-3 grid gap-2">
                  {curriculumHits.map((hit) => (
                    <div key={hit.id} className="rounded-tile bg-surface-panel px-3 py-2">
                      <p className="text-title font-bold">
                        {hit.code} · {hit.subject} · {hit.stage}
                      </p>
                      <p className="mt-1 text-body text-text-secondary">{hit.text}</p>
                    </div>
                  ))}
                </div>
              </Card>

              <Card>
                <SectionHeader
                  title="舊檔轉教材"
                  action={
                    <label className="inline-flex min-h-12 cursor-pointer items-center rounded-control border border-border-control px-4 text-title font-semibold text-text-primary">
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
                  }
                />
                <p className="mt-1 text-body text-text-secondary">
                  PPTX／DOCX／PDF（上限 30MB、40 頁）。系統會自動轉檔並逐頁讀取投影片與內文，產生教案草案後由你確認套用，不覆蓋既有教案。
                </p>
                <p className="mt-2 text-meta text-text-secondary">
                  {importBusy
                    ? importStatus?.status === 'queued' || importStatus?.status === 'processing'
                      ? IMPORT_STATUS_LABELS[importStatus.status]
                      : `上傳中 ${importProgress}%`
                    : importStatus
                      ? `狀態：${IMPORT_STATUS_LABELS[importStatus.status] ?? importStatus.status}`
                      : '尚未匯入'}
                </p>
                {importStatus?.status === 'draft' && importStatus.draft ? (
                  <div className="mt-4 rounded-tile bg-surface-panel p-4">
                    <p className="text-title font-bold">
                      {importStatus.draft.title} · {importStatus.draft.subject} ·{' '}
                      {importStatus.draft.gradeBand}
                    </p>
                    <p className="mt-1 text-body text-text-secondary">
                      {importStatus.pageCount ?? importStatus.draft.ast.blocks.length} 頁 ·{' '}
                      {importStatus.draft.mode === 'ai' ? 'AI 解析' : '降級模板'}
                      {importStatus.draft.notes ? ` · ${importStatus.draft.notes}` : ''}
                    </p>
                    <ul className="mt-2 grid gap-1 text-body">
                      {importStatus.draft.ast.blocks.slice(0, 8).map((block) => (
                        <li key={block.id}>· {block.title}</li>
                      ))}
                      {importStatus.draft.ast.blocks.length > 8 ? (
                        <li>…另有 {importStatus.draft.ast.blocks.length - 8} 個教學活動</li>
                      ) : null}
                    </ul>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <AppButton
                        variant="primary"
                        role="teacher"
                        disabled={applying}
                        onClick={() => void applyImport()}
                      >
                        {applying ? '套用中…' : '套用為新教案'}
                      </AppButton>
                      <AppButton variant="ghost" onClick={() => setImportStatus(null)}>
                        捨棄草案
                      </AppButton>
                    </div>
                  </div>
                ) : null}
                {importStatus?.status === 'failed' ? (
                  <p
                    role="alert"
                    className="mt-3 rounded-tile bg-accent-warn-soft px-4 py-3 text-body font-semibold"
                  >
                    匯入失敗：{importStatus.error ?? '未知錯誤'}
                  </p>
                ) : null}
              </Card>

              <Card>
                <SectionHeader title="我的教案" />
                {lessons.length === 0 ? (
                  <EmptyState
                    title="還沒有教案"
                    description="先建立第一份教案，就可以開始備課與開課。"
                  />
                ) : (
                  <ul className="mt-3 grid gap-2">
                    {lessons.map((lesson) => (
                      <li key={lesson.id}>
                        <Row
                          title={lesson.title}
                          meta={
                            <span className="flex flex-wrap items-center gap-2">
                              <span>
                                {lesson.subject} · {lesson.gradeBand} · 版本 {lesson.version}
                              </span>
                              <Chip>{VISIBILITY_LABELS[lesson.visibility] ?? lesson.visibility}</Chip>
                              <Chip>{LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}</Chip>
                            </span>
                          }
                          trailing={
                            <>
                              <AppButton
                                variant="secondary"
                                onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit`)}
                              >
                                編輯
                              </AppButton>
                              <AppButton
                                variant="ghost"
                                disabled={busyId === lesson.id}
                                onClick={() => void duplicate(lesson.id)}
                              >
                                複製
                              </AppButton>
                            </>
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          ) : null}

          {activeTab === 'share' ? (
            <Card>
              <SectionHeader title="分享與授權" />
              <p className="mt-1 text-body text-text-secondary">
                這裡只顯示每份教案目前的公開範圍與授權條款；變更請到教案編輯器。
              </p>
              {lessons.length === 0 ? (
                <EmptyState title="還沒有教案" description="建立教案後就能設定分享範圍與授權。" />
              ) : (
                <ul className="mt-3 grid gap-2">
                  {lessons.map((lesson) => (
                    <li key={lesson.id}>
                      <Row
                        title={lesson.title}
                        meta={
                          <span className="flex flex-wrap items-center gap-2">
                            <Chip>{VISIBILITY_LABELS[lesson.visibility] ?? lesson.visibility}</Chip>
                            <Chip>{LICENSE_LABELS[lesson.contentLicense] ?? lesson.contentLicense}</Chip>
                          </span>
                        }
                        trailing={
                          <AppButton
                            variant="outline"
                            onClick={() => navigate(`/teacher/lessons/${lesson.id}/edit`)}
                          >
                            變更
                          </AppButton>
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {activeTab === 'market' ? (
            <Card>
              <SectionHeader title="校內共備教案" />
              <p className="mt-1 text-body text-text-secondary">
                這裡瀏覽本校或同實例老師公開分享的校內教案；若要跨校尋找全台免費教案與 15 秒做互動課，請使用上方班聯網 Learn Hub。
              </p>
              <SystemCapabilityGate flag="learnHub">
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    to="/hub"
                    className="inline-flex min-h-12 items-center justify-center rounded-control bg-accent-primary px-4 text-title font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    前往班聯網 Learn Hub 探索全台免費教案
                  </Link>
                  <Link
                    to="/hub/create"
                    className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-panel px-4 text-title font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    15 秒把影片／簡報變互動課
                  </Link>
                </div>
              </SystemCapabilityGate>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  aria-label="公開教案關鍵詞"
                  className="min-h-12 min-w-64 flex-1 rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                  placeholder="以標題關鍵詞搜尋公開教案"
                  value={publicQuery}
                  onChange={(event) => setPublicQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void searchPublicLessons();
                  }}
                />
                <AppButton
                  variant="secondary"
                  loading={publicBusy}
                  onClick={() => void searchPublicLessons()}
                >
                  搜尋公開教案
                </AppButton>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {publicLessons.length === 0 ? (
                  <EmptyState title="目前沒有公開教案" description="換個關鍵詞或稍後再試。" />
                ) : (
                  publicLessons.map((item) => (
                    <div
                      key={item.id}
                      className="min-w-0 overflow-hidden rounded-tile border border-border-subtle bg-surface-elevated"
                    >
                      <div className="flex h-[68px] items-center justify-between gap-2 bg-role-teacher-soft px-4">
                        <span className="text-meta font-bold text-role-teacher-strong">{item.subject}</span>
                        <Chip surface="elevated">{item.gradeBand}</Chip>
                      </div>
                      <div className="p-4">
                        <p className="text-title font-bold text-text-primary">{item.title}</p>
                        <p className="mt-1 text-meta text-text-secondary">
                          {LICENSE_LABELS[item.contentLicense] ?? item.contentLicense}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <AppButton
                            variant="outline"
                            onClick={() => navigate(`/teacher/lessons/${item.id}/edit`)}
                          >
                            預覽
                          </AppButton>
                          {item.contentLicense === 'all_rights_reserved' ? null : (
                            <AppButton
                              variant="primary"
                              role="teacher"
                              disabled={busyId === item.id}
                              onClick={() => void fork(item.id)}
                            >
                              複製並改編教案
                            </AppButton>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </RoleShell>
  );
}
