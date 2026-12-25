import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { validateHubEmbedUrl } from '@comclass/contracts';
import { HubShell, useHubAuth } from '../../components/hub/HubShell.js';
import { Modal } from '../../components/ui/Modal.js';
import {
  HubApiError,
  hubApi,
  type HubResourceDetail,
} from '../../lib/hub-api-client.js';

const LICENSE_LABELS: Record<string, string> = {
  cc_by: 'CC BY 4.0',
  cc_by_sa: 'CC BY-SA 4.0',
  cc_by_nc_sa: 'CC BY-NC-SA 4.0',
  cc0: 'CC0',
  external_embed_only: '外部公開來源連結',
  all_rights_reserved: '作者保留權利',
};
const TRUST_LABELS: Record<string, string> = {
  peer_verified: '同儕檢核認證',
  classroom_tested: '教師實戰採用',
  ai_draft: 'AI 輔助草稿',
};
const HARDWARE_LABELS: Record<string, string> = {
  projector_only: '免平板純投影',
  student_tablets: '需生生用平板',
  self_paced: '在家自學',
};
const FIT_LABELS: Array<{ value: 'remedial' | 'general' | 'advanced'; label: string }> = [
  { value: 'remedial', label: '需要補強' },
  { value: 'general', label: '一般班級' },
  { value: 'advanced', label: '進階延伸' },
];

function HubDetailPageContent() {
  const { id = '' } = useParams();
  const toast = useToast();
  const { user, openAuth } = useHubAuth();
  const [detail, setDetail] = useState<HubResourceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [completed, setCompleted] = useState<string[]>([]);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [flashcardCsv, setFlashcardCsv] = useState('');
  const [flashcardResult, setFlashcardResult] = useState<Array<{ front: string; back: string }>>([]);
  const [studyText, setStudyText] = useState('');
  const [parsedBlocks, setParsedBlocks] = useState<Array<Record<string, unknown>>>([]);
  const [exportLinks, setExportLinks] = useState<string[]>([]);
  const [mediaMessage, setMediaMessage] = useState<string | null>(null);
  const [easeScore, setEaseScore] = useState(5);
  const [fitLevel, setFitLevel] = useState<'remedial' | 'general' | 'advanced'>('general');
  const [adopted, setAdopted] = useState(true);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);
  const [reportEmail, setReportEmail] = useState('');
  const [reportName, setReportName] = useState('');
  const [reportDetail, setReportDetail] = useState('');
  const [reportCaseType, setReportCaseType] = useState('copyright');
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    if (!id) return;
    setLoading(true);
    setError(null);
    setGone(false);
    try {
      const result = await hubApi.getResource(id);
      setDetail(result);
    } catch (cause) {
      if (cause instanceof HubApiError && cause.status === 410) {
        setGone(true);
      } else {
        setError(cause instanceof Error ? cause.message : '目前無法載入這份資源');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  const latestVersion = detail?.latestVersion ?? null;
  const embedUrl = typeof latestVersion?.embedUrl === 'string' ? latestVersion.embedUrl : null;
  const resource = detail?.resource;
  const checkpoints = detail?.checkpoints ?? [];
  const embedValidation = embedUrl ? validateHubEmbedUrl(embedUrl) : null;
  const safeEmbedUrl = embedValidation?.ok ? embedUrl : null;
  const externalEmbedHref = embedUrl && /^https?:\/\//i.test(embedUrl) ? embedUrl : null;
  const snapshot = (latestVersion?.snapshot ?? {}) as Record<string, unknown>;
  const slides = useMemo(() => {
    const blocks = Array.isArray(snapshot.blocks) ? (snapshot.blocks as Array<Record<string, unknown>>) : [];
    const found: Array<{ title: string; markdown: string }> = [];
    for (const block of blocks) {
      const payload = (block.payload ?? {}) as Record<string, unknown>;
      if (Array.isArray(payload.slides)) {
        for (const slide of payload.slides as Array<Record<string, unknown>>) {
          if (typeof slide.markdown === 'string') {
            found.push({ title: String(slide.title ?? block.title ?? ''), markdown: slide.markdown });
          }
        }
      }
    }
    return found;
  }, [snapshot]);

  async function saveToBag() {
    if (!user) {
      openAuth('login');
      return;
    }
    try {
      await hubApi.saveBookmark({ resourceId: id, tagLabel: '想用的教案', tagColor: 'green' });
      toast.show({ title: '已收進備課袋', variant: 'success' });
    } catch (cause) {
      toast.show({
        title: '收藏失敗',
        description: cause instanceof Error ? cause.message : '請稍後再試',
        variant: 'error',
      });
    }
  }

  async function copyToClass() {
    if (!detail?.latestVersion?.id) return;
    setSubmitting(true);
    try {
      await hubApi.bridgeFork({ hubVersionId: String(detail.latestVersion.id) });
      toast.show({ title: '已複製到我的班級使用', description: '可到教師工作台的教案草稿繼續編輯。', variant: 'success' });
    } catch (cause) {
      toast.show({
        title: '複製失敗',
        description: cause instanceof Error ? cause.message : '請稍後再試',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function completeCheckpoint(checkpointId: string, value?: string) {
    if (value !== undefined) setAnswers((current) => ({ ...current, [checkpointId]: value }));
    const next = [...new Set([...completed, checkpointId])];
    setCompleted(next);
    if (user) {
      await hubApi
        .saveProgress(id, { completedCheckpoints: next, notesText: notes, watchedSeconds: 0 })
        .catch(() => undefined);
    }
  }

  async function exportSources() {
    try {
      const result = await hubApi.notebooklmExport(id);
      const markdown = result.markdown ?? result.lessonSourcesMarkdown ?? '';
      const links = result.referenceLinks ?? [];
      setExportLinks(links);
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'lesson-sources.md';
      anchor.click();
      URL.revokeObjectURL(url);
      toast.show({ title: '已下載教案來源包', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '下載失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function importFlashcards() {
    if (!flashcardCsv.trim()) return;
    try {
      const result = await hubApi.importFlashcards(flashcardCsv);
      setFlashcardResult(result.cards ?? []);
      toast.show({ title: `已轉換 ${result.cards?.length ?? 0} 張閃卡`, variant: 'success' });
    } catch (cause) {
      toast.show({ title: '閃卡匯入失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function parseStudyText() {
    if (!studyText.trim()) return;
    try {
      const result = await hubApi.parseText(studyText, resource?.title);
      setParsedBlocks(result.blocks ?? []);
      toast.show({ title: `已解析成 ${result.blocks?.length ?? 0} 個課堂積木`, variant: 'success' });
    } catch (cause) {
      toast.show({ title: '文字解析失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function uploadAudio(file: File | undefined) {
    if (!file || !latestVersion?.id) return;
    try {
      const init = await hubApi.mediaInit({
        versionId: String(latestVersion.id),
        assetType: 'audio_overview',
        filename: file.name,
        contentType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
      });
      try {
        await hubApi.mediaUpload(init.assetId, file, file.type || 'audio/mpeg');
      } catch (cause) {
        setMediaMessage('語音檔上傳失敗，請確認網路與檔案後再試。');
        toast.show({
          title: '語音上傳失敗',
          description: cause instanceof Error ? cause.message : '請確認網路與檔案後再試',
          variant: 'error',
        });
        return;
      }
      await hubApi.mediaFinalize({ assetId: init.assetId, originalKey: init.originalKey });
      setMediaMessage('語音檔已送出安全檢查，通過後即可在課堂使用。');
      toast.show({ title: '已上傳語音導覽', variant: 'success' });
    } catch (cause) {
      setMediaMessage('語音上傳失敗，請確認網路與檔案後再試。');
      toast.show({ title: '語音上傳失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function submitReview() {
    if (!user) {
      openAuth('login');
      return;
    }
    try {
      const result = await hubApi.createReview(id, {
        easeScore,
        fitLevel,
        classroomNote: '',
        verifiedAdopted: adopted,
      });
      setReviewMessage(`已送出評價，目前認證：${TRUST_LABELS[result.trustTier] ?? result.trustTier}`);
      toast.show({ title: '已送出實戰評價', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '評價送出失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function submitReport() {
    if (!reportEmail.trim() || !reportName.trim() || !reportDetail.trim()) return;
    try {
      await hubApi.submitTakedownNotice({
        resourceId: id,
        versionId: typeof latestVersion?.id === 'string' ? latestVersion.id : undefined,
        caseType: reportCaseType as 'copyright' | 'privacy_student' | 'child_safety' | 'broken_link',
        reporterEmail: reportEmail.trim(),
        reporterName: reportName.trim(),
        claimDetail: reportDetail.trim(),
        goodFaithDeclaration: true,
      });
      setReportOpen(false);
      setReportDetail('');
      toast.show({ title: '已收到回報，我們會盡快處理', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '回報送出失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  if (loading) {
    return (
      <>
        <p className="text-text-secondary">資源載入中…</p>
      </>
    );
  }

  if (gone) {
    return (
      <>
        <GlassPanel className="mx-auto max-w-xl rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-bold text-text-primary">這份資源已下架</h1>
          <p className="mt-2 text-body text-text-secondary">
            這份資源目前無法查看，你可以回到探索頁找其他可用的教案。
          </p>
          <Link
            to="/hub"
            className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent"
          >
            ← 返回找現成教案
          </Link>
        </GlassPanel>
      </>
    );
  }

  if (error || !resource) {
    return (
      <>
        <GlassPanel className="mx-auto max-w-xl rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-bold text-text-primary">目前無法載入資源</h1>
          <p className="mt-2 text-body text-text-secondary">{error ?? '請稍後再試'}</p>
          <Link to="/hub" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent">
            ← 返回找現成教案
          </Link>
        </GlassPanel>
      </>
    );
  }

  return (
    <>
      <div className="grid gap-5">
        <Link
          to="/hub"
          className="inline-flex min-h-12 w-fit items-center rounded-xl px-2 text-base font-semibold text-text-primary underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        >
          ← 返回找現成教案
        </Link>

        <GlassPanel className="rounded-3xl p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-accent-lock-soft px-3 py-1 text-xs font-bold text-text-primary">
              {TRUST_LABELS[resource.trustTier] ?? '教師實戰採用'}
            </span>
            <span className="rounded-full bg-surface-panel px-3 py-1 text-xs font-semibold text-text-secondary">
              {resource.durationBucket || '15 分鐘'}・{HARDWARE_LABELS[resource.hardwareTier] ?? '免平板純投影'}
            </span>
          </div>
          <h1 className="mt-3 text-3xl font-bold text-text-primary">{resource.title}</h1>
          <p className="mt-2 max-w-4xl text-body text-text-secondary">{resource.summary}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" className="min-h-12" disabled={submitting} onClick={() => void copyToClass()}>
              複製到我的班級使用
            </Button>
            <Button variant="secondary" className="min-h-12" onClick={() => setNotebookOpen(true)}>
              搭配 NotebookLM 做音檔／閃卡
            </Button>
            <Button variant="secondary" className="min-h-12" onClick={() => void saveToBag()}>
              收進備課袋
            </Button>
          </div>
        </GlassPanel>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)]">
          <section aria-label="課程播放與內容" className="grid gap-4">
            <GlassPanel className="rounded-2xl p-3">
              {embedUrl ? (
                safeEmbedUrl ? (
                  <div className="aspect-video w-full overflow-hidden rounded-xl bg-surface-canvas">
                    <iframe
                      title="課程影片或簡報"
                      src={safeEmbedUrl}
                      className="h-full w-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                    />
                  </div>
                ) : (
                  <div className="grid gap-2 rounded-xl bg-surface-panel p-4">
                    <p className="text-body text-text-secondary">
                      這個外部連結不在可嵌入白名單內，已改為安全外連，請開啟原始內容查看。
                    </p>
                    {externalEmbedHref ? (
                      <a
                        href={externalEmbedHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-12 w-fit items-center rounded-xl bg-accent-primary px-4 font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                      >
                        開啟原始內容
                      </a>
                    ) : null}
                  </div>
                )
              ) : slides.length > 0 ? (
                <div className="grid gap-3">
                  {slides.map((slide, index) => (
                    <div key={`${slide.title}-${index}`} className="rounded-xl bg-surface-panel p-4">
                      <h2 className="text-xl font-bold">{slide.title}</h2>
                      <p className="mt-2 whitespace-pre-wrap text-body text-text-secondary">{slide.markdown}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="p-4 text-body text-text-secondary">
                  這份資源的內容會在課堂中由教師帶領進行。
                </p>
              )}
            </GlassPanel>
            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-xl font-bold">互動檢核題</h2>
              <p className="mt-1 text-sm text-text-secondary">
                播放到檢核點時，題目會在側邊或下方出現，不會遮住播放器畫面。
              </p>
              <div className="mt-3 grid gap-3">
                {checkpoints.length === 0 ? (
                  <p className="text-body text-text-secondary">這份資源尚未加入檢核題。</p>
                ) : null}
                {checkpoints.map((checkpoint, index) => {
                  const payload = checkpoint.payload ?? {};
                  const prompt = String(payload.prompt ?? payload.question ?? `檢核點 ${index + 1}`);
                  const options = Array.isArray(payload.options)
                    ? (payload.options as unknown[]).map(String)
                    : [];
                  const done = completed.includes(checkpoint.id);
                  return (
                    <div key={checkpoint.id} className="rounded-xl bg-surface-panel p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-bold text-text-primary">
                          {index + 1}. {prompt}
                        </p>
                        <span className="text-xs font-semibold text-text-secondary">
                          {checkpoint.triggerType === 'timestamp_sec'
                            ? `第 ${checkpoint.triggerValue} 秒`
                            : `第 ${checkpoint.triggerValue + 1} 頁`}
                        </span>
                      </div>
                      {options.length > 0 ? (
                        <div role="group" aria-label="選擇題選項" className="mt-2 grid gap-2">
                          {options.map((option) => {
                            const selected = answers[checkpoint.id] === option;
                            return (
                              <Button
                                key={option}
                                variant={selected ? 'primary' : 'secondary'}
                                className="min-h-12 justify-start gap-2 border border-border-subtle text-left"
                                aria-pressed={selected}
                                onClick={() => void completeCheckpoint(checkpoint.id, option)}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                    selected ? 'border-on-accent' : 'border-border-subtle'
                                  }`}
                                >
                                  {selected ? <span className="h-2.5 w-2.5 rounded-full bg-on-accent" /> : null}
                                </span>
                                {option}
                              </Button>
                            );
                          })}
                        </div>
                      ) : (
                        <label className="mt-2 grid gap-1 text-sm font-semibold">
                          反思筆記
                          <textarea
                            className="min-h-24 rounded-xl border border-border-subtle bg-surface-canvas p-3"
                            value={notes}
                            onChange={(event) => setNotes(event.target.value)}
                            placeholder="寫下你的觀察或想法"
                          />
                        </label>
                      )}
                      {options.length > 0 ? (
                        <div className="mt-3 border-t border-border-subtle pt-3">
                          <Button
                            variant="secondary"
                            className="min-h-12"
                            onClick={() => void completeCheckpoint(checkpoint.id)}
                          >
                            {done ? '已完成檢核' : '標記完成'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </GlassPanel>
          </section>

          <aside className="grid gap-4">
            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-lg font-bold">2 秒教師快速實戰評價</h2>
              <div className="mt-2 grid gap-2">
                <p className="text-sm font-semibold">上手容易度（1 不好用～5 很好用）</p>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <Button
                      key={score}
                      variant={easeScore === score ? 'primary' : 'secondary'}
                      className="min-h-12 min-w-12"
                      onClick={() => setEaseScore(score)}
                    >
                      {score}
                    </Button>
                  ))}
                </div>
                <label className="grid gap-1 text-sm font-semibold">
                  適合班級
                  <select
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                    value={fitLevel}
                    onChange={(event) => setFitLevel(event.target.value as typeof fitLevel)}
                  >
                    {FIT_LABELS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-h-12 items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={adopted}
                    onChange={(event) => setAdopted(event.target.checked)}
                  />
                  我已在課堂實際採用
                </label>
                <Button variant="primary" className="min-h-12" onClick={() => void submitReview()}>
                  送出評價
                </Button>
                {reviewMessage ? <p className="text-sm font-semibold text-text-primary">{reviewMessage}</p> : null}
              </div>
            </GlassPanel>

            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-lg font-bold">延伸 NotebookLM 筆記本連結</h2>
              <p className="mt-2 text-sm text-text-secondary">
                開啟需登入 Google 帳號，學校帳號可能受縣市網域限制。建議先用上方「搭配 NotebookLM 做音檔／閃卡」把內容變成免登入的課堂活動。
              </p>
            </GlassPanel>

            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-lg font-bold">課堂使用提醒</h2>
              <p className="mt-2 text-sm text-text-secondary">
                播放影片時，檢核題只會出現在播放器旁或下方，不會遮住畫面或控制列。
              </p>
            </GlassPanel>
          </aside>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-4 text-xs text-text-secondary">
          <span>授權：{LICENSE_LABELS[resource.licenseType] ?? resource.licenseType}</span>
          <button
            type="button"
            className="min-h-12 min-w-12 rounded-xl px-2 underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            onClick={() => setReportOpen(true)}
          >
            回報內容問題
          </button>
        </footer>
      </div>

      <Modal
        open={notebookOpen}
        onClose={() => setNotebookOpen(false)}
        title="搭配 NotebookLM 做音檔／閃卡"
        description="把教案帶去 NotebookLM 產生學習指南，或把 NotebookLM 的閃卡與文字帶回來變成課堂積木。"
      >
        <div className="grid gap-4">
          <section className="grid gap-2">
            <h3 className="font-bold">帶去 NotebookLM</h3>
            <p className="text-sm text-text-secondary">下載乾淨的教案 Markdown 與參考網址清單。</p>
            <Button variant="secondary" className="min-h-12" onClick={() => void exportSources()}>
              下載教案來源包 (.md)
            </Button>
            {exportLinks.length > 0 ? (
              <ul className="grid gap-1 rounded-xl bg-surface-panel p-3 text-sm">
                {exportLinks.map((link) => (
                  <li key={link} className="break-all">{link}</li>
                ))}
              </ul>
            ) : null}
          </section>
          <section className="grid gap-2">
            <h3 className="font-bold">匯入原生閃卡 CSV</h3>
            <textarea
              className="min-h-24 rounded-xl border border-border-subtle bg-surface-canvas p-3"
              value={flashcardCsv}
              onChange={(event) => setFlashcardCsv(event.target.value)}
              placeholder="question,answer&#10;水溫上升時溶氧如何變化？,下降"
            />
            <Button variant="secondary" className="min-h-12" onClick={() => void importFlashcards()}>
              匯入閃卡 CSV
            </Button>
            {flashcardResult.length > 0 ? (
              <p className="text-sm font-semibold">已轉換 {flashcardResult.length} 張閃卡</p>
            ) : null}
          </section>
          <section className="grid gap-2">
            <h3 className="font-bold">貼上學習指南或題目文字</h3>
            <textarea
              className="min-h-28 rounded-xl border border-border-subtle bg-surface-canvas p-3"
              value={studyText}
              onChange={(event) => setStudyText(event.target.value)}
              placeholder="貼上 Google Docs 或 NotebookLM 的文字"
            />
            <Button variant="secondary" className="min-h-12" onClick={() => void parseStudyText()}>
              文字轉積木
            </Button>
            {parsedBlocks.length > 0 ? (
              <p className="text-sm font-semibold">已解析成 {parsedBlocks.length} 個積木</p>
            ) : null}
          </section>
          <section className="grid gap-2">
            <h3 className="font-bold">上傳語音導覽</h3>
            <input
              type="file"
              accept="audio/*"
              aria-label="上傳語音導覽檔案"
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas p-2"
              onChange={(event) => void uploadAudio(event.target.files?.[0])}
            />
            {mediaMessage ? <p className="text-sm font-semibold">{mediaMessage}</p> : null}
          </section>
        </div>
      </Modal>

      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title="回報內容問題"
        description="如果你發現授權、個資或內容問題，請留下資訊，我們會盡快處理。"
      >
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm font-semibold">
            問題類型
            <select
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={reportCaseType}
              onChange={(event) => setReportCaseType(event.target.value)}
            >
              <option value="copyright">著作權或授權問題</option>
              <option value="privacy_student">學生隱私或個資</option>
              <option value="child_safety">兒少安全</option>
              <option value="broken_link">連結失效</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            你的姓名
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={reportName}
              onChange={(event) => setReportName(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            聯絡電子郵件
            <input
              type="email"
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={reportEmail}
              onChange={(event) => setReportEmail(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            問題說明
            <textarea
              className="min-h-24 rounded-xl border border-border-subtle bg-surface-canvas p-3"
              value={reportDetail}
              onChange={(event) => setReportDetail(event.target.value)}
              placeholder="請描述你看到的問題"
            />
          </label>
          <Button
            variant="primary"
            className="min-h-12"
            disabled={!reportEmail.trim() || !reportName.trim() || !reportDetail.trim()}
            onClick={() => void submitReport()}
          >
            送出回報
          </Button>
        </div>
      </Modal>
    </>
  );
}
export function HubDetailPage() {
  return (
    <HubShell>
      <HubDetailPageContent />
    </HubShell>
  );
}
