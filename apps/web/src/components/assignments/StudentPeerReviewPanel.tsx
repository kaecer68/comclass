import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { StudentPeerReviewAssignment } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { formatFileSize } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { Card } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { ErrorState, Skeleton } from '../ui/StateViews.js';

const SUGGESTION_MIN_LENGTH = 5;

const FILE_TYPE_LABELS: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': '圖片',
  'image/png': '圖片',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '文件',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '簡報',
};

function fileTypeLabel(mimeType: string | null): string {
  if (!mimeType) return '檔案';
  return FILE_TYPE_LABELS[mimeType] ?? '檔案';
}

interface PeerReviewTaskProps {
  assignment: StudentPeerReviewAssignment;
  onCompleted: (assignmentId: string) => void;
}

/**
 * 單一互評任務。
 *
 * - 雙盲：只看得到匿名代號（作品 #A1），畫面上沒有原作者姓名或識別碼。
 * - 三個欄位：亮點 1、亮點 2、1 個具體建議。
 */
function PeerReviewTask({ assignment, onCompleted }: PeerReviewTaskProps) {
  const [highlightOne, setHighlightOne] = useState('');
  const [highlightTwo, setHighlightTwo] = useState('');
  const [suggestion, setSuggestion] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(assignment.status === 'completed');
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const suggestionId = `peer-review-suggestion-${assignment.id}`;
  const errorId = `peer-review-suggestion-error-${assignment.id}`;

  async function openAnonymousPreview() {
    if (!assignment.versionId) return;
    if (previewUrl) {
      setPreviewOpen(true);
      return;
    }
    const token = getToken();
    if (!token) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const response = await apiClient.getSubmissionVersionDownload(assignment.versionId, token);
      setPreviewUrl(response.url);
      setPreviewOpen(true);
    } catch (caught) {
      setPreviewError(getErrorMessage(caught));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const trimmedSuggestion = suggestion.trim();
    if (trimmedSuggestion.length < SUGGESTION_MIN_LENGTH) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setSubmitting(true);
    try {
      const comment = [highlightOne.trim(), highlightTwo.trim(), trimmedSuggestion]
        .filter((part) => part.length > 0)
        .join('\n');
      await apiClient.submitPeerReview(assignment.id, {
        peerReviewAssignmentId: assignment.id,
        rubricSelections: {},
        comment,
      });
      setCompleted(true);
      onCompleted(assignment.id);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <article className="grid min-w-0 gap-3 rounded-tile border border-border-subtle bg-surface-panel p-3">
      <header className="flex min-w-0 flex-wrap items-center gap-2">
        <h3 className="min-w-0 break-words text-title font-bold text-text-primary">
          雙盲同儕互評｜{assignment.blindLabel}
        </h3>
        <StatusPill tone="neutral">跨組匿名保護中</StatusPill>
      </header>

      <p className="min-w-0 break-words text-body text-text-secondary">
        雙盲匿名觀摩，回饋不會直接扣對方成績，最終皆由老師依評分標準計分。
      </p>

      <p className="min-w-0 break-words text-body text-text-primary">
        作品內容（匿名）：{assignment.blindLabel} 的作品（{fileTypeLabel(assignment.versionMimeType)}・
        {formatFileSize(assignment.versionFileSizeBytes)}）
      </p>

      {assignment.versionId ? (
        <div className="grid min-w-0 gap-2">
          <div>
            <AppButton
              variant="outline"
              loading={previewLoading}
              onClick={() => void openAnonymousPreview()}
            >
              檢視匿名作品
            </AppButton>
          </div>
          {previewError ? (
            <p role="alert" className="min-w-0 break-words text-body text-text-primary">
              {previewError}
            </p>
          ) : null}
          {previewOpen && previewUrl ? (
            <div className="preview-stage min-w-0">
              {assignment.versionMimeType?.startsWith('image/') ? (
                <div className="preview-sheet mx-auto w-full max-w-[420px]">
                  <img
                    className="preview-image block w-full rounded-tile"
                    src={previewUrl}
                    alt={`${assignment.blindLabel} 的匿名作品`}
                  />
                </div>
              ) : (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 items-center rounded-control px-3 text-body font-semibold text-text-primary underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
                >
                  開啟匿名作品（{fileTypeLabel(assignment.versionMimeType)}）
                </a>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {completed ? (
        <StatusPill tone="live">
          {`你已完成${assignment.blindLabel} 的互評回饋 ✓`}
        </StatusPill>
      ) : (
        <form className="grid min-w-0 gap-3" onSubmit={(event) => void handleSubmit(event)}>
          <div className="grid min-w-0 gap-1">
            <label
              htmlFor={`peer-review-highlight-one-${assignment.id}`}
              className="min-w-0 break-words text-body font-semibold text-text-primary"
            >
              亮點 1
            </label>
            <input
              id={`peer-review-highlight-one-${assignment.id}`}
              type="text"
              value={highlightOne}
              onChange={(event) => setHighlightOne(event.target.value)}
              className="min-h-12 min-w-0 rounded-control border border-border-control px-3 text-title text-text-primary"
            />
          </div>

          <div className="grid min-w-0 gap-1">
            <label
              htmlFor={`peer-review-highlight-two-${assignment.id}`}
              className="min-w-0 break-words text-body font-semibold text-text-primary"
            >
              亮點 2
            </label>
            <input
              id={`peer-review-highlight-two-${assignment.id}`}
              type="text"
              value={highlightTwo}
              onChange={(event) => setHighlightTwo(event.target.value)}
              className="min-h-12 min-w-0 rounded-control border border-border-control px-3 text-title text-text-primary"
            />
          </div>

          <div className="grid min-w-0 gap-1">
            <label
              htmlFor={suggestionId}
              className="min-w-0 break-words text-body font-semibold text-text-primary"
            >
              1 個具體建議
            </label>
            <textarea
              id={suggestionId}
              rows={3}
              value={suggestion}
              placeholder="請寫出具體建議（至少 5 字）"
              onChange={(event) => {
                setSuggestion(event.target.value);
                if (invalid) setInvalid(false);
              }}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? errorId : undefined}
              className="min-h-12 min-w-0 rounded-control border border-border-control px-3 text-title text-text-primary"
            />
            {invalid ? (
              <p id={errorId} role="alert" className="min-w-0 break-words text-body text-text-primary">
                請寫出具體建議（至少 5 字）
              </p>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="min-w-0 break-words text-body text-text-primary">
              {error}
            </p>
          ) : null}

          <div className="min-w-0">
            <AppButton variant="primary" role="student" loading={submitting} type="submit">
              送出互評回饋
            </AppButton>
          </div>
        </form>
      )}
    </article>
  );
}

export interface StudentPeerReviewPanelProps {
  distributionId: string;
}

/**
 * 學生端雙盲同儕互評。
 *
 * - 僅在互評開啟且已配對時才有內容；未配對時整段不渲染。
 * - 畫面上只有匿名代號，不含原作者姓名、學號或識別碼。
 */
export function StudentPeerReviewPanel({ distributionId }: StudentPeerReviewPanelProps) {
  const [assignments, setAssignments] = useState<StudentPeerReviewAssignment[] | null>(null);
  const [anonymousScoreHidden, setAnonymousScoreHidden] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadToken, setReloadToken] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiClient.getStudentPeerReviews(distributionId);
      setAssignments(response.assignments);
      setAnonymousScoreHidden(response.anonymousScoreHidden);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [distributionId]);

  useEffect(() => {
    void load();
  }, [load, reloadToken]);

  if (loading) {
    return (
      <Card>
        <Skeleton rows={1} label="同儕互評載入中" />
      </Card>
    );
  }
  if (error) {
    return (
      <Card>
        <ErrorState
          title="同儕互評載入失敗"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      </Card>
    );
  }
  if (!assignments || assignments.length === 0) {
    return null;
  }

  return (
    <Card>
      <section aria-label="雙盲同儕互評" className="grid min-w-0 gap-3">
        {anonymousScoreHidden ? (
          <p className="min-w-0 break-words text-body text-text-secondary">
            班級人數達 5 人以上才會呈現匿名回饋摘要，避免猜測。
          </p>
        ) : null}
        {assignments.map((assignment) => (
          <PeerReviewTask
            key={assignment.id}
            assignment={assignment}
            onCompleted={(assignmentId) => {
              setAssignments((current) =>
                (current ?? []).map((entry) =>
                  entry.id === assignmentId ? { ...entry, status: 'completed' } : entry,
                ),
              );
            }}
          />
        ))}
      </section>
    </Card>
  );
}
