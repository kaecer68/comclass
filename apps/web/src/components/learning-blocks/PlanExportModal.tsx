import { useEffect, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { CreateSelfDirectedExportResponse, SelfDirectedExport, SelfDirectedPlan } from '@comclass/contracts';
import { ApiRequestError, apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { openDownloadUrl } from '../../lib/learning-blocks-utils.js';
import { useModuleFlags } from '../ui/ModuleGate.js';
import { AppButton } from '../ui/AppButton.js';
import { Chip, StatusPill } from '../ui/Chip.js';
import { Modal } from '../ui/Modal.js';
import { useExportPolling } from '../../lib/use-export-polling.js';
import { ExportStatusPanel } from './ExportStatusPanel.js';
import type { ExportPanelStatus } from './ExportStatusPanel.js';

export function PlanExportModal({
  open,
  onClose,
  plan,
}: {
  open: boolean;
  onClose: () => void;
  plan: SelfDirectedPlan;
}) {
  const toast = useToast();
  const flags = useModuleFlags();
  const [reflection, setReflection] = useState('');
  const [syncPortfolio, setSyncPortfolio] = useState(false);
  const [created, setCreated] = useState<CreateSelfDirectedExportResponse | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [portfolioNote, setPortfolioNote] = useState<string | null>(null);

  const pollExportId =
    created && (created.export.status === 'pending' || created.export.status === 'processing')
      ? created.export.id
      : null;
  const poll = useExportPolling<SelfDirectedExport>({
    exportId: pollExportId,
    fetchStatus: (id) => apiClient.getSelfDirectedExport(id),
    statusOf: (data) => data.status,
  });

  useEffect(() => {
    if (!open) return;
    setReflection('');
    setSyncPortfolio(false);
    setCreated(null);
    setSubmitError(null);
    setSubmitting(false);
    setDownloadBusy(false);
    setPortfolioNote(null);
  }, [open]);

  const currentExport = poll.data ?? created?.export ?? null;
  let status: ExportPanelStatus = 'idle';
  if (created) {
    if (currentExport?.status === 'failed' || (created.export.status === 'ready' ? false : poll.phase === 'failed')) {
      status = 'failed';
    } else if (currentExport?.status === 'ready') {
      status = 'ready';
    } else {
      status = 'processing';
    }
  }

  async function generate() {
    setSubmitError(null);
    setPortfolioNote(null);
    setSubmitting(true);
    try {
      const response = await apiClient.createSelfDirectedExport(plan.id, {
        reflection: reflection.trim(),
        syncPortfolio: flags.portfolioDraft && plan.courseId ? syncPortfolio : false,
      });
      setCreated(response);
      if (response.portfolioArtifactId) {
        const text =
          response.portfolioMode === 'updated'
            ? '已更新學習歷程草稿'
            : response.portfolioMode === 'existing'
              ? '學習歷程草稿裡已經有這份成果'
              : '已加入學習歷程草稿';
        toast.show({ title: text, variant: 'success' });
      } else if (syncPortfolio) {
        setPortfolioNote('這個計畫沒有對應課堂，成果只會以 PDF 下載。');
      }
    } catch (caught) {
      setSubmitError(getErrorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  }

  async function download() {
    if (!currentExport) return;
    const token = getToken();
    setDownloadBusy(true);
    try {
      const result = await apiClient.getSelfDirectedExportDownload(currentExport.id, token);
      openDownloadUrl(result.url);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 404) {
        toast.show({ title: '成果報告還沒準備好，請稍後再試', variant: 'error' });
      } else {
        toast.show({ title: '下載失敗', description: getErrorMessage(caught), variant: 'error' });
      }
    } finally {
      setDownloadBusy(false);
    }
  }

  const statusLabel = plan.status === 'active' || plan.status === 'completed'
    ? plan.status === 'completed' ? '已完成' : '執行中（指導老師已核准）'
    : plan.status === 'pending_approval'
      ? '待指導老師審核'
      : plan.status === 'draft'
        ? '草稿（尚未送出）'
        : '已封存';
  const photoCount = plan.logs.filter((log) => log.hasPhoto).length;
  const revisionCount = plan.revisions.filter((rev) => rev.revisionType === 'student_revision').length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="學習歷程多元表現報告預覽"
      description="單檔整合計畫書＋期中微調＋每週紀錄照片＋反思。"
      wide
      footer={
        <AppButton variant="ghost" onClick={onClose}>
          關閉
        </AppButton>
      }
    >
      <div className="grid min-w-0 gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusPill tone="neutral">單檔整合計畫書＋每週紀錄＋調整紀錄＋反思</StatusPill>
        </div>

        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          跨週自我反思
          <textarea
            rows={3}
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
            value={reflection}
            onChange={(event) => setReflection(event.target.value)}
          />
        </label>

        {flags.portfolioDraft && plan.courseId ? (
          <label className="flex min-h-12 min-w-0 items-center gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3 text-body font-semibold text-text-primary">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={syncPortfolio}
              onChange={(event) => setSyncPortfolio(event.target.checked)}
            />
            同時加入學習歷程草稿
          </label>
        ) : null}
        {flags.portfolioDraft && !plan.courseId ? (
          <p className="text-body text-text-secondary">
            這個計畫沒有對應課堂，成果只會以 PDF 下載。
          </p>
        ) : null}

        <div className="grid min-w-0 gap-3 rounded-tile bg-surface-panel p-3">
          <section className="grid min-w-0 gap-1">
            <h3 className="text-title font-bold text-text-primary">
              一、自主學習計畫書與期中微調對照
            </h3>
            <p className="break-words text-body text-text-secondary">
              {plan.title}｜累計 {plan.totalHours} 小時｜微調 {revisionCount} 次
            </p>
          </section>
          <section className="grid min-w-0 gap-1">
            <h3 className="text-title font-bold text-text-primary">
              二、執行歷程與每週證據照片摘要
            </h3>
            <p className="break-words text-body text-text-secondary">
              已收錄 {plan.logs.length} 則每週紀錄、{photoCount} 張實作照片。
            </p>
          </section>
          <section className="grid min-w-0 gap-1">
            <h3 className="text-title font-bold text-text-primary">
              三、跨週自我反思與指導老師認證
            </h3>
            <p className="break-words text-body text-text-primary">
              {reflection.trim() || '（尚未填寫反思）'}
            </p>
            <p className="text-body text-text-secondary">
              指導老師簽核狀態：{statusLabel}
            </p>
          </section>
        </div>

        {portfolioNote ? (
          <p role="status" className="text-body text-text-secondary">
            {portfolioNote}
          </p>
        ) : null}

        {submitError ? (
          <p role="alert" className="break-words text-body font-semibold text-text-primary">
            {submitError}
          </p>
        ) : null}

        <ExportStatusPanel
          status={status}
          fileSizeBytes={currentExport?.fileSizeBytes}
          within4mbLimit={currentExport?.within4mbLimit}
          showFourMbCheck
          downloadBusy={downloadBusy}
          onDownload={() => void download()}
          onRetry={() => void generate()}
        />

        {status === 'idle' ? (
          <div className="flex min-w-0 flex-wrap">
            <AppButton
              variant="primary"
              role="student"
              loading={submitting}
              onClick={() => void generate()}
            >
              產生成果報告
            </AppButton>
          </div>
        ) : null}

        <Chip>學校學習歷程平台單檔上限 4 MB</Chip>
      </div>
    </Modal>
  );
}
