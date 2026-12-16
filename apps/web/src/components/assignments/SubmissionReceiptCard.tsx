import { useState } from 'react';
import { Eye } from 'lucide-react';
import { formatDateTime, formatFileSize } from '../../lib/assignment-labels.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';

export interface SubmissionReceiptCardProps {
  /** 老師目前批改依據的檔名 */
  fileName: string;
  /** 檔案安全上傳完成的時間 */
  uploadedAt: string | null;
  /** 檔案大小（位元組） */
  fileSizeBytes?: number | null;
  /** 作業標題（預覽畫面顯示用） */
  assignmentTitle?: string;
}

/**
 * 繳交證明（已收件）。
 *
 * - 只顯示本人可見資訊：檔名、時間、大小。
 * - 不顯示雜湊值、ISO 時間、下載網址與任何教師端控制項。
 */
export function SubmissionReceiptCard({
  fileName,
  uploadedAt,
  fileSizeBytes,
  assignmentTitle,
}: SubmissionReceiptCardProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const receivedAt = formatDateTime(uploadedAt);
  return (
    <section aria-label="繳交證明" className="grid min-w-0 gap-3">
      <div className="min-w-0">
        <p className="text-title font-bold text-text-primary">繳交證明（已收件）</p>
        <p className="mt-1 min-w-0 break-words text-body text-text-secondary">
          目前批改依據：{fileName}・已於 {receivedAt} 確認檔案已安全上傳 ✓
        </p>
      </div>
      <div className="min-w-0">
        <AppButton
          variant="secondary"
          icon={<AppIcon icon={Eye} />}
          onClick={() => setPreviewOpen(true)}
        >
          預覽老師看到的畫面
        </AppButton>
      </div>

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="老師看到的畫面"
        description="以下只有你的作品與你看得見的資訊，不含其他同學資料。"
      >
        <dl className="grid min-w-0 gap-3">
          <div className="min-w-0">
            <dt className="text-meta text-text-secondary">作業</dt>
            <dd className="min-w-0 break-words text-body text-text-primary">
              {assignmentTitle ?? '這份作業'}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-meta text-text-secondary">批改依據檔案</dt>
            <dd className="min-w-0 break-words text-body text-text-primary">{fileName}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-meta text-text-secondary">檔案大小</dt>
            <dd className="min-w-0 break-words text-body text-text-primary">
              {formatFileSize(fileSizeBytes ?? null)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-meta text-text-secondary">安全上傳時間</dt>
            <dd className="min-w-0 break-words text-body text-text-primary">{receivedAt}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-meta text-text-secondary">狀態</dt>
            <dd className="min-w-0 break-words text-body text-text-primary">
              檔案已安全上傳 ✓（老師正在依這份檔案批改）
            </dd>
          </div>
        </dl>
      </Modal>
    </section>
  );
}
