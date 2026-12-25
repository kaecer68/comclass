import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { HubShell, useHubAuth } from '../../components/hub/HubShell.js';
import { Modal } from '../../components/ui/Modal.js';
import { hubApi } from '../../lib/hub-api-client.js';

type CreateMode = 'external' | 'original';

interface CheckpointDraft {
  triggerValue: number;
  prompt: string;
  optionsText: string;
  promptType: 'single_choice' | 'reflection';
}

const SUBJECTS = ['國語文', '英文', '數學', '自然科學', '社會', '探究與實作'];
const GRADE_BANDS = ['國小', '國中', '高中', '高職', '雙語／資優延伸'];
const LICENSE_OPTIONS = [
  { value: 'cc_by', label: 'CC BY 4.0' },
  { value: 'cc_by_sa', label: 'CC BY-SA 4.0' },
  { value: 'cc_by_nc_sa', label: 'CC BY-NC-SA 4.0' },
  { value: 'cc0', label: 'CC0' },
  { value: 'all_rights_reserved', label: '作者保留權利' },
];

function hasRiskyContent(text: string): boolean {
  return /(康軒|翰林|南一|龍騰|泰宇|三民).{0,8}(課本|習作|題庫|截圖|掃描)|新聞轉貼全文|未授權圖片|學生姓名|學生座號/.test(text);
}

type DeclarationKey = 'originalWork' | 'noTextbookScans' | 'noStudentPii' | 'embedSourceAuthorized';

const DECLARATIONS: Array<{ key: DeclarationKey; id: string; label: string }> = [
  { key: 'originalWork', id: 'declaration-original-work', label: '內容為本人原創，或已取得公開分享與改作授權。' },
  { key: 'noTextbookScans', id: 'declaration-no-textbook-scans', label: '已移除出版社課本、習作或題庫掃描圖片與文字。' },
  { key: 'noStudentPii', id: 'declaration-no-student-pii', label: '不包含學生影像、聲音、姓名、座號或可辨識個資。' },
  { key: 'embedSourceAuthorized', id: 'declaration-embed-source', label: '外部來源為原權利人公開分享，且保留原授權標示。' },
];

const EMPTY_DECLARATIONS: Record<DeclarationKey, boolean> = {
  originalWork: false,
  noTextbookScans: false,
  noStudentPii: false,
  embedSourceAuthorized: false,
};

function HubCreatePageContent() {
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const { user, openAuth } = useHubAuth();
  const [mode, setMode] = useState<CreateMode>('external');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [subject, setSubject] = useState('自然科學');
  const [gradeBand, setGradeBand] = useState('國中');
  const [licenseType, setLicenseType] = useState('cc_by');
  const [embedUrl, setEmbedUrl] = useState(searchParams.get('url') ?? '');
  const [plcName, setPlcName] = useState('');
  const [checkpoints, setCheckpoints] = useState<CheckpointDraft[]>([
    { triggerValue: 15, prompt: '', optionsText: '', promptType: 'reflection' },
  ]);
  const [schoolLessons, setSchoolLessons] = useState<Array<{ id: string; title: string; subject?: string; gradeBand?: string }>>([]);
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [publicOpen, setPublicOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [risky, setRisky] = useState(false);
  const [declarations, setDeclarations] = useState<Record<DeclarationKey, boolean>>({ ...EMPTY_DECLARATIONS });
  const [busy, setBusy] = useState(false);
  const allDeclarationsChecked = DECLARATIONS.every((item) => declarations[item.key]);

  useEffect(() => {
    void hubApi.listSchoolLessons().then((rows) => setSchoolLessons(rows));
  }, []);

  function updateCheckpoint(index: number, patch: Partial<CheckpointDraft>) {
    setCheckpoints((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addCheckpoint() {
    setCheckpoints((current) => [
      ...current,
      { triggerValue: (current.at(-1)?.triggerValue ?? 0) + 15, prompt: '', optionsText: '', promptType: 'reflection' },
    ]);
  }

  function removeCheckpoint(index: number) {
    setCheckpoints((current) => current.filter((_, i) => i !== index));
  }

  function checkpointPayload() {
    return checkpoints
      .filter((item) => item.prompt.trim())
      .map((item, index) => {
        const options = item.optionsText
          .split(/[,\n，、]/)
          .map((value) => value.trim())
          .filter(Boolean);
        return {
          triggerType: 'timestamp_sec' as const,
          triggerValue: item.triggerValue,
          promptType: options.length >= 2 ? ('single_choice' as const) : item.promptType,
          payload: {
            prompt: item.prompt.trim(),
            ...(options.length >= 2 ? { options, answer: 0 } : {}),
            order: index,
          },
        };
      });
  }

  async function savePrivate() {
    if (!user) {
      openAuth('login');
      return;
    }
    if (!title.trim()) {
      toast.show({ title: '請先填寫資源標題', variant: 'error' });
      return;
    }
    setBusy(true);
    try {
      const result = await hubApi.createResource({
        title: title.trim(),
        summary: summary.trim(),
        subject,
        gradeBand,
        resourceType: mode === 'original' ? 'lesson_pack' : embedUrl.includes('canva.com') ? 'embedded_deck' : 'interactive_video',
        licenseType: licenseType as 'cc_by',
        visibility: 'private',
        embedUrl: embedUrl.trim() || null,
        snapshot: { blocks: [], checkpoints: checkpointPayload() },
        checkpoints: checkpointPayload(),
      });
      toast.show({ title: '已存到我的班級直接上課', variant: 'success' });
      navigate(`/hub/resources/${result.resourceId}`);
    } catch (cause) {
      toast.show({ title: '儲存失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function openPublicConfirm() {
    if (!user) {
      openAuth('login');
      return;
    }
    const scanText = `${title} ${summary} ${embedUrl} ${checkpoints.map((item) => item.prompt).join(' ')}`;
    setRisky(hasRiskyContent(scanText));
    setDeclarations({ ...EMPTY_DECLARATIONS });
    setWhyOpen(false);
    setPublicOpen(true);
  }

  async function publishPublic() {
    if (busy || !allDeclarationsChecked || risky) return;
    setBusy(true);
    try {
      const signedDeclarations = { ...declarations };
      if (mode === 'original' && selectedLessonId) {
        await hubApi.bridgePublish({
          lessonId: selectedLessonId,
          resourceType: 'lesson_pack',
          licenseType,
          copyrightDeclarations: signedDeclarations,
          plcName: plcName.trim() || undefined,
        });
      } else {
        const result = await hubApi.createResource({
          title: title.trim(),
          summary: summary.trim(),
          subject,
          gradeBand,
          resourceType: mode === 'original' ? 'lesson_pack' : embedUrl.includes('canva.com') ? 'embedded_deck' : 'interactive_video',
          licenseType: licenseType as 'cc_by',
          visibility: 'public',
          embedUrl: embedUrl.trim() || null,
          snapshot: { blocks: [], checkpoints: checkpointPayload() },
          checkpoints: checkpointPayload(),
          copyrightDeclarations: signedDeclarations,
          plcName: plcName.trim() || undefined,
        });
        setPublicOpen(false);
        toast.show({ title: '已公開分享，獲得 +10 AI 備課額度', variant: 'success' });
        navigate(`/hub/resources/${result.resourceId}`);
        return;
      }
      setPublicOpen(false);
      toast.show({ title: '已公開分享', variant: 'success' });
      navigate('/hub');
    } catch (cause) {
      toast.show({ title: '公開發佈失敗', description: cause instanceof Error ? cause.message : '請稍後再試', variant: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="grid gap-5">
        <div>
          <h1 className="text-3xl font-bold text-text-primary">把影片／簡報變互動課</h1>
          <p className="mt-2 max-w-3xl text-body text-text-secondary">
            貼上外部影片或簡報網址，加上時間軸檢核題；也可以把校內原創教案整理後公開分享。
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="產生器模式">
          <Button
            variant={mode === 'external' ? 'primary' : 'secondary'}
            className="min-h-12"
            role="tab"
            aria-selected={mode === 'external'}
            onClick={() => setMode('external')}
          >
            外部影片／簡報加互動
          </Button>
          <Button
            variant={mode === 'original' ? 'primary' : 'secondary'}
            className="min-h-12"
            role="tab"
            aria-selected={mode === 'original'}
            onClick={() => setMode('original')}
          >
            分享我的原創完整教案
          </Button>
        </div>

        <GlassPanel className="rounded-2xl p-5">
          <div className="grid gap-4">
            {mode === 'original' && schoolLessons.length > 0 ? (
              <label className="grid gap-1 text-sm font-semibold">
                從校內既有原創教案匯入
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={selectedLessonId}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSelectedLessonId(value);
                    const lesson = schoolLessons.find((item) => item.id === value);
                    if (lesson) {
                      setTitle(lesson.title);
                      if (lesson.subject) setSubject(lesson.subject);
                      if (lesson.gradeBand) setGradeBand(lesson.gradeBand);
                    }
                  }}
                >
                  <option value="">不匯入，直接填寫</option>
                  {schoolLessons.map((lesson) => (
                    <option key={lesson.id} value={lesson.id}>
                      {lesson.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className="grid gap-1 text-sm font-semibold">
              資源標題
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="例如 牛頓第一運動定律互動微課"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold">
              一句話摘要
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                placeholder="學生會在這堂課看到什麼、做什麼"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-sm font-semibold">
                學段
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={gradeBand}
                  onChange={(event) => setGradeBand(event.target.value)}
                >
                  {GRADE_BANDS.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-semibold">
                學科
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                >
                  {SUBJECTS.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-semibold">
                授權方式
                <select
                  className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                  value={licenseType}
                  onChange={(event) => setLicenseType(event.target.value)}
                >
                  {LICENSE_OPTIONS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
                <span className="text-xs font-normal text-text-secondary">CC BY 可改作與分享，需標示來源；CC BY-NC-SA 不可商業使用。</span>
              </label>
            </div>
            <label className="grid gap-1 text-sm font-semibold">
              外部影片或簡報網址
              <input
                className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                value={embedUrl}
                onChange={(event) => setEmbedUrl(event.target.value)}
                placeholder="貼上公開影片、Canva 或 Google 簡報網址"
              />
            </label>
          </div>
        </GlassPanel>

        <GlassPanel className="rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold">時間軸檢核題</h2>
              <p className="text-sm text-text-secondary">題目會在播放器旁邊或下方出現，不會遮住畫面。</p>
            </div>
            <Button variant="secondary" className="min-h-12" onClick={addCheckpoint}>
              新增檢核題
            </Button>
          </div>
          <div className="mt-4 grid gap-3">
            {checkpoints.map((checkpoint, index) => (
              <div key={index} className="grid gap-2 rounded-2xl bg-surface-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">檢核點 {index + 1}</p>
                  {checkpoints.length > 1 ? (
                    <Button variant="ghost" className="min-h-12" onClick={() => removeCheckpoint(index)}>
                      移除
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
                  <label className="grid gap-1 text-sm font-semibold">
                    秒數
                    <input
                      type="number"
                      min={0}
                      className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                      value={checkpoint.triggerValue}
                      onChange={(event) => updateCheckpoint(index, { triggerValue: Number(event.target.value) })}
                    />
                  </label>
                  <label className="grid gap-1 text-sm font-semibold">
                    題目
                    <input
                      className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                      value={checkpoint.prompt}
                      onChange={(event) => updateCheckpoint(index, { prompt: event.target.value })}
                      placeholder="例如 水溫上升時，水中溶氧量會怎麼變化？"
                    />
                  </label>
                </div>
                <label className="grid gap-1 text-sm font-semibold">
                  選項（選填，以逗號分隔；兩個以上會變成選擇題）
                  <input
                    className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
                    value={checkpoint.optionsText}
                    onChange={(event) => updateCheckpoint(index, { optionsText: event.target.value })}
                    placeholder="上升, 下降"
                  />
                </label>
              </div>
            ))}
          </div>
        </GlassPanel>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-glass p-4 backdrop-blur-[20px]">
          <p className="text-sm text-text-secondary">
            先存到自己的班級，之後想公開分享再按「同時分享給全台老師」。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" className="min-h-12" disabled={busy} onClick={() => void savePrivate()}>
              存到我的班級直接上課
            </Button>
            <Button variant="secondary" className="min-h-12" disabled={busy} onClick={openPublicConfirm}>
              同時分享給全台老師（獲贈 +10 AI 備課額度）
            </Button>
          </div>
        </div>
      </div>

      <Modal
        open={publicOpen}
        onClose={() => setPublicOpen(false)}
        title="公開分享前快速確認"
        description="公開後全台老師都能看到這份資源；請確認內容是你自己的原創或已取得授權。"
      >
        <div className="grid gap-3">
          {risky ? (
            <p role="alert" className="rounded-xl bg-accent-warn-soft p-3 text-sm font-semibold text-text-primary">
              偵測到可能含有課本截圖、新聞轉貼或學生個資的文字；請先移除或替換疑慮內容後再試。
            </p>
          ) : null}
          <div className="grid gap-1">
            {DECLARATIONS.map((item) => (
              <label
                key={item.key}
                htmlFor={item.id}
                className="flex min-h-12 cursor-pointer items-start gap-2 rounded-xl px-1 py-2 text-sm text-text-primary"
              >
                <input
                  id={item.id}
                  type="checkbox"
                  checked={declarations[item.key]}
                  onChange={(event) =>
                    setDeclarations((current) => ({ ...current, [item.key]: event.target.checked }))
                  }
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-accent-primary)]"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="min-h-12 w-fit rounded-xl px-2 text-left text-sm font-semibold text-text-primary underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            aria-expanded={whyOpen}
            onClick={() => setWhyOpen((value) => !value)}
          >
            為什麼需要確認？
          </button>
          {whyOpen ? (
            <p className="rounded-xl bg-surface-panel p-3 text-sm text-text-secondary">
              公開分享後，訪客不用登入就能看到內容；先確認沒有未授權素材或學生個資，可以保護你也保護學生。
            </p>
          ) : null}
          <label className="grid gap-1 text-sm font-semibold">
            共備社群名稱（選填）
            <input
              className="min-h-12 rounded-xl border border-border-subtle bg-surface-canvas px-3"
              value={plcName}
              onChange={(event) => setPlcName(event.target.value)}
              placeholder="例如 自然科跨校共備社群"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" className="min-h-12" onClick={() => setPublicOpen(false)}>
              先不公開
            </Button>
            <Button
              variant="primary"
              className="min-h-12"
              disabled={busy || !allDeclarationsChecked || risky}
              onClick={() => void publishPublic()}
            >
              確認公開發佈
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
export function HubCreatePage() {
  return (
    <HubShell>
      <HubCreatePageContent />
    </HubShell>
  );
}
