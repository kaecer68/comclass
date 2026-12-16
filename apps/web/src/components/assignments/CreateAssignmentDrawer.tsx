import { useEffect, useMemo, useState } from 'react';
import type {
  Assignment,
  AssignmentAttachment,
  Course,
  GradingMode,
  RubricCriterion,
  RubricSnapshot,
  SubmissionMode,
} from '@comclass/contracts';
import { buildDefaultRubricSnapshot } from '@comclass/contracts';
import { FileUp, Sparkles } from 'lucide-react';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { useToast } from '@comclass/ui';
import { formatDateTime } from '../../lib/assignment-labels.js';
import { RubricEditorTable } from './RubricEditorTable.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { Modal } from '../ui/Modal.js';
import { StatusPill } from '../ui/Chip.js';
import { cx } from '../ui/cx.js';

const ASSIGNMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

const MAX_BYTES = 25 * 1024 * 1024;

export interface CreateAssignmentDrawerProps {
  open: boolean;
  onClose: () => void;
  courses: Course[];
  onCreated: (assignment: Assignment) => void;
}

interface AttachmentState {
  attachmentId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  scanStatus: AssignmentAttachment['scanStatus'];
}

/**
 * 指派新作業（兩層漸進式表單）。
 * - 第 1 層：標題、班級、截止時間、遲交、說明、教師附件。
 * - 第 2 層：繳交方式、評分模式、AI 草擬、4 級制表格、同儕互評、給學生看評分標準。
 */
export function CreateAssignmentDrawer({ open, onClose, courses, onCreated }: CreateAssignmentDrawerProps) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [unitName, setUnitName] = useState('');
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [dueAt, setDueAt] = useState('');
  const [allowLate, setAllowLate] = useState(true);
  const [perCourseEnabled, setPerCourseEnabled] = useState(false);
  const [perCourseDue, setPerCourseDue] = useState<Record<string, { dueAt: string; allowLate: boolean }>>({});
  const [description, setDescription] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [submissionMode, setSubmissionMode] = useState<SubmissionMode>('individual');
  const [gradingMode, setGradingMode] = useState<GradingMode>('four_level');
  const [maxScore, setMaxScore] = useState(30);
  const [rubric, setRubric] = useState<RubricSnapshot>(() => buildDefaultRubricSnapshot());
  const [showRubricToStudents, setShowRubricToStudents] = useState(true);
  const [peerReviewEnabled, setPeerReviewEnabled] = useState(false);
  const [peerReviewCount, setPeerReviewCount] = useState(2);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [groupId, setGroupId] = useState('');
  const [groups, setGroups] = useState<Array<{ id: string; name: string }>>([]);
  const [attachment, setAttachment] = useState<AttachmentState | null>(null);
  const [attachmentStatus, setAttachmentStatus] = useState<'idle' | 'uploading' | 'scanning' | 'ready' | 'failed'>('idle');
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const token = getToken();
    if (!token) return;
    let active = true;
    void apiClient
      .listCommunityGroups(token)
      .then((response) => {
        if (!active) return;
        setGroups(response.groups.map((item) => ({ id: item.id, name: item.name })));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  const selectedCourses = useMemo(
    () => courses.filter((course) => courseIds.includes(course.id)),
    [courses, courseIds],
  );

  function resetForm() {
    setTitle('');
    setUnitName('');
    setCourseIds([]);
    setDueAt('');
    setAllowLate(true);
    setPerCourseEnabled(false);
    setPerCourseDue({});
    setDescription('');
    setAdvancedOpen(false);
    setSubmissionMode('individual');
    setGradingMode('four_level');
    setMaxScore(30);
    setRubric(buildDefaultRubricSnapshot());
    setShowRubricToStudents(true);
    setPeerReviewEnabled(false);
    setPeerReviewCount(2);
    setErrors({});
    setAiMessage(null);
    setAttachment(null);
    setAttachmentStatus('idle');
    setAttachmentError(null);
  }

  async function handleAiDraft() {
    const token = getToken();
    if (!token) return;
    setAiLoading(true);
    setAiMessage(null);
    try {
      const response = await apiClient.aiDraftAssignment(
        {
          unitName: unitName || title || '本次作業',
          ...(courseIds[0] ? { courseId: courseIds[0] } : {}),
          ...(description ? { notes: description } : {}),
        },
        token,
      );
      if (response.mode === 'ai') {
        setTitle(response.draft.suggestedTitle);
        setDescription(response.draft.suggestedDescription);
        setRubric(response.draft.rubricSnapshot);
      } else {
        setAiMessage(response.message ?? '目前未啟用 AI 模型，請直接編輯下方標準模板');
      }
      setAdvancedOpen(true);
    } catch {
      setAiMessage('目前未啟用 AI 模型，請直接編輯下方標準模板');
      setAdvancedOpen(true);
    } finally {
      setAiLoading(false);
    }
  }

  async function handleAttachment(file: File) {
    const token = getToken();
    setAttachmentError(null);
    if (!token) return;
    if (!ASSIGNMENT_MIME_TYPES.includes(file.type)) {
      setAttachmentError('不支援的附件類型（僅接受 PDF、JPEG、PNG、DOCX、PPTX）');
      return;
    }
    if (file.size > MAX_BYTES) {
      setAttachmentError('文件或圖片不可超過 25MB');
      return;
    }
    if (!groupId) {
      setAttachmentError('請先選擇附件要存放的班級交流空間');
      return;
    }
    setAttachmentStatus('uploading');
    try {
      const created = await apiClient.createCommunityAttachment(
        groupId,
        { fileName: file.name, mimeType: file.type, sizeBytes: file.size },
        token,
      );
      const upload = await fetch(created.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': file.type },
        body: file,
      });
      if (!upload.ok) throw new Error('檔案上傳失敗，請稍後再試一次。');
      await apiClient.finalizeCommunityAttachment(groupId, created.attachment.id, token);
      setAttachmentStatus('scanning');
      setAttachment({
        attachmentId: created.attachment.id,
        name: created.attachment.fileName,
        mimeType: created.attachment.mimeType,
        sizeBytes: created.attachment.sizeBytes,
        scanStatus: 'scanning',
      });
      const timer = window.setInterval(() => {
        void apiClient
          .getCommunityAttachment(created.attachment.id, token)
          .then((meta) => {
            if (meta.status === 'ready') {
              window.clearInterval(timer);
              setAttachmentStatus('ready');
              setAttachment((current) =>
                current ? { ...current, scanStatus: 'ready' } : current,
              );
            } else if (meta.status === 'failed' || meta.status === 'quarantined') {
              window.clearInterval(timer);
              setAttachmentStatus('failed');
            }
          })
          .catch(() => undefined);
      }, 2000);
    } catch (caught) {
      setAttachmentStatus('failed');
      setAttachmentError(getErrorMessage(caught));
    }
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = '請填寫作業標題';
    if (courseIds.length === 0) next.courses = '請至少選擇一個班級';
    if (!dueAt) next.dueAt = '請選擇截止時間';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    const token = getToken();
    if (!token) return;
    if (!validate()) return;
    setSubmitting(true);
    try {
      const perCourseDueAt = perCourseEnabled
        ? Object.fromEntries(
            Object.entries(perCourseDue)
              .filter(([, value]) => Boolean(value.dueAt))
              .map(([courseId, value]) => [
                courseId,
                { dueAt: new Date(value.dueAt).toISOString(), allowLate: value.allowLate },
              ]),
          )
        : undefined;
      const assignment = await apiClient.createAssignment(
        {
          title: title.trim(),
          courseIds,
          dueAt: new Date(dueAt).toISOString(),
          allowLate,
          description,
          attachments: attachment
            ? [
                {
                  attachmentId: attachment.attachmentId,
                  name: attachment.name,
                  mimeType: attachment.mimeType,
                  s3Key: null,
                  originalKey: null,
                  scanStatus: attachment.scanStatus,
                  sizeBytes: attachment.sizeBytes,
                },
              ]
            : [],
          ...(unitName ? { unitName } : {}),
          ...(perCourseDueAt && Object.keys(perCourseDueAt).length > 0 ? { perCourseDueAt } : {}),
          competencyTags: [],
          submissionMode,
          gradingMode,
          maxScore,
          rubricSnapshot: gradingMode === 'four_level' ? rubric : null,
          showRubricToStudents,
          peerReviewEnabled,
          peerReviewCount,
        },
        token,
      );
      toast.show({ title: `已指派作業給 ${courseIds.length} 個班級`, variant: 'success' });
      onCreated(assignment);
      resetForm();
      onClose();
    } catch (caught) {
      toast.show({ title: '指派失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="指派新作業"
      description="必填欄位填完即可指派；進階設定可先略過。"
      footer={
        <>
          <AppButton variant="primary" loading={submitting} onClick={() => void handleSubmit()}>
            指派作業
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid min-w-0 gap-4">
        {/* 第 1 層 */}
        <div className="grid min-w-0 gap-3">
          <div className="grid min-w-0 gap-1">
            <label className="text-title font-bold text-text-primary" htmlFor="assignment-title">
              作業標題
            </label>
            <input
              id="assignment-title"
              type="text"
              value={title}
              maxLength={200}
              aria-invalid={errors.title ? 'true' : undefined}
              aria-describedby={errors.title ? 'assignment-title-error' : undefined}
              onChange={(event) => setTitle(event.target.value)}
              className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            />
            {errors.title ? (
              <p id="assignment-title-error" role="alert" className="text-body font-semibold text-text-primary">
                {errors.title}
              </p>
            ) : null}
          </div>

          <div className="grid min-w-0 gap-1">
            <label className="text-title font-bold text-text-primary" htmlFor="assignment-unit">
              單元名稱（選填）
            </label>
            <input
              id="assignment-unit"
              type="text"
              value={unitName}
              maxLength={120}
              onChange={(event) => setUnitName(event.target.value)}
              className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            />
          </div>

          <div
            role="group"
            aria-labelledby="assignment-courses-label"
            aria-describedby={errors.courses ? 'assignment-courses-error' : undefined}
            className="grid min-w-0 gap-2"
          >
            <p id="assignment-courses-label" className="text-title font-bold text-text-primary">
              指派班級
            </p>
            {courses.length === 0 ? (
              <p className="text-body text-text-secondary">目前沒有可指派的班級。</p>
            ) : (
              courses.map((course) => {
                const checked = courseIds.includes(course.id);
                return (
                  <label
                    key={course.id}
                    className="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface-canvas px-3"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCourseIds((current) =>
                          current.includes(course.id)
                            ? current.filter((id) => id !== course.id)
                            : [...current, course.id],
                        )
                      }
                      className="h-6 w-6 shrink-0"
                    />
                    <span className="min-w-0 break-words text-body text-text-primary">{course.name}</span>
                  </label>
                );
              })
            )}
            {errors.courses ? (
              <p id="assignment-courses-error" role="alert" className="text-body font-semibold text-text-primary">
                {errors.courses}
              </p>
            ) : null}
          </div>

          <div className="grid min-w-0 gap-1">
            <label className="text-title font-bold text-text-primary" htmlFor="assignment-due">
              截止時間
            </label>
            <input
              id="assignment-due"
              type="datetime-local"
              value={dueAt}
              aria-invalid={errors.dueAt ? 'true' : undefined}
              aria-describedby={errors.dueAt ? 'assignment-due-error' : undefined}
              onChange={(event) => setDueAt(event.target.value)}
              className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            />
            {errors.dueAt ? (
              <p id="assignment-due-error" role="alert" className="text-body font-semibold text-text-primary">
                {errors.dueAt}
              </p>
            ) : null}
          </div>

          {courseIds.length > 1 ? (
            <label className="flex min-h-12 min-w-0 items-center gap-2">
              <input
                type="checkbox"
                checked={perCourseEnabled}
                onChange={(event) => setPerCourseEnabled(event.target.checked)}
                className="h-6 w-6 shrink-0"
              />
              <span className="text-body text-text-primary">各班不同截止時間</span>
            </label>
          ) : null}

          {perCourseEnabled ? (
            <div className="grid min-w-0 gap-2">
              {selectedCourses.map((course) => {
                const value = perCourseDue[course.id] ?? { dueAt: '', allowLate };
                return (
                  <div
                    key={course.id}
                    className="flex min-w-0 flex-wrap items-center gap-2 rounded-control bg-surface-canvas p-2"
                  >
                    <span className="min-w-0 flex-1 break-words text-body font-semibold text-text-primary">
                      {course.name}
                    </span>
                    <input
                      type="datetime-local"
                      aria-label={`${course.name} 截止時間`}
                      value={value.dueAt}
                      onChange={(event) =>
                        setPerCourseDue((current) => ({
                          ...current,
                          [course.id]: { ...value, dueAt: event.target.value },
                        }))
                      }
                      className="min-h-12 min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    />
                    <label className="flex min-h-12 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={value.allowLate}
                        onChange={(event) =>
                          setPerCourseDue((current) => ({
                            ...current,
                            [course.id]: { ...value, allowLate: event.target.checked },
                          }))
                        }
                        className="h-6 w-6 shrink-0"
                      />
                      <span className="text-body text-text-primary">允許遲交</span>
                    </label>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="flex min-h-12 items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={allowLate}
              aria-labelledby="assignment-late-label"
              onClick={() => setAllowLate((value) => !value)}
              className={cx(
                'inline-flex min-h-12 min-w-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                allowLate
                  ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                  : 'border-border-control bg-surface-elevated text-text-primary',
              )}
            >
              {allowLate ? '允許遲交：開' : '允許遲交：關'}
            </button>
            <span id="assignment-late-label" className="text-body text-text-primary">
              允許遲交
            </span>
          </div>

          <div className="grid min-w-0 gap-1">
            <label className="text-title font-bold text-text-primary" htmlFor="assignment-description">
              作業說明
            </label>
            <textarea
              id="assignment-description"
              rows={4}
              value={description}
              maxLength={5000}
              onChange={(event) => setDescription(event.target.value)}
              className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
            />
          </div>

          <div className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-canvas p-3">
            <p className="text-title font-bold text-text-primary">教師附件</p>
            {groups.length > 0 ? (
              <div className="grid min-w-0 gap-1">
                <label className="text-body text-text-primary" htmlFor="assignment-attachment-group">
                  附件存放的班級交流空間
                </label>
                <select
                  id="assignment-attachment-group"
                  value={groupId}
                  onChange={(event) => setGroupId(event.target.value)}
                  className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  <option value="">請選擇班級交流空間</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-body text-text-secondary">
                目前沒有可用的班級交流空間，附件請先於交流空間上傳後再指派。
              </p>
            )}
            <label className="inline-flex min-h-12 items-center gap-2">
              <AppIcon icon={FileUp} className="h-5 w-5 shrink-0" />
              <span className="text-body text-text-primary">選擇附件</span>
              <input
                type="file"
                className="sr-only"
                aria-label="選擇附件"
                accept=".pdf,.jpg,.jpeg,.png,.docx,.pptx"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleAttachment(file);
                }}
              />
            </label>
            {attachmentError ? (
              <p role="alert" className="text-body font-semibold text-text-primary">
                {attachmentError}
              </p>
            ) : null}
            {attachment ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="min-w-0 truncate text-body text-text-primary">{attachment.name}</span>
                <StatusPill tone={attachmentStatus === 'ready' ? 'live' : attachmentStatus === 'failed' ? 'warn' : 'neutral'}>
                  {attachmentStatus === 'uploading'
                    ? '上傳中…'
                    : attachmentStatus === 'scanning'
                      ? '安全檢查中…'
                      : attachmentStatus === 'failed'
                        ? '處理失敗'
                        : '檔案已安全上傳 ✓'}
                </StatusPill>
                <span className="text-meta text-text-secondary">{formatDateTime(new Date().toISOString())}</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* 第 2 層 */}
        <div className="grid min-w-0 gap-3">
          <AppButton
            variant="ghost"
            aria-expanded={advancedOpen}
            aria-controls="assignment-advanced"
            onClick={() => setAdvancedOpen((value) => !value)}
          >
            進階設定
          </AppButton>

          {advancedOpen ? (
            <div id="assignment-advanced" className="grid min-w-0 gap-3">
              <div
                role="radiogroup"
                aria-label="繳交方式"
                className="flex min-w-0 flex-wrap gap-2"
              >
                {(
                  [
                    { key: 'individual', label: '個人' },
                    { key: 'group', label: '分組' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={submissionMode === option.key}
                    onClick={() => setSubmissionMode(option.key)}
                    className={cx(
                      'inline-flex min-h-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                      submissionMode === option.key
                        ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                        : 'border-border-control bg-surface-elevated text-text-primary',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {submissionMode === 'group' ? (
                <p className="text-body text-text-secondary">
                  分組會沿用課堂分組；自訂組別與成員可在指派後於作業詳情調整。
                </p>
              ) : null}

              <div role="radiogroup" aria-label="評分模式" className="flex min-w-0 flex-wrap gap-2">
                {(
                  [
                    { key: 'none', label: '不計分' },
                    { key: 'points', label: '自訂總分' },
                    { key: 'four_level', label: '4 級制評分規準' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    role="radio"
                    aria-checked={gradingMode === option.key}
                    onClick={() => setGradingMode(option.key)}
                    className={cx(
                      'inline-flex min-h-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                      gradingMode === option.key
                        ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                        : 'border-border-control bg-surface-elevated text-text-primary',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {gradingMode === 'points' ? (
                <div className="grid min-w-0 gap-1">
                  <label className="text-title font-bold text-text-primary" htmlFor="assignment-max-score">
                    總分
                  </label>
                  <input
                    id="assignment-max-score"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000}
                    value={maxScore}
                    onChange={(event) => setMaxScore(Number(event.target.value))}
                    className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  />
                </div>
              ) : null}

              <div className="grid min-w-0 gap-2 rounded-tile border border-dashed border-border-control bg-surface-panel p-3">
                <AppButton
                  variant="outline"
                  icon={<AppIcon icon={Sparkles} />}
                  loading={aiLoading}
                  onClick={() => void handleAiDraft()}
                >
                  AI 依 108 課綱幫我草擬任務與評分規準
                </AppButton>
                {aiMessage ? (
                  <p role="status" className="break-words text-body text-text-secondary">
                    {aiMessage}
                  </p>
                ) : null}
              </div>

              {gradingMode === 'four_level' ? (
                <RubricEditorTable
                  criteria={rubric.criteria as RubricCriterion[]}
                  onChange={(criteria) => setRubric({ ...rubric, criteria })}
                />
              ) : null}

              <div className="flex min-h-12 items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={peerReviewEnabled}
                  aria-labelledby="assignment-peer-label"
                  onClick={() => setPeerReviewEnabled((value) => !value)}
                  className={cx(
                    'inline-flex min-h-12 min-w-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                    peerReviewEnabled
                      ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                      : 'border-border-control bg-surface-elevated text-text-primary',
                  )}
                >
                  {peerReviewEnabled ? '開放同儕互評：開' : '開放同儕互評：關'}
                </button>
                <span id="assignment-peer-label" className="text-body text-text-primary">
                  開放同儕互評
                </span>
              </div>

              {peerReviewEnabled ? (
                <div className="grid min-w-0 gap-1">
                  <label className="text-title font-bold text-text-primary" htmlFor="assignment-peer-count">
                    每位學生互評份數
                  </label>
                  <input
                    id="assignment-peer-count"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={5}
                    value={peerReviewCount}
                    onChange={(event) => setPeerReviewCount(Number(event.target.value))}
                    className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                  />
                </div>
              ) : null}

              <div className="flex min-h-12 items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={showRubricToStudents}
                  aria-labelledby="assignment-show-rubric-label"
                  onClick={() => setShowRubricToStudents((value) => !value)}
                  className={cx(
                    'inline-flex min-h-12 min-w-12 items-center rounded-full border px-4 text-body font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                    showRubricToStudents
                      ? 'border-role-teacher bg-role-teacher-soft text-role-teacher-strong'
                      : 'border-border-control bg-surface-elevated text-text-primary',
                  )}
                >
                  {showRubricToStudents ? '讓學生看到評分標準：開' : '讓學生看到評分標準：關'}
                </button>
                <span id="assignment-show-rubric-label" className="text-body text-text-primary">
                  讓學生看到評分標準
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
