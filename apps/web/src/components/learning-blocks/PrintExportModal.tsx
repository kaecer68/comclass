import { useEffect, useState } from 'react';
import type { ErrorNotebookEntry, ErrorNotebookPrintExport } from '@comclass/contracts';
import { ApiRequestError, apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { openDownloadUrl } from '../../lib/learning-blocks-utils.js';
import { useExportPolling } from '../../lib/use-export-polling.js';
import { useToast } from '@comclass/ui';
import { AppButton } from '../ui/AppButton.js';
import { StatusPill } from '../ui/Chip.js';
import { Modal } from '../ui/Modal.js';
import { ExportStatusPanel } from './ExportStatusPanel.js';
import type { ExportPanelStatus } from './ExportStatusPanel.js';

export function PrintExportModal({
  open,
  onClose,
  entries,
  subjectFilter,
  unitFilter,
}: {
  open: boolean;
  onClose: () => void;
  entries: ErrorNotebookEntry[];
  subjectFilter?: string;
  unitFilter?: string;
}) {
  const toast = useToast();
  const [created, setCreated] = useState<ErrorNotebookPrintExport | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCreated(null);
    setCreating(false);
    setError(null);
    setDownloadBusy(false);
  }, [open]);

  const pollId =
    created && (created.status === 'pending' || created.status === 'processing') ? created.id : null;
  const poll = useExportPolling<ErrorNotebookPrintExport>({
    exportId: pollId,
    fetchStatus: (id) => apiClient.getErrorPrintExport(id),
    statusOf: (data) => data.status,
  });

  const current = poll.data ?? created;
  let status: ExportPanelStatus = 'idle';
  if (created) {
    if (current?.status === 'failed' || (created.status === 'ready' ? false : poll.phase === 'failed')) {
      status = 'failed';
    } else if (current?.status === 'ready') {
      status = 'ready';
    } else {
      status = 'processing';
    }
  }

  const tooMany = entries.length > 100;
  const scopeLabel = `匯出範圍：${subjectFilter && subjectFilter !== '全部科目' ? subjectFilter : '全部科目'}｜${unitFilter || '全部單元'}・共 ${entries.length} 題`;

  async function createExport() {
    if (tooMany || entries.length === 0) return;
    setError(null);
    setCreating(true);
    try {
      const response = await apiClient.createErrorPrintExport({
        subject: subjectFilter && subjectFilter !== '全部科目' ? subjectFilter : undefined,
        unitName: unitFilter || undefined,
        entryIds: entries.map((entry) => entry.id),
      });
      setCreated(response);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setCreating(false);
    }
  }

  async function download() {
    if (!current) return;
    const token = getToken();
    setDownloadBusy(true);
    try {
      const result = await apiClient.getErrorPrintExportDownload(current.id, token);
      openDownloadUrl(result.url);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 404) {
        toast.show({ title: '複習卷還沒準備好，請稍後再試', variant: 'error' });
      } else {
        toast.show({ title: '下載失敗', description: getErrorMessage(caught), variant: 'error' });
      }
    } finally {
      setDownloadBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="紙本段考複習卷（題目與詳解自動分頁）"
      description="配合學校與大考紙筆手感，匯出後可直接雙面列印寫在紙上，背面或末頁才看詳解。"
      wide
      footer={
        <AppButton variant="ghost" onClick={onClose}>
          關閉
        </AppButton>
      }
    >
      <div className="grid min-w-0 gap-4">
        <StatusPill tone="neutral">{scopeLabel}</StatusPill>
        {tooMany ? (
          <p role="alert" className="text-body font-semibold text-text-primary">
            一次最多匯出 100 題，請先縮小範圍
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="break-words text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}

        <section className="grid min-w-0 gap-2 rounded-tile bg-surface-panel p-3">
          <h3 className="text-title font-bold text-text-primary">
            第 1 頁｜段考衝刺練習題（共 {entries.length} 題・無答案版）
          </h3>
          <ol className="grid min-w-0 gap-1 text-body text-text-primary">
            {entries.map((entry, index) => (
              <li key={entry.id} className="break-words">
                {index + 1}. [{entry.subject}・{entry.unitName}] {entry.title}
              </li>
            ))}
          </ol>
        </section>
        <hr className="border-border-subtle" />
        <section className="grid min-w-0 gap-2 rounded-tile bg-surface-panel p-3">
          <h3 className="text-title font-bold text-text-primary">
            第 2 頁｜詳解附錄（獨立頁，寫完再翻）
          </h3>
          <ol className="grid min-w-0 gap-1 text-body text-text-secondary">
            {entries.map((entry, index) => (
              <li key={entry.id} className="break-words">
                {index + 1}. {entry.solutionNote.trim() || '（這題尚未填寫解法筆記）'}
              </li>
            ))}
          </ol>
        </section>

        {status === 'idle' ? (
          <div className="flex min-w-0 flex-wrap">
            <AppButton
              variant="primary"
              role="student"
              loading={creating}
              disabled={tooMany || entries.length === 0}
              onClick={() => void createExport()}
            >
              匯出紙本複習卷（題解分離）
            </AppButton>
          </div>
        ) : (
          <ExportStatusPanel
            status={status}
            fileSizeBytes={current?.fileSizeBytes}
            downloadBusy={downloadBusy}
            readyLabel="紙本複習卷已準備好 ✓"
            failedLabel="紙本複習卷產生失敗，請再試一次"
            downloadLabel="下載紙本複習卷（PDF）"
            onDownload={() => void download()}
            onRetry={() => void createExport()}
          />
        )}
      </div>
    </Modal>
  );
}
