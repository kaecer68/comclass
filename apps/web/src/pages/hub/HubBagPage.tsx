import { useEffect, useState, type ReactNode } from 'react';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { HubShell, useHubAuth } from '../../components/hub/HubShell.js';
import { hubApi } from '../../lib/hub-api-client.js';

interface EvidenceReportData {
  teacherName?: string;
  plcName?: string | null;
  coAuthors?: unknown[];
  linkedObservationCount?: number;
  totalResources?: number;
  markdown?: string;
  filename?: string;
  resources?: Array<Record<string, unknown>>;
}


function EvidencePreview({ markdown }: { markdown: string }) {
  const lines = markdown.split('\n');
  const nodes: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!.trim();
    index += 1;
    if (!line || line.startsWith('# ')) continue;
    if (line.startsWith('## ')) {
      nodes.push(
        <h3 key={`h-${index}`} className="mt-3 text-base font-bold text-text-primary">
          {line.slice(3)}
        </h3>,
      );
      continue;
    }
    if (line.startsWith('|')) {
      const tableLines = [line];
      while (index < lines.length && lines[index]!.trim().startsWith('|')) {
        tableLines.push(lines[index]!.trim());
        index += 1;
      }
      const rows = tableLines
        .map((row) => row.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim()))
        .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)));
      if (rows.length > 0) {
        const header = rows[0]!;
        const body = rows.slice(1);
        nodes.push(
          <div key={`table-${index}`} className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr>
                  {header.map((cell, cellIndex) => (
                    <th key={cellIndex} className="border border-border-subtle bg-surface-elevated px-2 py-1 font-semibold text-text-primary">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.length === 0 ? (
                  <tr>
                    <td colSpan={header.length} className="border border-border-subtle px-2 py-2 text-text-secondary">
                      尚無資源資料；公開分享後會自動填入。
                    </td>
                  </tr>
                ) : null}
                {body.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="border border-border-subtle px-2 py-1 text-text-secondary">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
      }
      continue;
    }
    if (line.startsWith('- ')) {
      nodes.push(
        <p key={`p-${index}`} className="text-sm text-text-secondary">
          • {line.slice(2)}
        </p>,
      );
      continue;
    }
    nodes.push(
      <p key={`p-${index}`} className="text-sm text-text-secondary">
        {line}
      </p>,
    );
  }
  return <div className="mt-3 grid gap-1 rounded-xl bg-surface-panel p-3">{nodes}</div>;
}

function HubBagPageContent() {
  const toast = useToast();
  const { user, loading: authLoading, openAuth } = useHubAuth();
  const [bookmarks, setBookmarks] = useState<Array<Record<string, unknown>>>([]);
  const [collections, setCollections] = useState<Array<Record<string, unknown>>>([]);
  const [report, setReport] = useState<EvidenceReportData | null>(null);
  const [credits, setCredits] = useState<{ total: number; entries: Array<Record<string, unknown>> }>({
    total: 0,
    entries: [],
  });
  const [loading, setLoading] = useState(false);
  const [collectionTitle, setCollectionTitle] = useState('');
  const [collectionDescription, setCollectionDescription] = useState('');
  const [collectionVisibility, setCollectionVisibility] = useState('public');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});

  async function loadBag() {
    if (!user) return;
    setLoading(true);
    try {
      const [bookmarkResult, collectionResult, reportResult, creditResult] = await Promise.all([
        hubApi.listBookmarks(),
        hubApi.listCollections(),
        hubApi.evidenceReport() as Promise<EvidenceReportData>,
        hubApi.credits(),
      ]);
      setBookmarks(bookmarkResult.bookmarks ?? []);
      setCollections(collectionResult.collections ?? []);
      setReport(reportResult);
      setCredits(creditResult);
    } catch (cause) {
      toast.show({ title: '備課袋載入失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadBag();
  }, [user?.id]);

  async function saveBookmark(id: string) {
    try {
      await hubApi.updateBookmark(id, {
        personalNote: notes[id] ?? '',
        tagLabel: labels[id] ?? '',
      });
      toast.show({ title: '已更新備註', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '更新失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function removeBookmark(id: string) {
    try {
      await hubApi.deleteBookmark(id);
      setBookmarks((current) => current.filter((item) => item.id !== id));
      toast.show({ title: '已移除收藏', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '移除失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  async function createCollection() {
    if (!collectionTitle.trim()) return;
    try {
      const result = await hubApi.createCollection({
        title: collectionTitle.trim(),
        description: collectionDescription.trim(),
        visibility: collectionVisibility as 'public',
      });
      setCollections((current) => [result.collection, ...current]);
      setCollectionTitle('');
      setCollectionDescription('');
      toast.show({ title: '已建立策展清單', variant: 'success' });
    } catch (cause) {
      toast.show({ title: '建立失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    }
  }

  function downloadReport() {
    if (!report?.markdown) return;
    const blob = new Blob([report.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = report.filename ?? '108-curriculum-evidence.md';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (authLoading) {
    return (
      <>
        <p className="text-text-secondary">備課袋載入中…</p>
      </>
    );
  }

  if (!user) {
    return (
      <>
        <GlassPanel className="mx-auto max-w-xl rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-bold text-text-primary">我的備課袋</h1>
          <p className="mt-2 text-body text-text-secondary">
            登入 Hub 帳號後，就能收藏教案、建立主題策展清單，並查看共備佐證表與 AI 備課額度。
          </p>
          <Button variant="primary" className="mt-4 min-h-12" onClick={() => openAuth('login')}>
            登入／註冊
          </Button>
        </GlassPanel>
      </>
    );
  }

  return (
    <>
      <div className="grid gap-6">
        <div>
          <h1 className="text-3xl font-bold text-text-primary">我的備課袋</h1>
          <p className="mt-2 text-body text-text-secondary">收藏教案、整理單元策展清單，並查看共備與公開授課佐證。</p>
        </div>

        {loading ? <p className="text-text-secondary">資料載入中…</p> : null}

        <section aria-label="教師影響力" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <GlassPanel className="rounded-2xl p-4">
            <p className="text-sm font-semibold text-text-secondary">採用學校數</p>
            <p className="mt-1 text-3xl font-bold text-text-primary">
              {String((report?.resources ?? []).reduce((sum, item) => sum + Number(item.adoptedSchoolsCount ?? 0), 0))}
            </p>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-4">
            <p className="text-sm font-semibold text-text-secondary">覆蓋縣市數</p>
            <p className="mt-1 text-3xl font-bold text-text-primary">
              {String((report?.resources ?? []).reduce((sum, item) => sum + Number(item.adoptedCountiesCount ?? 0), 0))}
            </p>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-4">
            <p className="text-sm font-semibold text-text-secondary">公開觀課場次</p>
            <p className="mt-1 text-3xl font-bold text-text-primary">{report?.linkedObservationCount ?? 0}</p>
          </GlassPanel>
          <GlassPanel className="rounded-2xl p-4">
            <p className="text-sm font-semibold text-text-secondary">AI 備課互助額度</p>
            <p className="mt-1 text-3xl font-bold text-text-primary">{credits.total}</p>
          </GlassPanel>
        </section>

        <section className="grid gap-4 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)]">
          <GlassPanel className="rounded-2xl p-4">
            <h2 className="text-xl font-bold">我的收藏教案</h2>
            <div className="mt-3 grid gap-3">
              {bookmarks.length === 0 ? (
                <p className="text-body text-text-secondary">尚未收藏資源，到「找現成教案」把想用的教案收進來。</p>
              ) : null}
              {bookmarks.map((bookmark) => {
                const id = String(bookmark.id);
                return (
                  <div key={id} className="grid gap-2 rounded-xl bg-surface-panel p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-text-primary">資源 {String(bookmark.resourceId).slice(0, 8)}…</p>
                      <span className="rounded-full bg-accent-lock-soft px-2 py-1 text-xs font-semibold text-text-primary">
                        {String(bookmark.tagLabel || '便利貼')}
                      </span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
                      <input
                        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                        value={labels[id] ?? String(bookmark.tagLabel ?? '')}
                        onChange={(event) => setLabels((current) => ({ ...current, [id]: event.target.value }))}
                        placeholder="便利貼標籤"
                        aria-label="便利貼標籤"
                      />
                      <input
                        className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                        value={notes[id] ?? String(bookmark.personalNote ?? '')}
                        onChange={(event) => setNotes((current) => ({ ...current, [id]: event.target.value }))}
                        placeholder="私人備註"
                        aria-label="私人備註"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" className="min-h-12" onClick={() => void saveBookmark(id)}>
                        儲存備註
                      </Button>
                      <Button variant="ghost" className="min-h-12" onClick={() => void removeBookmark(id)}>
                        移除
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </GlassPanel>

          <div className="grid gap-4">
            <GlassPanel className="rounded-2xl p-4">
              <h2 className="text-xl font-bold">主題策展清單</h2>
              <div className="mt-3 grid gap-2">
                <input
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={collectionTitle}
                  onChange={(event) => setCollectionTitle(event.target.value)}
                  placeholder="清單名稱，例如 八年級力與運動"
                  aria-label="清單名稱"
                />
                <input
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={collectionDescription}
                  onChange={(event) => setCollectionDescription(event.target.value)}
                  placeholder="給其他老師的導讀說明"
                  aria-label="清單說明"
                />
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={collectionVisibility}
                  onChange={(event) => setCollectionVisibility(event.target.value)}
                  aria-label="清單分享範圍"
                >
                  <option value="public">公開分享</option>
                  <option value="unlisted">知道連結才能看</option>
                  <option value="private">只有自己</option>
                </select>
                <Button variant="primary" className="min-h-12" disabled={!collectionTitle.trim()} onClick={() => void createCollection()}>
                  建立策展清單
                </Button>
              </div>
              <div className="mt-3 grid gap-2">
                {collections.map((collection) => (
                  <div key={String(collection.id)} className="rounded-xl bg-surface-panel p-3">
                    <p className="font-bold text-text-primary">{String(collection.title)}</p>
                    <p className="mt-1 text-sm text-text-secondary">
                      {String(collection.description || '尚未填寫說明')}・
                      {collection.visibility === 'public' ? '公開分享' : collection.visibility === 'unlisted' ? '知道連結才能看' : '只有自己'}
                    </p>
                  </div>
                ))}
              </div>
            </GlassPanel>

            <GlassPanel className="rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-bold">108 課綱共備與公開授課佐證表</h2>
                <Button variant="secondary" className="min-h-12" disabled={!report?.markdown} onClick={downloadReport}>
                  下載佐證表
                </Button>
              </div>
              <p className="mt-2 text-sm text-text-secondary">
                教師：{report?.teacherName ?? user.displayName}・共備社群：{report?.plcName ?? '未填'}
              </p>
              {report?.markdown ? (
                <EvidencePreview markdown={report.markdown} />
              ) : (
                <p className="mt-3 rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">尚未產生佐證表。</p>
              )}
            </GlassPanel>
          </div>
        </section>
      </div>
    </>
  );
}
export function HubBagPage() {
  return (
    <HubShell>
      <HubBagPageContent />
    </HubShell>
  );
}
