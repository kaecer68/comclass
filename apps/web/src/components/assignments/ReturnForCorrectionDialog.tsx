import { useState } from 'react';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';

export interface ReturnForCorrectionDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  submitting?: boolean;
}

/**
 * 退回訂正對話框。
 * 訂正說明為必填（1–200 字），錯誤訊息以 role="alert" 呈現。
 */
export function ReturnForCorrectionDialog({
  open,
  onClose,
  onConfirm,
  submitting = false,
}: ReturnForCorrectionDialogProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="退回訂正"
      description="退回後會移到「已退回」；學生重交並完成安全檢查後才會回到「待批改」。舊版紀錄會自動保留。"
      footer={
        <>
          <AppButton
            variant="primary"
            loading={submitting}
            onClick={() => {
              const value = reason.trim();
              if (value.length < 1) {
                setError('請填寫訂正說明');
                return;
              }
              setError(null);
              onConfirm(value);
            }}
          >
            退回訂正
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid min-w-0 gap-2">
        <label className="text-title font-bold text-text-primary" htmlFor="return-reason">
          訂正說明
        </label>
        <textarea
          id="return-reason"
          rows={4}
          value={reason}
          maxLength={200}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'return-reason-error' : undefined}
          onChange={(event) => setReason(event.target.value)}
          className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated p-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        />
        {error ? (
          <p id="return-reason-error" role="alert" className="text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
