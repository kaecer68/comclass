import { useState } from 'react';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';

export interface GradeOverrideDialogProps {
  open: boolean;
  onClose: () => void;
  studentName: string;
  currentScore: number | null;
  maxScore: number;
  onConfirm: (newScore: number, reason: string) => void;
  submitting?: boolean;
}

/** 事後修改分數：修改原因為必填（2–200 字）。 */
export function GradeOverrideDialog({
  open,
  onClose,
  studentName,
  currentScore,
  maxScore,
  onConfirm,
  submitting = false,
}: GradeOverrideDialogProps) {
  const [score, setScore] = useState<string>(currentScore === null ? '' : String(currentScore));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="修改分數"
      description="修改後會保留修改原因與時間，方便日後查閱成績修改紀錄。"
      footer={
        <>
          <AppButton
            variant="primary"
            loading={submitting}
            onClick={() => {
              const value = Number(score);
              if (!Number.isFinite(value) || value < 0) {
                setError('請填寫有效的分數');
                return;
              }
              if (reason.trim().length < 2) {
                setError('請填寫修改原因（至少 2 個字）');
                return;
              }
              setError(null);
              onConfirm(value, reason.trim());
            }}
          >
            儲存修改
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid min-w-0 gap-3">
        <div className="grid min-w-0 gap-1">
          <span className="text-title font-bold text-text-primary">學生</span>
          <span className="break-words text-body text-text-secondary">{studentName}</span>
        </div>
        <div className="grid min-w-0 gap-1">
          <label className="text-title font-bold text-text-primary" htmlFor="override-score">
            新分數
          </label>
          <input
            id="override-score"
            type="number"
            inputMode="numeric"
            min={0}
            max={maxScore}
            value={score}
            onChange={(event) => setScore(event.target.value)}
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          />
        </div>
        <div className="grid min-w-0 gap-1">
          <label className="text-title font-bold text-text-primary" htmlFor="override-reason">
            修改原因
          </label>
          <textarea
            id="override-reason"
            rows={3}
            value={reason}
            maxLength={200}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? 'override-error' : undefined}
            onChange={(event) => setReason(event.target.value)}
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          />
        </div>
        {error ? (
          <p id="override-error" role="alert" className="text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
