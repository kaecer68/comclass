import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';

export interface PublishGradesDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  publishCount: number;
  pendingCount: number;
  submitting?: boolean;
}

/** 統一發布已批改成績（篩選列與歸零引導卡共用同一個 handler）。 */
export function PublishGradesDialog({
  open,
  onClose,
  onConfirm,
  publishCount,
  pendingCount,
  submitting = false,
}: PublishGradesDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="統一發布已批改成績"
      description="發布後學生與家長會看到等第、分數與評語；發布前他們看不到任何成績。"
      footer={
        <>
          <AppButton variant="primary" loading={submitting} onClick={onConfirm}>
            確認發布
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <p className="break-words text-body text-text-primary">
        將發布 {publishCount} 份草稿；另有 {pendingCount} 份尚未批改，不會發布。
      </p>
    </Modal>
  );
}
