import { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { ErrorCause, ErrorNotebookEntry, LearningBlockUploadBinding } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { rotateRight } from '../../lib/annotation-math.js';
import {
  ERROR_CAUSES,
  MAX_CAPTURE_CAUSES,
} from '../../lib/learning-blocks-labels.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { CauseChips } from './CauseChips.js';
import { LearningBlocksPhotoUploader } from './LearningBlocksPhotoUploader.js';

const INPUT_CLASS =
  'min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary';

export function CaptureErrorModal({
  open,
  onClose,
  subjects,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  subjects: string[];
  onCreated: (entry: ErrorNotebookEntry) => void;
}) {
  const toast = useToast();
  const [subject, setSubject] = useState('');
  const [unitName, setUnitName] = useState('');
  const [title, setTitle] = useState('');
  const [causes, setCauses] = useState<ErrorCause[]>([]);
  const [binding, setBinding] = useState<LearningBlockUploadBinding | null>(null);
  const [uploading, setUploading] = useState(false);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [resetKey, setResetKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubject(subjects[0] ?? '');
    setUnitName('');
    setTitle('');
    setCauses([]);
    setBinding(null);
    setUploading(false);
    setRotationDeg(0);
    setResetKey((value) => value + 1);
    setError(null);
    setBusy(false);
    // 只在開啟時重置
  }, [open]);

  function toggleCause(cause: ErrorCause) {
    setCauses((current) =>
      current.includes(cause)
        ? current.filter((item) => item !== cause)
        : current.length >= MAX_CAPTURE_CAUSES
          ? current
          : [...current, cause],
    );
  }

  async function submit() {
    setError(null);
    if (!subject.trim()) {
      setError('請填寫科目');
      return;
    }
    if (!unitName.trim()) {
      setError('請填寫對應單元');
      return;
    }
    if (!title.trim()) {
      setError('請填寫題目關鍵字');
      return;
    }
    if (causes.length === 0) {
      setError('請至少選擇 1 個錯因');
      return;
    }
    if (!binding) {
      setError('請先上傳題目照片');
      return;
    }
    setBusy(true);
    try {
      const entry = await apiClient.createErrorNotebookEntry({
        courseId: null,
        sourceType: 'photo',
        sourceQuestionId: null,
        subject: subject.trim(),
        unitName: unitName.trim(),
        title: title.trim(),
        questionText: '',
        causes,
        solutionNote: '',
        rotationDeg,
        photo: binding,
      });
      toast.show({ title: '已收錄錯題到你的錯題本 ✓', variant: 'success' });
      onCreated(entry);
      onClose();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="10 秒拍題收錄（零手打公式）"
      description="只選科目與單元、點 1–2 顆錯因晶片、拍一張題目照片就好。"
      wide
      footer={
        <div className="grid min-w-0 gap-2">
          {error ? (
            <p role="alert" className="break-words text-body font-semibold text-text-primary">
              {error}
            </p>
          ) : null}
          <div className="flex min-w-0 flex-wrap gap-2">
            <AppButton
              variant="primary"
              role="student"
              loading={busy}
              disabled={uploading || !binding}
              aria-describedby={!binding ? 'capture-photo-hint' : undefined}
              onClick={() => void submit()}
            >
              存進我的錯題本
            </AppButton>
            <AppButton variant="ghost" disabled={busy} onClick={onClose}>
              取消
            </AppButton>
          </div>
          {!binding ? (
            <p id="capture-photo-hint" className="text-meta text-text-secondary">
              照片安全檢查完成後才能儲存
            </p>
          ) : null}
        </div>
      }
    >
      <div className="grid min-w-0 gap-4">
        <div className="grid min-w-0 gap-3 min-[900px]:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            科目（必填）
            <input
              className={INPUT_CLASS}
              list="error-notebook-subjects"
              value={subject}
              aria-invalid={error === '請填寫科目' || undefined}
              onChange={(event) => setSubject(event.target.value)}
            />
            <datalist id="error-notebook-subjects">
              {subjects.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            對應單元（必填）
            <input
              className={INPUT_CLASS}
              value={unitName}
              aria-invalid={error === '請填寫對應單元' || undefined}
              onChange={(event) => setUnitName(event.target.value)}
            />
          </label>
        </div>

        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          一句話寫題目關鍵字（必填）
          <input
            className={INPUT_CLASS}
            value={title}
            aria-invalid={error === '請填寫題目關鍵字' || undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <div className="grid min-w-0 gap-2">
          <p className="text-title font-semibold text-text-primary">
            這題當時卡在哪裡？（建議點 1–2 顆）
          </p>
          <CauseChips
            causes={ERROR_CAUSES}
            selected={causes}
            onToggle={toggleCause}
            ariaLabel="錯因"
            maxSelected={MAX_CAPTURE_CAUSES}
          />
          {causes.length >= MAX_CAPTURE_CAUSES ? (
            <p id="capture-cause-hint" className="text-meta text-text-secondary">
              最多選 5 個錯因
            </p>
          ) : null}
        </div>

        <div className="grid min-w-0 gap-2">
          <p className="text-title font-semibold text-text-primary">題目照片（必填）</p>
          <LearningBlocksPhotoUploader
            scope="error-notebook"
            onBindingChange={setBinding}
            onUploadingChange={setUploading}
            rotationDeg={rotationDeg}
            resetKey={resetKey}
            buttonLabel="上傳題目照片"
          />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AppButton
              variant="secondary"
              icon={<AppIcon icon={RotateCw} />}
              aria-label="旋轉照片 90 度"
              disabled={!binding}
              onClick={() => setRotationDeg((value) => rotateRight(value))}
            >
              旋轉 90°
            </AppButton>
            <span aria-live="polite" className="text-meta text-text-secondary">
              已旋轉至 {rotationDeg} 度
            </span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
