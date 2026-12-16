import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Upload } from 'lucide-react';
import { ASSIGNMENT_LIMITS, ASSIGNMENT_SUBMISSION_MIME_TYPES } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { StatusPill } from '../ui/Chip.js';

/** 安全檢查輪詢間隔（毫秒） */
export const SUBMISSION_POLL_INTERVAL_MS = 3000;

/** 安全檢查輪詢上限（20 次 × 3 秒 = 60 秒） */
const SUBMISSION_POLL_MAX_ATTEMPTS = 20;

/** 檔案大小上限（25MB） */
const MAX_BYTES = ASSIGNMENT_LIMITS.submissionMaxBytes;

const ALLOWED_MIME_TYPES = new Set<string>(ASSIGNMENT_SUBMISSION_MIME_TYPES);

const ACCEPT_ATTRIBUTE = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
].join(',');

type UploadPhase = 'idle' | 'uploading' | 'scanning' | 'ready' | 'failed' | 'quarantined' | 'error';

export interface StudentSubmissionUploaderProps {
  distributionId: string;
  /** 檔案通過安全檢查時通知上層重新載入 */
  onReady?: () => void;
  /** 學生按下「確認繳交新版」時通知上層重新載入 */
  onSubmitted?: () => void;
}

/**
 * 學生端繳交／訂正上傳。
 *
 * 流程：選檔 → 初始化上傳 → PUT 檔案 → 完成上傳（排入安全檢查）→
 * 每 2 秒查詢一次作業詳情，直到安全檢查完成。
 *
 * - 輪詢以單一逾時器遞迴排程（不使用 setInterval），卸載或階段改變即清除。
 * - 檔案大小與格式在前端先擋，訊息以 role="alert" 呈現。
 */
export function StudentSubmissionUploader({
  distributionId,
  onReady,
  onSubmitted,
}: StudentSubmissionUploaderProps) {
  const [phase, setPhase] = useState<UploadPhase>('idle');
  const [alert, setAlert] = useState<{ message: string; hint?: string } | null>(null);
  const [scanTick, setScanTick] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const aliveRef = useRef(true);
  const readyCallbackRef = useRef(onReady);
  const submittedCallbackRef = useRef(onSubmitted);

  useEffect(() => {
    readyCallbackRef.current = onReady;
    submittedCallbackRef.current = onSubmitted;
  }, [onReady, onSubmitted]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // 安全檢查輪詢：每次只排一個逾時器，狀態改變或卸載時由 effect 清理。
  useEffect(() => {
    if (phase !== 'scanning') return;
    if (scanTick >= SUBMISSION_POLL_MAX_ATTEMPTS) {
      setPhase('failed');
      setAlert({ message: '檔案安全檢查逾時，請稍後再試或重新上傳' });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const latest = await apiClient.getStudentDistribution(distributionId);
        if (cancelled || !aliveRef.current) return;
        const scanStatus = latest.item.latestVersion?.scanStatus;
        if (scanStatus === 'ready') {
          setPhase('ready');
          readyCallbackRef.current?.();
          return;
        }
        if (scanStatus === 'quarantined') {
          setPhase('quarantined');
          setAlert({
            message: '未通過安全檢查，已隔離',
            hint: '請確認檔案內容後重新上傳',
          });
          return;
        }
        if (scanStatus === 'failed' || scanStatus === 'deleted') {
          setPhase('failed');
          setAlert({ message: '檔案處理失敗，請重新上傳' });
          return;
        }
        setScanTick((value) => value + 1);
      } catch {
        if (cancelled || !aliveRef.current) return;
        setScanTick((value) => value + 1);
      }
    }, SUBMISSION_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phase, scanTick, distributionId]);

  async function startUpload(file: File) {
    setAlert(null);
    if (file.size > MAX_BYTES) {
      setPhase('idle');
      setAlert({ message: '文件或圖片不可超過 25MB' });
      return;
    }
    const mimeType = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      setPhase('idle');
      setAlert({ message: '不支援的繳交檔案類型（僅接受 PDF、JPEG、PNG、DOCX、PPTX）' });
      return;
    }
    setPhase('uploading');
    try {
      const initialized = await apiClient.initSubmissionUpload(distributionId, {
        fileName: file.name,
        mimeType,
        fileSizeBytes: file.size,
      });
      const uploadResponse = await fetch(initialized.uploadUrl, { method: 'PUT', body: file });
      if (!uploadResponse.ok) {
        throw new Error('檔案上傳失敗，請重新上傳');
      }
      setScanTick(0);
      setPhase('scanning');
      await apiClient.finalizeSubmissionVersion(initialized.versionId);
    } catch (caught) {
      if (!aliveRef.current) return;
      setPhase('error');
      setAlert({ message: getErrorMessage(caught) });
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // 清空選取，讓同一個檔案可以再次選取
    event.target.value = '';
    if (!file) return;
    void startUpload(file);
  }

  const busy = phase === 'uploading' || phase === 'scanning';
  const buttonLabel =
    phase === 'uploading'
      ? '上傳中…'
      : phase === 'scanning'
        ? '安全檢查中…'
        : '選擇檔案重新繳交';

  return (
    <section aria-label="繳交作業" className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          tabIndex={-1}
          aria-label="選擇繳交檔案"
          accept={ACCEPT_ATTRIBUTE}
          className="sr-only"
          onChange={handleFileChange}
        />
        <AppButton
          variant="secondary"
          icon={<AppIcon icon={Upload} />}
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={() => inputRef.current?.click()}
        >
          {buttonLabel}
        </AppButton>
        {phase === 'ready' ? (
          <AppButton variant="primary" onClick={() => submittedCallbackRef.current?.()}>
            確認繳交新版
          </AppButton>
        ) : null}
      </div>

      {alert ? (
        <div role="alert" className="grid min-w-0 gap-1">
          <p className="min-w-0 break-words text-body font-semibold text-text-primary">
            {alert.message}
          </p>
          {alert.hint ? (
            <p className="min-w-0 break-words text-body text-text-secondary">{alert.hint}</p>
          ) : null}
        </div>
      ) : null}

      <div aria-live="polite" aria-busy={busy || undefined} className="min-w-0">
        {phase === 'uploading' ? (
          <p className="min-w-0 break-words text-body text-text-primary">檔案上傳中</p>
        ) : null}
        {phase === 'scanning' ? (
          <p className="min-w-0 break-words text-body text-text-primary">檔案安全檢查中</p>
        ) : null}
        {phase === 'ready' ? <StatusPill tone="live">檔案已安全上傳 ✓</StatusPill> : null}
      </div>
    </section>
  );
}
