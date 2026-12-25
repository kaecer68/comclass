import { useEffect, useMemo, useState } from 'react';
import { Button, useToast } from '@comclass/ui';
import type { LessonAST, LessonBlock, VideoRecording } from '@comclass/contracts';
import { validateHubEmbedUrl } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../lib/api-client.js';
import { hubApi } from '../lib/hub-api-client.js';
import { Modal } from './ui/Modal.js';

type PromptType = 'reflection' | 'single_choice';
type DeclarationKey =
  | 'originalWork'
  | 'noTextbookScans'
  | 'noStudentPii'
  | 'embedSourceAuthorized';
type PublishLicense = 'cc_by' | 'cc_by_sa' | 'cc_by_nc_sa' | 'cc0';

interface CheckpointDraft {
  triggerValue: number;
  promptType: PromptType;
  prompt: string;
  optionsText: string;
}

const SUBJECTS = ['國語文', '英文', '數學', '自然科學', '社會', '探究與實作', '綜合'];
const GRADE_BANDS = ['國小', '國中', '高中', '高職'];
const LICENSE_OPTIONS: Array<{ value: PublishLicense; label: string }> = [
  { value: 'cc_by', label: 'CC BY 4.0' },
  { value: 'cc_by_sa', label: 'CC BY-SA 4.0' },
  { value: 'cc_by_nc_sa', label: 'CC BY-NC-SA 4.0' },
  { value: 'cc0', label: 'CC0' },
];
const DECLARATIONS: Array<{ key: DeclarationKey; label: string }> = [
  { key: 'originalWork', label: '內容為本人原創，或已取得公開分享與改作授權。' },
  { key: 'noTextbookScans', label: '已移除出版社課本、習作或題庫掃描圖片與文字。' },
  { key: 'noStudentPii', label: '不包含學生影像、聲音、姓名、座號或可辨識個資。' },
  { key: 'embedSourceAuthorized', label: '外部來源為原權利人公開分享，且保留原授權標示。' },
];
const EMPTY_DECLARATIONS: Record<DeclarationKey, boolean> = {
  originalWork: false,
  noTextbookScans: false,
  noStudentPii: false,
  embedSourceAuthorized: false,
};

function hasRiskyContent(text: string): boolean {
  return /(康軒|翰林|南一|龍騰|泰宇|三民).{0,8}(課本|習作|題庫|截圖|掃描)|新聞轉貼全文|未授權圖片|學生姓名|學生座號/.test(
    text,
  );
}

function parseOptions(text: string): string[] {
  return text
    .split(/[,\n，、]/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function defaultCheckpoint(): CheckpointDraft {
  return { triggerValue: 15, promptType: 'reflection', prompt: '', optionsText: '' };
}

export interface RecordingRemixModalProps {
  open: boolean;
  onClose: () => void;
  recording: VideoRecording | null;
  onSavedLesson?: (lessonId: string) => void;
}

/**
 * 課堂錄影二度編排：剪輯區間＋時間軸檢核題，可存回校內教案或發佈至 Learn Hub。
 */
export function RecordingRemixModal({
  open,
  onClose,
  recording,
  onSavedLesson,
}: RecordingRemixModalProps) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('自然科學');
  const [gradeBand, setGradeBand] = useState('國中');
  const [summary, setSummary] = useState('');
  const [startSeconds, setStartSeconds] = useState(0);
  const [endSeconds, setEndSeconds] = useState(60);
  const [embedUrl, setEmbedUrl] = useState('');
  const [checkpoints, setCheckpoints] = useState<CheckpointDraft[]>([defaultCheckpoint()]);
  const [licenseType, setLicenseType] = useState<PublishLicense>('cc_by');
  const [containsStudentMedia, setContainsStudentMedia] = useState(false);
  const [studentMediaRelease, setStudentMediaRelease] = useState(false);
  const [declarations, setDeclarations] = useState<Record<DeclarationKey, boolean>>({
    ...EMPTY_DECLARATIONS,
  });
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null);
  const [savedLessonId, setSavedLessonId] = useState<string | null>(null);
  const [publishedResourceId, setPublishedResourceId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !recording) return;
    setTitle(`${recording.title}（互動剪輯課）`);
    setSubject('自然科學');
    setGradeBand('國中');
    setSummary('');
    setStartSeconds(0);
    setEndSeconds(Math.max(recording.durationSeconds || 0, 60));
    setEmbedUrl('');
    setCheckpoints([defaultCheckpoint()]);
    setLicenseType('cc_by');
    setContainsStudentMedia(false);
    setStudentMediaRelease(false);
    setDeclarations({ ...EMPTY_DECLARATIONS });
    setBusy(null);
    setSavedLessonId(null);
    setPublishedResourceId(null);
  }, [open, recording?.id]);

  const clipError = useMemo(() => {
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
      return '請輸入有效的裁剪秒數。';
    }
    if (startSeconds < 0) return '裁剪開始秒數不可小於 0。';
    if (startSeconds >= endSeconds) return '裁剪結束秒數必須大於開始秒數。';
    return null;
  }, [startSeconds, endSeconds]);

  const checkpointIssues = useMemo(() => {
    const issues: string[] = [];
    checkpoints.forEach((checkpoint, index) => {
      const hasContent = Boolean(checkpoint.prompt.trim() || checkpoint.optionsText.trim());
      if (!hasContent) return;
      if (!Number.isInteger(checkpoint.triggerValue) || checkpoint.triggerValue < 0) {
        issues.push(`第 ${index + 1} 題的秒數需為 0 以上的整數。`);
      }
      if (!checkpoint.prompt.trim()) {
        issues.push(`第 ${index + 1} 題請填寫題目文字。`);
      }
      if (
        checkpoint.promptType === 'single_choice' &&
        parseOptions(checkpoint.optionsText).length < 2
      ) {
        issues.push(`第 ${index + 1} 題單選檢核至少需要 2 個選項（以逗號或換行分隔）。`);
      }
    });
    return issues;
  }, [checkpoints]);

  const activeDrafts = useMemo(
    () => checkpoints.filter((checkpoint) => checkpoint.prompt.trim().length > 0),
    [checkpoints],
  );
  const riskyContent = useMemo(() => {
    const scanText = [
      title,
      summary,
      embedUrl,
      ...checkpoints.map((checkpoint) => `${checkpoint.prompt} ${checkpoint.optionsText}`),
    ].join(' ');
    return hasRiskyContent(scanText);
  }, [title, summary, embedUrl, checkpoints]);
  const allDeclarationsChecked = DECLARATIONS.every((item) => declarations[item.key]);

  function buildBlocks(includeSchoolAssetId = true): LessonAST['blocks'] {
    if (!recording) return [];
    const trimmedUrl = embedUrl.trim();
    const embedValidation = trimmedUrl ? validateHubEmbedUrl(trimmedUrl) : null;
    const isYoutube = Boolean(embedValidation?.ok && embedValidation.provider === 'youtube');
    const mediaIntroPayload: Extract<LessonBlock, { type: 'media_intro' }>['payload'] = {
      provider: isYoutube ? 'youtube' : 'upload',
      checkpoints: activeDrafts.map((checkpoint) => ({
        atSeconds: checkpoint.triggerValue,
        label: checkpoint.prompt.trim(),
      })),
    };
    if (isYoutube && trimmedUrl) {
      mediaIntroPayload.mediaUrl = trimmedUrl;
    } else if (includeSchoolAssetId) {
      mediaIntroPayload.assetId = recording.id;
    }
    const blocks: LessonAST['blocks'] = [
      {
        id: crypto.randomUUID(),
        type: 'media_intro',
        phase: 'in_class',
        order: 0,
        title: title.trim() || '互動剪輯課',
        curriculumCodes: [],
        payload: mediaIntroPayload,
      },
    ];
    let order = 1;
    const singleChoiceQuestions = activeDrafts
      .filter(
        (checkpoint) =>
          checkpoint.promptType === 'single_choice' &&
          parseOptions(checkpoint.optionsText).length >= 2,
      )
      .map((checkpoint) => ({
        id: crypto.randomUUID(),
        kind: 'single_choice' as const,
        prompt: checkpoint.prompt.trim(),
        options: parseOptions(checkpoint.optionsText),
        correctIndex: 0,
      }));
    if (singleChoiceQuestions.length > 0) {
      blocks.push({
        id: crypto.randomUUID(),
        type: 'quiz',
        phase: 'in_class',
        order: order++,
        title: '時間軸檢核題',
        curriculumCodes: [],
        payload: {
          showResultAfterSubmit: true,
          questions: singleChoiceQuestions,
        },
      });
    }
    const reflectionPrompts = activeDrafts
      .filter((checkpoint) => checkpoint.promptType === 'reflection')
      .map((checkpoint) => checkpoint.prompt.trim());
    if (reflectionPrompts.length > 0) {
      blocks.push({
        id: crypto.randomUUID(),
        type: 'reflection',
        phase: 'in_class',
        order: order++,
        title: '反思提問',
        curriculumCodes: [],
        payload: {
          prompts: reflectionPrompts,
          aiSocraticEnabled: false,
          includeInPortfolio: true,
        },
      });
    }
    return blocks;
  }

  function validCheckpoints() {
    return activeDrafts.map((checkpoint) => {
      const options = parseOptions(checkpoint.optionsText);
      return {
        triggerType: 'timestamp_sec' as const,
        triggerValue: checkpoint.triggerValue,
        promptType: checkpoint.promptType,
        payload: {
          prompt: checkpoint.prompt.trim(),
          ...(checkpoint.promptType === 'single_choice' ? { options, answer: 0 } : {}),
        },
      };
    });
  }

  const saveDisabled =
    busy !== null || !title.trim() || Boolean(clipError) || checkpointIssues.length > 0;
  const publishDisabled =
    saveDisabled ||
    (containsStudentMedia && !studentMediaRelease) ||
    !allDeclarationsChecked ||
    riskyContent;

  if (!recording) return null;

  function updateCheckpoint(index: number, patch: Partial<CheckpointDraft>) {
    setCheckpoints((current) =>
      current.map((checkpoint, currentIndex) =>
        currentIndex === index ? { ...checkpoint, ...patch } : checkpoint,
      ),
    );
  }

  function addCheckpoint() {
    setCheckpoints((current) => [
      ...current,
      {
        triggerValue: (current.at(-1)?.triggerValue ?? 0) + 15,
        promptType: 'reflection',
        prompt: '',
        optionsText: '',
      },
    ]);
  }

  function removeCheckpoint(index: number) {
    setCheckpoints((current) => current.filter((_, currentIndex) => currentIndex !== index));
  }

  async function saveToLesson() {
    if (saveDisabled) return;
    setBusy('save');
    try {
      const lesson = await apiClient.createLesson({
        title: title.trim(),
        subject,
        gradeBand,
        visibility: 'private',
        contentLicense: 'cc_by_sa',
        ast: {
          schemaVersion: 1,
          blocks: buildBlocks(true),
        },
      });
      setSavedLessonId(lesson.id);
      onSavedLesson?.(lesson.id);
      toast.show({ title: '已存回校內我的教案', variant: 'success' });
    } catch (cause) {
      toast.show({
        title: '存回教案失敗',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setBusy(null);
    }
  }

  async function publishToHub() {
    if (publishDisabled) return;
    setBusy('publish');
    try {
      const result = await hubApi.bridgePublish({
        resourceType: 'interactive_video',
        title: title.trim(),
        summary: summary.trim(),
        subject,
        gradeBand,
        licenseType,
        embedUrl: embedUrl.trim() || null,
        snapshot: {
          clipRange: { startSeconds, endSeconds },
          blocks: buildBlocks(false),
        },
        checkpoints: validCheckpoints(),
        copyrightDeclarations: { ...declarations },
        containsStudentMedia,
        studentMediaRelease: containsStudentMedia ? studentMediaRelease : false,
      });
      setPublishedResourceId(result.hubResourceId);
      toast.show({ title: '已公開發佈至 Learn Hub', variant: 'success' });
    } catch (cause) {
      toast.show({
        title: '公開發佈失敗',
        description: getErrorMessage(cause),
        variant: 'error',
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="二度編排／轉存互動課"
      description="剪輯課堂錄影精華、加入時間軸檢核題，可先存回我的教案，或通過授權與著作權把關後發佈到 Learn Hub。"
      wide
    >
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-body font-semibold text-text-primary sm:col-span-2">
            標題
            <input
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="例如：潮間帶觀察（互動剪輯課）"
            />
          </label>
          <label className="grid gap-1 text-body font-semibold text-text-primary">
            學科
            <select
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            >
              {SUBJECTS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-body font-semibold text-text-primary">
            年段
            <select
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={gradeBand}
              onChange={(event) => setGradeBand(event.target.value)}
            >
              {GRADE_BANDS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-body font-semibold text-text-primary sm:col-span-2">
            簡介（選填）
            <textarea
              className="min-h-24 w-full rounded-control border border-border-control bg-surface-canvas px-3 py-2 text-body"
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="簡短說明這堂剪輯課的學習重點"
            />
          </label>
          <label className="grid gap-1 text-body font-semibold text-text-primary">
            裁剪開始秒數
            <input
              type="number"
              min={0}
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={Number.isNaN(startSeconds) ? '' : startSeconds}
              onChange={(event) =>
                setStartSeconds(event.target.value === '' ? Number.NaN : Number(event.target.value))
              }
            />
          </label>
          <label className="grid gap-1 text-body font-semibold text-text-primary">
            裁剪結束秒數
            <input
              type="number"
              min={0}
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={Number.isNaN(endSeconds) ? '' : endSeconds}
              onChange={(event) =>
                setEndSeconds(event.target.value === '' ? Number.NaN : Number(event.target.value))
              }
            />
          </label>
          <label className="grid gap-1 text-body font-semibold text-text-primary sm:col-span-2">
            公開來源影片網址（選填）
            <input
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={embedUrl}
              onChange={(event) => setEmbedUrl(event.target.value)}
              placeholder="例如 YouTube 連結，供公開分享時搭配播放"
            />
          </label>
        </div>

        {clipError ? (
          <p role="alert" className="rounded-tile bg-accent-warn-soft px-3 py-2 text-body font-semibold text-accent-warn">
            {clipError}
          </p>
        ) : null}

        <section className="grid gap-3 rounded-tile border border-border-subtle bg-surface-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-title font-bold text-text-primary">時間軸檢核題</h3>
            <Button variant="secondary" className="min-h-12" onClick={addCheckpoint}>
              新增檢核題
            </Button>
          </div>
          <div className="grid gap-3">
            {checkpoints.map((checkpoint, index) => (
              <fieldset
                key={index}
                className="grid gap-2 rounded-xl border border-border-subtle bg-surface-elevated p-3"
              >
                <legend className="px-1 text-body font-bold text-text-primary">
                  第 {index + 1} 題
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-body font-semibold text-text-primary">
                    第 {index + 1} 題秒數
                    <input
                      type="number"
                      min={0}
                      className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                      value={
                        Number.isNaN(checkpoint.triggerValue) ? '' : checkpoint.triggerValue
                      }
                      onChange={(event) =>
                        updateCheckpoint(index, {
                          triggerValue: event.target.value === '' ? Number.NaN : Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  <label className="grid gap-1 text-body font-semibold text-text-primary">
                    第 {index + 1} 題題型
                    <select
                      className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                      value={checkpoint.promptType}
                      onChange={(event) =>
                        updateCheckpoint(index, {
                          promptType: event.target.value as PromptType,
                        })
                      }
                    >
                      <option value="reflection">反思提問</option>
                      <option value="single_choice">單選檢核</option>
                    </select>
                  </label>
                </div>
                <label className="grid gap-1 text-body font-semibold text-text-primary">
                  第 {index + 1} 題題目
                  <input
                    className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
                    value={checkpoint.prompt}
                    onChange={(event) => updateCheckpoint(index, { prompt: event.target.value })}
                    placeholder="例如：觀察到什麼證據？"
                  />
                </label>
                {checkpoint.promptType === 'single_choice' ? (
                  <label className="grid gap-1 text-body font-semibold text-text-primary">
                    第 {index + 1} 題選項（以逗號或換行分隔）
                    <textarea
                      className="min-h-20 w-full rounded-control border border-border-control bg-surface-canvas px-3 py-2 text-body"
                      value={checkpoint.optionsText}
                      onChange={(event) =>
                        updateCheckpoint(index, { optionsText: event.target.value })
                      }
                      placeholder={'選項一, 選項二, 選項三'}
                    />
                  </label>
                ) : null}
                <div>
                  <Button
                    variant="ghost"
                    className="min-h-12"
                    onClick={() => removeCheckpoint(index)}
                  >
                    刪除
                  </Button>
                </div>
              </fieldset>
            ))}
          </div>
          {checkpointIssues.length > 0 ? (
            <p role="alert" className="text-body font-semibold text-accent-warn">
              {checkpointIssues.join(' ')}
            </p>
          ) : null}
        </section>

        <section className="grid gap-3 rounded-tile border border-border-subtle bg-surface-elevated p-3">
          <h3 className="text-title font-bold text-text-primary">存回校內我的教案</h3>
          <p className="text-body text-text-secondary">
            存回自己班上不觸發公開審查，教案維持私人，可再從教案管理繼續編輯。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              className="min-h-12"
              disabled={saveDisabled}
              onClick={() => void saveToLesson()}
            >
              存回校內我的教案
            </Button>
            {savedLessonId ? (
              <a
                href={`/teacher/lessons/${savedLessonId}/edit`}
                className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-canvas px-4 text-body font-semibold text-accent-primary-text"
              >
                前往教案編輯頁
              </a>
            ) : null}
          </div>
        </section>

        <section className="grid gap-3 rounded-tile border border-border-subtle bg-surface-panel p-3">
          <h3 className="text-title font-bold text-text-primary">公開發佈至 Learn Hub</h3>
          <label className="grid gap-1 text-body font-semibold text-text-primary">
            公開發佈授權
            <select
              className="min-h-12 w-full rounded-control border border-border-control bg-surface-canvas px-3 text-title"
              value={licenseType}
              onChange={(event) => setLicenseType(event.target.value as PublishLicense)}
            >
              {LICENSE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle bg-surface-elevated px-3 py-2 text-body font-semibold text-text-primary">
            <input
              type="checkbox"
              checked={containsStudentMedia}
              onChange={(event) => {
                setContainsStudentMedia(event.target.checked);
                if (!event.target.checked) setStudentMediaRelease(false);
              }}
            />
            本影片包含學生影像或聲音
          </label>
          {containsStudentMedia ? (
            <div className="grid gap-2">
              <label className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle bg-surface-elevated px-3 py-2 text-body font-semibold text-text-primary">
                <input
                  type="checkbox"
                  checked={studentMediaRelease}
                  onChange={(event) => setStudentMediaRelease(event.target.checked)}
                />
                已取得學生及監護人之公開影像／聲音授權同意
              </label>
              {!studentMediaRelease ? (
                <p role="alert" className="text-body font-semibold text-accent-warn">
                  影片含學生影像或聲音時，請先取得學生及監護人授權同意才能公開發佈。
                </p>
              ) : null}
            </div>
          ) : null}

          <fieldset className="grid gap-2">
            <legend className="text-body font-bold text-text-primary">
              著作權清潔具結（四項皆須確認）
            </legend>
            {DECLARATIONS.map((item) => (
              <label
                key={item.key}
                className="flex min-h-12 items-start gap-3 rounded-control border border-border-subtle bg-surface-elevated px-3 py-2 text-body text-text-primary"
              >
                <input
                  type="checkbox"
                  checked={declarations[item.key]}
                  onChange={(event) =>
                    setDeclarations((current) => ({
                      ...current,
                      [item.key]: event.target.checked,
                    }))
                  }
                />
                <span>{item.label}</span>
              </label>
            ))}
          </fieldset>

          {riskyContent ? (
            <p role="alert" className="rounded-tile bg-accent-warn-soft px-3 py-2 text-body font-semibold text-accent-warn">
              偵測到疑似出版社教科書掃描或學生個資字樣，請修改內容後再公開發佈。
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="min-h-12"
              disabled={publishDisabled}
              onClick={() => void publishToHub()}
            >
              公開發佈至 Learn Hub
            </Button>
            {publishedResourceId ? (
              <a
                href={`/hub/resources/${publishedResourceId}`}
                className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface-canvas px-4 text-body font-semibold text-accent-primary-text"
              >
                查看公開資源
              </a>
            ) : null}
          </div>
        </section>
      </div>
    </Modal>
  );
}
