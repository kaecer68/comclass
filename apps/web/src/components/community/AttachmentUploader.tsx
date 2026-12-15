import { useEffect, useRef, useState } from 'react';
import { COMMUNITY_ATTACHMENT_LIMITS } from '@comclass/contracts';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';

/**
 * 附件上傳彈窗（M8.2 視覺規格 §3.9）。
 *
 * - 說明分級上限；超過上限時前端先擋下並顯示白話訊息。
 */
export function AttachmentUploader({
  open,
  onSubmit,
  onClose,
}: {
  open: boolean;
  onSubmit: (files: File[]) => void;
  onClose: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFiles([]);
    setError(null);
  }, [open]);

  function onPick(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;
    if (picked.length > COMMUNITY_ATTACHMENT_LIMITS.maxAttachmentsPerMessage) {
      setError(`一則訊息最多 ${COMMUNITY_ATTACHMENT_LIMITS.maxAttachmentsPerMessage} 個附件。`);
      return;
    }
    for (const file of picked) {
      if (file.size > COMMUNITY_ATTACHMENT_LIMITS.mediaMaxBytes) {
        setError('語音或影音檔案不可超過 50MB');
        return;
      }
      if (file.size > COMMUNITY_ATTACHMENT_LIMITS.documentMaxBytes) {
        setError('文件或圖片不可超過 25MB');
        return;
      }
    }
    setError(null);
    setFiles(picked);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="上傳附件"
      description="文件與圖片上限 25 MB；音訊與影片上限 50 MB。"
      footer={
        <>
          <AppButton
            variant="primary"
            disabled={files.length === 0}
            onClick={() => {
              onSubmit(files);
              onClose();
            }}
          >
            開始上傳
          </AppButton>
          <AppButton variant="ghost" onClick={onClose}>
            取消
          </AppButton>
        </>
      }
    >
      <div className="grid gap-3">
        {error ? (
          <p role="alert" className="rounded-tile bg-accent-warn-soft p-3 text-body font-semibold text-accent-warn">
            {error}
          </p>
        ) : null}
        <label className="grid gap-1 text-body font-semibold" htmlFor="community-upload-input">
          選擇要上傳的檔案
          <input
            id="community-upload-input"
            ref={inputRef}
            type="file"
            multiple
            className="min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 py-2 text-body text-text-primary file:mr-3 file:rounded-control file:border-0 file:bg-surface-panel file:px-3 file:py-2 file:text-body file:font-semibold"
            onChange={(event) => onPick(event.target.files)}
          />
        </label>
        {files.length > 0 ? (
          <ul className="grid gap-1">
            {files.map((file) => (
              <li key={`${file.name}-${file.size}`} className="truncate text-body text-text-secondary">
                {file.name}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-meta text-text-secondary">
          上傳後會先經過安全掃描，通過前不會出現在對話與檔案庫。
        </p>
      </div>
    </Modal>
  );
}
