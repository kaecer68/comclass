import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type {
  AiPregradeDraft,
  AnnotationPin as AnnotationPinData,
  RubricSelectionMap,
  TeacherDistributionDetail,
  TeacherGradeRow,
} from '@comclass/contracts';
import { Save, Undo2 } from 'lucide-react';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { useToast } from '@comclass/ui';
import { COMMENT_PHRASES } from '../../lib/assignment-labels.js';
import type { RotationDeg } from '../../lib/annotation-math.js';
import { GradingFilterBar } from './GradingFilterBar.js';
import type { GradingFilterKey } from './GradingFilterBar.js';
import { ZeroPendingCard } from './ZeroPendingCard.js';
import { StudentSwitchBar } from './StudentSwitchBar.js';
import { SubmissionPreviewCanvas } from './SubmissionPreviewCanvas.js';
import { RubricLevelButtons } from './RubricLevelButtons.js';
import { GroupScoreAdjuster } from './GroupScoreAdjuster.js';
import { AiPregradePanel } from './AiPregradePanel.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { ReturnForCorrectionDialog } from './ReturnForCorrectionDialog.js';
import { PublishGradesDialog } from './PublishGradesDialog.js';
import { Modal } from '../ui/Modal.js';
import { MissingReminderPanel } from './MissingReminderPanel.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { EmptyState, ErrorState, Skeleton } from '../ui/StateViews.js';

export interface GradingWorkbenchProps {
  distributionId: string;
  /** 草稿儲存或發布後通知上層刷新 */
  onChanged?: () => void;
}

function filterRows(rows: TeacherGradeRow[], key: GradingFilterKey): TeacherGradeRow[] {
  switch (key) {
    case 'pending':
      return rows.filter(
        (row) => row.submissionId && row.submissionStatus !== 'returned' && row.gradingStatus === 'ungraded',
      );
    case 'graded':
      return rows.filter(
        (row) => row.submissionId && row.submissionStatus !== 'returned' && row.gradingStatus !== 'ungraded',
      );
    case 'returned':
      return rows.filter((row) => row.submissionStatus === 'returned');
    case 'missing':
      return rows.filter((row) => !row.submissionId);
    default:
      return rows;
  }
}

/**
 * 批改工作台：左覽、右評、上篩選。
 * - 5 顆狀態篩選膠囊、待批改歸零引導卡、缺交催繳、分組全組＋微調、AI 初評參考框。
 */
export function GradingWorkbench({ distributionId, onChanged }: GradingWorkbenchProps) {
  const toast = useToast();
  const flags = useModuleFlags();
  const [detail, setDetail] = useState<TeacherDistributionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [filter, setFilter] = useState<GradingFilterKey>('pending');
  const [currentStudentId, setCurrentStudentId] = useState<string | null>(null);
  const [selections, setSelections] = useState<RubricSelectionMap>({});
  const [comment, setComment] = useState('');
  const [adjustments, setAdjustments] = useState<Record<string, number>>({});
  const [rotation, setRotation] = useState<RotationDeg>(0);
  const [zoom, setZoom] = useState(1);
  const [annotations, setAnnotations] = useState<AnnotationPinData[]>([]);
  const [annotating, setAnnotating] = useState(false);
  const [markupDirty, setMarkupDirty] = useState(false);
  const [pendingStudentId, setPendingStudentId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savingMarkup, setSavingMarkup] = useState(false);
  const [returning, setReturning] = useState(false);
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [reminder, setReminder] = useState<{ lastSentAt: string | null; cooldownRemainingSeconds: number }>({
    lastSentAt: null,
    cooldownRemainingSeconds: 0,
  });
  const [reminding, setReminding] = useState(false);
  const [aiDraft, setAiDraft] = useState<AiPregradeDraft | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFallback, setAiFallback] = useState<string | null>(null);

  const load = useCallback(() => {
    const token = getToken();
    if (!token || !distributionId) return;
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .getTeacherDistribution(distributionId, token)
      .then((response) => {
        if (!active) return;
        setDetail(response);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [distributionId, reloadToken]);

  useEffect(() => load(), [load]);

  const rows = detail?.rows ?? [];
  const filtered = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const currentRow = useMemo(
    () => filtered.find((row) => row.studentId === currentStudentId) ?? filtered[0] ?? null,
    [filtered, currentStudentId],
  );

  // 切換學生時必須在畫面可互動前同步重設批改狀態；若用 useEffect，使用者可能在
  // passive effect 尚未 flush 前就點擊微調，接著被這裡的 setAdjustments({}) 覆寫。
  useLayoutEffect(() => {
    if (!currentRow) return;
    setCurrentStudentId(currentRow.studentId);
    setSelections(currentRow.rubricSelections ?? {});
    setComment(currentRow.teacherComment ?? '');
    setAdjustments({});
    setAiDraft(currentRow.aiPregradeDraft ?? null);
    setAiFallback(null);
    setRotation((currentRow.latestVersion?.rotationDeg ?? 0) as RotationDeg);
    setAnnotations(currentRow.latestVersion?.annotations ?? []);
    setZoom(1);
    setAnnotating(false);
    setMarkupDirty(false);
  }, [currentRow]);

  const draftCount = detail?.draftCount ?? 0;
  const published = Boolean(detail?.distribution.gradesPublishedAt);
  const criteria = detail?.assignment.rubricSnapshot?.criteria ?? [];
  const maxScore = detail?.assignment.maxScore ?? 30;

  const computedBaseScore = useMemo(() => {
    if (criteria.length === 0) return null;
    const selected = Object.values(selections);
    if (selected.length === 0) return null;
    let maxLevelScore = 0;
    for (const criterion of criteria) {
      for (const level of criterion.levels) maxLevelScore = Math.max(maxLevelScore, level.score);
    }
    if (maxLevelScore <= 0) return null;
    const total = selected.reduce((sum, item) => sum + item.score, 0);
    const maxTotal = criteria.length * maxLevelScore;
    return Math.round((total / maxTotal) * maxScore * 100) / 100;
  }, [criteria, selections, maxScore]);

  const currentGroup = useMemo(() => {
    if (!detail || !currentRow?.groupId) return null;
    const group = detail.groups.find((item) => item.id === currentRow.groupId);
    if (!group) return null;
    const members = group.memberIds.map((studentId) => {
      const member = detail.rows.find((row) => row.studentId === studentId);
      return {
        studentId,
        studentName: member?.studentName ?? '同學',
        groupId: group.id,
        groupName: group.name,
      };
    });
    return { group, members };
  }, [detail, currentRow]);

  async function saveDraft(advance: boolean) {
    const token = getToken();
    if (!token || !detail || !currentRow) return;
    setSaving(true);
    try {
      const targetType = currentGroup ? 'group' : 'student';
      const targetId = currentGroup ? currentGroup.group.id : currentRow.studentId;
      await apiClient.saveGradeDraft(
        distributionId,
        {
          distributionId,
          targetType,
          targetId,
          rubricSelections: selections,
          teacherComment: comment,
          ...(currentGroup && Object.keys(adjustments).length > 0
            ? { memberAdjustments: adjustments }
            : {}),
        },
        token,
      );
      toast.show({ title: '已儲存批改草稿', variant: 'success' });
      setReloadToken((value) => value + 1);
      onChanged?.();
      if (advance) {
        const index = filtered.findIndex((row) => row.studentId === currentRow.studentId);
        const next = filtered[index + 1];
        if (next) setCurrentStudentId(next.studentId);
      }
    } catch (caught) {
      toast.show({ title: '儲存失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function saveMarkup() {
    const token = getToken();
    if (!token || !currentRow?.latestVersion) return;
    setSavingMarkup(true);
    try {
      await apiClient.updatePreviewMarkup(
        currentRow.latestVersion.id,
        { versionId: currentRow.latestVersion.id, rotationDeg: rotation, annotations },
        token,
      );
      setMarkupDirty(false);
      toast.show({ title: '已儲存標記', variant: 'success' });
    } catch (caught) {
      toast.show({ title: '儲存標記失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setSavingMarkup(false);
    }
  }

  function requestStudentSwitch(studentId: string) {
    if (currentRow?.studentId === studentId) return;
    if (markupDirty) {
      setPendingStudentId(studentId);
      return;
    }
    setCurrentStudentId(studentId);
  }

  async function handleReturn(reason: string) {
    const token = getToken();
    if (!token || !currentRow?.submissionId) return;
    setReturnSubmitting(true);
    try {
      await apiClient.returnSubmission(distributionId, currentRow.submissionId, reason, token);
      toast.show({ title: '已退回訂正，學生會收到通知', variant: 'success' });
      setReturning(false);
      setReloadToken((value) => value + 1);
      onChanged?.();
    } catch (caught) {
      toast.show({ title: '退回失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setReturnSubmitting(false);
    }
  }

  async function handlePublish() {
    const token = getToken();
    if (!token) return;
    setPublishing(true);
    try {
      await apiClient.publishGrades(distributionId, token);
      toast.show({ title: '已統一發布至學生與家長端 ✓', variant: 'success' });
      setPublishOpen(false);
      setReloadToken((value) => value + 1);
      onChanged?.();
    } catch (caught) {
      toast.show({ title: '發布失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setPublishing(false);
    }
  }

  async function handleRemind() {
    const token = getToken();
    if (!token) return;
    setReminding(true);
    try {
      const response = await apiClient.remindMissing(distributionId, undefined, token);
      setReminder({
        lastSentAt: response.lastSentAt,
        cooldownRemainingSeconds: response.cooldownRemainingSeconds,
      });
      toast.show({ title: `已發送催繳提醒（${response.sentCount} 人）`, variant: 'success' });
    } catch (caught) {
      toast.show({ title: '催繳失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setReminding(false);
    }
  }

  async function handleAiPregrade() {
    const token = getToken();
    if (!token || !currentRow) return;
    setAiLoading(true);
    setAiFallback(null);
    try {
      const response = await apiClient.aiPregrade(
        distributionId,
        {
          targetType: currentGroup ? 'group' : 'student',
          targetId: currentGroup ? currentGroup.group.id : currentRow.studentId,
        },
        token,
      );
      setAiDraft(response.draft);
      if (response.mode === 'fallback') {
        setAiFallback(response.message ?? '目前未啟用 AI 模型，請直接依評分規準批改');
      }
    } catch {
      setAiFallback('目前未啟用 AI 模型，請直接依評分規準批改');
    } finally {
      setAiLoading(false);
    }
  }

  if (loading) return <Skeleton rows={4} label="批改工作台載入中" />;
  if (error && !detail) {
    return <ErrorState title="載入批改資料失敗" message={error} onRetry={() => setReloadToken((v) => v + 1)} />;
  }
  if (!detail) return null;

  const missingStudents = rows
    .filter((row) => !row.submissionId)
    .map((row) => ({ studentId: row.studentId, studentName: row.studentName }));

  return (
    <div className="grid min-w-0 gap-4">
      <GradingFilterBar
        counts={detail.filterCounts}
        active={filter}
        onChange={setFilter}
        published={published}
        draftCount={draftCount}
        onPublish={() => setPublishOpen(true)}
      />

      {filter === 'missing' ? (
        <MissingReminderPanel
          missing={missingStudents}
          lastSentAt={reminder.lastSentAt}
          cooldownRemainingSeconds={reminder.cooldownRemainingSeconds}
          sending={reminding}
          onRemind={handleRemind}
        />
      ) : null}

      {filter === 'pending' && detail.filterCounts.pending === 0 ? (
        <ZeroPendingCard
          onPublish={() => setPublishOpen(true)}
          onViewAll={() => setFilter('all')}
          publishDisabled={published}
        />
      ) : null}

      {filtered.length === 0 && filter !== 'missing' && !(filter === 'pending' && detail.filterCounts.pending === 0) ? (
        <EmptyState
          title="目前沒有符合此狀態的作業"
          description="切換其他狀態膠囊即可檢視學生名單。"
        />
      ) : null}

      {filtered.length > 0 ? (
        <>
          <StudentSwitchBar
            options={filtered.map((row) => ({
              studentId: row.studentId,
              label: `${row.studentName}・${
                row.submissionStatus === 'returned'
                  ? '已退回'
                  : !row.submissionId
                    ? '缺交'
                    : row.gradingStatus === 'ungraded'
                      ? '待批改'
                      : '已批改'
              }${row.latestVersion ? `（已交 v${row.latestVersion.versionNo}）` : ''}`,
            }))}
            currentStudentId={currentRow?.studentId ?? null}
            onSelect={requestStudentSwitch}
            currentLabel={currentRow?.studentName ?? ''}
          />

          {currentRow ? (
            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
              {/* 左覽 */}
              <div className="min-w-0">
                <SubmissionPreviewCanvas
                  studentName={currentRow.studentName}
                  version={currentRow.latestVersion}
                  versions={currentRow.versions}
                  rotationDeg={rotation}
                  onRotationChange={(next) => {
                    setRotation(next);
                    setMarkupDirty(true);
                  }}
                  zoom={zoom}
                  onZoomChange={setZoom}
                  annotations={annotations}
                  onAnnotationsChange={(next) => {
                    setAnnotations(next);
                    setMarkupDirty(true);
                  }}
                  annotating={annotating}
                  onAnnotatingChange={setAnnotating}
                  isLate={currentRow.isLate}
                  onSaveMarkup={saveMarkup}
                  savingMarkup={savingMarkup}
                />
              </div>

              {/* 右評 */}
              <div className="grid min-w-0 gap-3">
                <div className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-elevated p-3">
                  <p className="text-h2 font-bold text-text-primary">評分規準與批改回饋</p>
                  <p className="text-body text-text-secondary">
                    點選 4 級制等第，下方展開該等級具體表現描述
                  </p>
                  <p className="text-meta text-text-secondary">
                    {computedBaseScore === null
                      ? '目前模式：僅質性等第'
                      : `目前總分：${computedBaseScore} / ${maxScore}`}
                  </p>

                  {criteria.length === 0 ? (
                    <p className="text-body text-text-secondary">這份作業沒有設定評分規準。</p>
                  ) : (
                    criteria.map((criterion) => (
                      <div
                        key={criterion.id}
                        className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-canvas p-3"
                      >
                        <RubricLevelButtons
                          criterionTitle={criterion.title}
                          levels={criterion.levels}
                          selectedKey={selections[criterion.id]?.levelKey ?? null}
                          onSelect={(level) =>
                            setSelections((current) => ({
                              ...current,
                              [criterion.id]: { levelKey: level.key, score: level.score },
                            }))
                          }
                          suggestedKey={
                            aiDraft?.suggestedSelections[criterion.id]?.levelKey ??
                            null
                          }
                          onAdoptSuggestion={
                            aiDraft?.suggestedSelections[criterion.id]
                              ? () =>
                                  setSelections((current) => ({
                                    ...current,
                                    [criterion.id]: aiDraft.suggestedSelections[criterion.id]!,
                                  }))
                              : undefined
                          }
                        />
                      </div>
                    ))
                  )}

                  <div className="flex min-w-0 flex-wrap gap-2">
                    {COMMENT_PHRASES.map((phrase) => (
                      <button
                        key={phrase}
                        type="button"
                        onClick={() => setComment((current) => (current ? `${current}${phrase}` : phrase))}
                        className="inline-flex min-h-12 items-center rounded-full border border-dashed border-border-control bg-surface-elevated px-3 text-meta font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                      >
                        {phrase}
                      </button>
                    ))}
                  </div>

                  <div className="grid min-w-0 gap-1">
                    <label className="text-title font-bold text-text-primary" htmlFor="teacher-comment">
                      給學生的具體評語
                    </label>
                    <textarea
                      id="teacher-comment"
                      rows={3}
                      value={comment}
                      maxLength={2000}
                      placeholder="寫下優點或下次改進方向…"
                      onChange={(event) => setComment(event.target.value)}
                      className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                    />
                  </div>
                </div>

                {currentGroup ? (
                  <GroupScoreAdjuster
                    groupName={currentGroup.group.name}
                    members={currentGroup.members}
                    baseScore={computedBaseScore ?? 0}
                    maxScore={maxScore}
                    adjustments={adjustments}
                    onAdjustmentChange={(studentId, delta) =>
                      setAdjustments((current) => ({
                        ...current,
                        [studentId]: (current[studentId] ?? 0) + delta,
                      }))
                    }
                    onApplyToGroup={() =>
                      setAdjustments(
                        Object.fromEntries(currentGroup.members.map((member) => [member.studentId, 0])),
                      )
                    }
                  />
                ) : null}

                {flags.aiTutor ? (
                  <AiPregradePanel
                    criteria={criteria}
                    draft={aiDraft}
                    loading={aiLoading}
                    fallbackMessage={aiFallback}
                    onRequest={handleAiPregrade}
                    onAdopt={() => {
                      if (!aiDraft) return;
                      setSelections((current) => ({ ...current, ...aiDraft.suggestedSelections }));
                      if (aiDraft.suggestedComment) setComment(aiDraft.suggestedComment);
                    }}
                  />
                ) : null}

                <div className="sticky bottom-[var(--tabbar-height)] z-20 flex min-w-0 flex-wrap items-center gap-2 border-t border-border-subtle bg-surface-elevated px-1 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2 min-[900px]:static min-[900px]:border-0 min-[900px]:bg-transparent min-[900px]:p-0">
                  <AppButton
                    variant="outline"
                    icon={<AppIcon icon={Undo2} />}
                    disabled={!currentRow.submissionId || published}
                    onClick={() => setReturning(true)}
                  >
                    退回訂正
                  </AppButton>
                  <span className="text-meta text-text-secondary">退回後舊版紀錄會自動保留</span>
                  <AppButton
                    variant="primary"
                    icon={<AppIcon icon={Save} />}
                    loading={saving}
                    onClick={() => void saveDraft(true)}
                  >
                    儲存草稿並看下一位
                  </AppButton>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      <ReturnForCorrectionDialog
        open={returning}
        onClose={() => setReturning(false)}
        onConfirm={(reason) => void handleReturn(reason)}
        submitting={returnSubmitting}
      />

      <Modal
        open={pendingStudentId !== null}
        onClose={() => setPendingStudentId(null)}
        title="尚有未儲存的標記"
        description="目前作品上的旋轉或紅圈標記尚未儲存，切換學生後將不會保留。"
        footer={
          <>
            <AppButton
              variant="primary"
              onClick={() => {
                if (pendingStudentId) setCurrentStudentId(pendingStudentId);
                setPendingStudentId(null);
                setMarkupDirty(false);
              }}
            >
              不儲存並切換
            </AppButton>
            <AppButton variant="ghost" onClick={() => setPendingStudentId(null)}>
              留在本頁
            </AppButton>
          </>
        }
      >
        <p className="text-body text-text-primary">請先按「儲存標記與旋轉」，或選擇不儲存並切換。</p>
      </Modal>

      <PublishGradesDialog
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        onConfirm={() => void handlePublish()}
        publishCount={draftCount}
        pendingCount={detail.filterCounts.pending}
        submitting={publishing}
      />
    </div>
  );
}
