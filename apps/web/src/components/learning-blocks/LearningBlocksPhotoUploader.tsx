import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Upload } from 'lucide-react';
import type { LearningBlockUploadBinding, SelfDirectedLog } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { SCAN_STATUS_LABELS } from '../../lib/learning-blocks-labels.js';
import { cx } from '../ui/cx.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { StatusPill } from '../ui/Chip.js';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const ACCEPT = 'image/jpeg,image/png,application/pdf';

const ROTATE_CLASS: Record<number, string> = {
  0: '',
  90: 'rotate-90',
  180: 'rotate-180',
  270: 'rotate-[270deg]',
};

type UploadPhase = 'idle' | 'uploading' | 'uploaded' | 'error';

export interface LearningBlocksPhotoUploaderProps {
  scope: 'self-directed' | 'error-notebook';
  onBindingChange: (binding: LearningBlockUploadBinding | null) => void;
  /** 送出紀錄後由後端回報的檢查狀態 */
  scanStatus?: SelfDirectedLog['scanStatus'] | null;
  /** 通過安全檢查後的短效下載網址（只用於顯示，不輸出文字） */
  previewUrl?: string | null;
  photoAlt?: string;
  rotationDeg?: number;
  disabled?: boolean;
  buttonLabel?: string;
  /** 值改變時清空本地已選檔案狀態 */
  resetKey?: number;
  /** 上傳中狀態通知上層（用來停用送出按鈕） */
  onUploadingChange?: (uploading: boolean) => void;
}

/**
 * 學習區塊照片上傳共用元件。
 *
 * 流程：選檔 → 前端檢核（JPEG／PNG／PDF、<= 25MB）→ 預簽名上傳 → PUT 檔案 →
 * 回傳綁定資訊給上層；上層建立紀錄後才開始安全檢查，狀態由 scanStatus 傳入。
 * 通過安全檢查前不顯示任何照片內容。
 */
export function LearningBlocksPhotoUploader({
  scope,
  onBindingChange,
  scanStatus = null,
  previewUrl = null,
  photoAlt = '附件照片',
  rotationDeg = 0,
  disabled = false,
  buttonLabel = '上傳實作照片（手機直傳）',
  resetKey = 0,
  onUploadingChange,
}: LearningBlocksPhotoUploaderProps) {
  const [phase, setPhase] = useState<UploadPhase>('idle');
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bindingCbRef = useRef(onBindingChange);
  const uploadingCbRef = useRef(onUploadingChange);

  useEffect(() => {
    bindingCbRef.current = onBindingChange;
  }, [onBindingChange]);

  useEffect(() => {
    uploadingCbRef.current = onUploadingChange;
  }, [onUploadingChange]);

  useEffect(() => {
    uploadingCbRef.current?.(phase === 'uploading');
  }, [phase]);

  useEffect(() => {
    setPhase('idle');
    setFileName('');
    setError(null);
    bindingCbRef.current(null);
  }, [resetKey, scope]);

  async function startUpload(file: File) {
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setPhase('error');
      setError('圖片或文件不可超過 25MB');
      return;
    }
    const mimeType = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!ALLOWED_MIME.has(mimeType)) {
      setPhase('error');
      setError('僅接受 JPEG、PNG 或 PDF 檔案');
      return;
    }
    const token = getToken();
    if (!token) {
      setPhase('error');
      setError('登入狀態已失效，請重新登入後再試。');
      return;
    }
    setFileName(file.name);
    setPhase('uploading');
    bindingCbRef.current(null);
    try {
      const init = await apiClient.initLearningBlockUpload(
        scope,
        { fileName: file.name, mimeType: mimeType as LearningBlockUploadBinding['mimeType'], fileSizeBytes: file.size },
        token,
      );
      const uploadResponse = await fetch(init.uploadUrl, { method: 'PUT', body: file });
      if (!uploadResponse.ok) throw new Error('檔案上傳失敗，請重新上傳');
      const binding: LearningBlockUploadBinding = {
        uploadId: init.uploadId,
        originalKey: init.originalKey,
        fileName: file.name,
        mimeType: mimeType as LearningBlockUploadBinding['mimeType'],
        fileSizeBytes: file.size,
      };
      setPhase('uploaded');
      bindingCbRef.current(binding);
    } catch (caught) {
      setPhase('error');
      setError(getErrorMessage(caught));
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void startUpload(file);
  }

  const uploading = phase === 'uploading';
  const effectiveScan: SelfDirectedLog['scanStatus'] | null =
    phase === 'uploaded' ? (scanStatus ?? 'none') : null;
  const scanning = effectiveScan === 'pending' || effectiveScan === 'scanning';
  const failed = effectiveScan === 'failed' || effectiveScan === 'deleted';
  const quarantined = effectiveScan === 'quarantined';
  const ready = effectiveScan === 'ready';

  return (
    <section aria-label="附件上傳" className="grid min-w-0 gap-2">
      <input
        ref={inputRef}
        type="file"
        tabIndex={-1}
        aria-label="選擇照片或文件"
        accept={ACCEPT}
        className="sr-only"
        onChange={handleFileChange}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <AppButton
          variant="secondary"
          icon={<AppIcon icon={Upload} />}
          disabled={disabled || uploading}
          aria-busy={uploading || undefined}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? '上傳中…' : phase === 'uploaded' ? '重新上傳照片' : buttonLabel}
        </AppButton>
        <span className="text-meta text-text-secondary">圖片或文件不可超過 25MB</span>
      </div>

      {error ? (
        <p role="alert" className="break-words text-body font-semibold text-text-primary">
          {error}
        </p>
      ) : null}

      <div aria-live="polite" aria-busy={uploading || scanning || undefined} className="min-w-0">
        {uploading ? (
          <p className="text-body text-text-primary">檔案上傳中</p>
        ) : scanning ? (
          <p className="break-words text-body text-text-primary">檔案安全檢查中</p>
        ) : ready ? (
          <p className="break-words text-body text-text-primary">檔案安全檢查完成</p>
        ) : null}
      </div>

      {phase === 'uploaded' && fileName ? (
        <div className="grid min-w-0 gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {ready ? (
              <StatusPill tone="live">{SCAN_STATUS_LABELS.ready}</StatusPill>
            ) : scanning ? (
              <StatusPill tone="neutral">{SCAN_STATUS_LABELS.scanning}</StatusPill>
            ) : failed ? (
              <StatusPill tone="warn">{SCAN_STATUS_LABELS.failed}</StatusPill>
            ) : quarantined ? (
              <StatusPill tone="warn">{SCAN_STATUS_LABELS.quarantined}</StatusPill>
            ) : (
              <StatusPill tone="neutral">已上傳，送出後進行安全檢查</StatusPill>
            )}
            <span
              className="min-w-0 max-w-full truncate text-meta text-text-secondary"
              title={fileName}
            >
              {fileName}
            </span>
          </div>
          {failed ? (
            <p role="alert" className="text-body text-text-primary">
              檔案處理失敗，請重新上傳
            </p>
          ) : null}
          {quarantined ? (
            <div role="alert" className="grid gap-1">
              <p className="text-body font-semibold text-text-primary">
                未通過安全檢查，已隔離
              </p>
              <p className="text-body text-text-secondary">請確認檔案內容後重新上傳</p>
            </div>
          ) : null}
          {ready && previewUrl ? (
            <img
              src={previewUrl}
              alt={photoAlt}
              className={cx(
                'mx-auto h-auto min-w-0 max-w-full rounded-tile',
                ROTATE_CLASS[rotationDeg] ?? '',
              )}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
