import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, useToast } from '@comclass/ui';
import { HubShell, useHubAuth } from '../../components/hub/HubShell.js';
import { hubApi, type HubResourceRecord } from '../../lib/hub-api-client.js';

const GRADE_BANDS = ['國小', '國中', '高中', '高職', '雙語／資優延伸'];
const SUBJECTS = ['國語文', '英文', '數學', '自然科學', '社會', '探究與實作'];
const PUBLISHERS = [
  { value: 'kang_hsuan', label: '康軒' },
  { value: 'han_lin', label: '翰林' },
  { value: 'nan_yi', label: '南一' },
  { value: 'lung_teng', label: '龍騰' },
  { value: 'tai_yu', label: '泰宇' },
  { value: 'san_min', label: '三民' },
  { value: 'cross_disciplinary', label: '跨科自編' },
];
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

function HubExplorePageContent() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user, openAuth } = useHubAuth();
  const [quickUrl, setQuickUrl] = useState('');
  const [keyword, setKeyword] = useState('');
  const [gradeBand, setGradeBand] = useState('');
  const [subject, setSubject] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(true);
  const [publisher, setPublisher] = useState('');
  const [hardwareTier, setHardwareTier] = useState('');
  const [trustTier, setTrustTier] = useState('');
  const [items, setItems] = useState<HubResourceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void hubApi
      .listResources({
        q: keyword.trim() || undefined,
        gradeBand: gradeBand || undefined,
        subject: subject || undefined,
        publisher: publisher || undefined,
        hardwareTier: hardwareTier || undefined,
        trustTier: trustTier || undefined,
        limit: 30,
      })
      .then((result) => {
        if (!cancelled) setItems(result.items ?? []);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '目前無法載入資源');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [keyword, gradeBand, subject, publisher, hardwareTier, trustTier]);

  const cardItems = useMemo(() => items, [items]);

  async function saveToBag(resourceId: string) {
    if (!user) {
      openAuth('login');
      return;
    }
    try {
      await hubApi.saveBookmark({ resourceId, tagLabel: '想用的教案', tagColor: 'yellow' });
      toast.show({ title: '已收進備課袋', variant: 'success' });
    } catch (cause) {
      toast.show({
        title: '收藏失敗',
        description: cause instanceof Error ? cause.message : '請稍後再試',
        variant: 'error',
      });
    }
  }

  function goQuickCreate() {
    const value = quickUrl.trim();
    navigate(value ? `/hub/create?url=${encodeURIComponent(value)}` : '/hub/create');
  }

  return (
    <>
      <div className="grid gap-6">
        <section className="grid gap-4 rounded-3xl border border-border-subtle bg-surface-panel p-6">
          <h1 className="max-w-4xl text-3xl font-bold leading-tight text-text-primary lg:text-4xl">
            找下週要上的活教案，或把你的影片 15 秒變互動課
          </h1>
          <p className="max-w-3xl text-body text-text-secondary">
            可直接在教室投影互動的免費教學資源；貼上影片或簡報網址，就能加上時間軸檢核題。
          </p>
          <div className="grid gap-2 rounded-2xl bg-surface-elevated p-3 lg:grid-cols-[minmax(0,1fr)_auto]">
            <label className="grid gap-1 text-sm font-semibold">
              貼上影片或簡報網址，15 秒變互動課
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={quickUrl}
                onChange={(event) => setQuickUrl(event.target.value)}
                placeholder="例如 https://www.youtube.com/watch?v=..."
              />
            </label>
            <Button variant="primary" className="min-h-12 self-end" onClick={goQuickCreate}>
              15 秒變互動課
            </Button>
          </div>
        </section>

        <section aria-label="搜尋與篩選" className="grid gap-4 rounded-2xl border border-border-subtle bg-surface-panel p-4">
          <label className="grid gap-1 text-sm font-semibold">
            關鍵字搜尋
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜尋單元、主題或關鍵字，例如 牛頓、分數、水資源"
            />
          </label>
          <div className="grid gap-3">
            <div className="grid gap-2">
              <p className="text-sm font-bold text-text-primary">學段</p>
              <div className="flex flex-wrap gap-2">
                {GRADE_BANDS.map((item) => (
                  <Button
                    key={item}
                    variant={gradeBand === item ? 'primary' : 'secondary'}
                    className="min-h-12 border border-border-subtle"
                    aria-pressed={gradeBand === item}
                    onClick={() => setGradeBand(gradeBand === item ? '' : item)}
                  >
                    {item}
                  </Button>
                ))}
              </div>
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-bold text-text-primary">學科</p>
              <div className="flex flex-wrap gap-2">
                {SUBJECTS.map((item) => (
                  <Button
                    key={item}
                    variant={subject === item ? 'primary' : 'secondary'}
                    className="min-h-12 border border-border-subtle"
                    aria-pressed={subject === item}
                    onClick={() => setSubject(subject === item ? '' : item)}
                  >
                    {item}
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <div className="grid gap-2">
            <Button
              variant="ghost"
              className="min-h-12 w-fit"
              aria-expanded={advancedOpen}
              aria-controls="hub-advanced-filters"
              onClick={() => setAdvancedOpen((value) => !value)}
            >
              {advancedOpen ? '▾ 收合版本對應與設備認證' : '▸ 展開版本對應與設備認證'}
            </Button>
            {advancedOpen ? (
              <div id="hub-advanced-filters" className="grid gap-3 rounded-xl border border-border-subtle bg-surface-elevated p-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm font-semibold">
                  版本對應
                  <select
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                    value={publisher}
                    onChange={(event) => setPublisher(event.target.value)}
                  >
                    <option value="">全部版本</option>
                    {PUBLISHERS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  教室設備
                  <select
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                    value={hardwareTier}
                    onChange={(event) => setHardwareTier(event.target.value)}
                  >
                    <option value="">全部設備</option>
                    {Object.entries(HARDWARE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-semibold">
                  信任等級
                  <select
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                    value={trustTier}
                    onChange={(event) => setTrustTier(event.target.value)}
                  >
                    <option value="">全部認證</option>
                    {Object.entries(TRUST_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}
          </div>
        </section>

        <section aria-label="資源列表" className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-bold">找現成教案</h2>
            <span className="text-sm text-text-secondary">共 {cardItems.length} 份資源</span>
          </div>
          {loading ? <p className="text-text-secondary">資源載入中…</p> : null}
          {error ? (
            <p role="alert" className="rounded-xl bg-accent-warn-soft p-3 text-text-primary">
              {error}
            </p>
          ) : null}
          {!loading && !error && cardItems.length === 0 ? (
            <p className="rounded-2xl bg-surface-panel p-4 text-text-secondary">
              目前沒有符合條件的資源，試著放寬學段或學科篩選。
            </p>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cardItems.map((item) => (
              <article
                key={item.id}
                className="grid gap-3 rounded-2xl border border-border-subtle bg-surface-panel p-4"
              >
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-full bg-accent-lock-soft px-3 py-1 text-xs font-bold text-text-primary">
                    {TRUST_LABELS[item.trustTier] ?? '教師實戰採用'}
                  </span>
                  <span className="rounded-full bg-surface-elevated px-3 py-1 text-xs font-semibold text-text-secondary">
                    {item.durationBucket || '15 分鐘'}・{HARDWARE_LABELS[item.hardwareTier] ?? '免平板純投影'}
                  </span>
                </div>
                <div>
                  <h3 className="text-xl font-bold text-text-primary">{item.title}</h3>
                  <p className="mt-1 line-clamp-3 text-body text-text-secondary">
                    {item.summary || '可直接帶進教室使用的互動資源。'}
                  </p>
                </div>
                <dl className="grid gap-1 text-sm text-text-secondary">
                  <div>單元對應：{item.subject || '跨科'}・{item.gradeBand || '全年段'}</div>
                  <div>內含：互動檢核題與課堂活動</div>
                  <div>
                    來源：
                    {item.embedProvider === 'canva'
                      ? 'Canva 簡報'
                      : item.embedProvider === 'google_slides'
                        ? 'Google 簡報'
                        : item.embedProvider === 'phet'
                          ? 'PhET 互動模擬'
                          : item.embedProvider === 'mit_ocw'
                            ? 'MIT 開放課程'
                            : item.embedProvider === 'ntu_ocw'
                              ? '臺大開放課程'
                              : item.embedProvider === 'youtube'
                                ? '原頻道公開影片'
                                : '公開教學資源'}
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/hub/resources/${item.id}`}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-accent-primary px-4 text-base font-semibold text-on-accent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  >
                    試看這堂課
                  </Link>
                  <Button
                    variant="secondary"
                    className="min-h-12"
                    onClick={() => void saveToBag(item.id)}
                  >
                    收進備課袋
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-panel p-4">
          <div>
            <h2 className="text-lg font-bold">共創聯盟夥伴招募</h2>
            <p className="text-body text-text-secondary">
              縣市教網中心、學校、輔導團與共備社群可一起把免費教學資源留在自家機房並接上全國活教案池。
            </p>
          </div>
          <Link
            to="/hub/alliance"
            className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-surface-elevated px-4 text-base font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            前往共創聯盟
          </Link>
        </section>
      </div>
    </>
  );
}
export function HubExplorePage() {
  return (
    <HubShell>
      <HubExplorePageContent />
    </HubShell>
  );
}
