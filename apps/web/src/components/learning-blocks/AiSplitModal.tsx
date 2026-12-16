import { useCallback, useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { SelfDirectedMilestone, SelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { MilestoneEditor } from './MilestoneEditor.js';

export function AiSplitModal({
  open,
  onClose,
  plan,
  onApplied,
}: {
  open: boolean;
  onClose: () => void;
  plan: SelfDirectedPlan;
  onApplied: (plan: SelfDirectedPlan) => void;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'ai' | 'fallback' | null>(null);
  const [milestones, setMilestones] = useState<SelfDirectedMilestone[]>([]);
  const [reason, setReason] = useState('依 AI 拆解草稿調整階段進度');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runSplit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiClient.aiSplitSelfDirectedPlan(plan.id, {
        title: plan.title,
        category: plan.category,
        motivation: plan.motivation,
      });
      setMode(result.mode);
      setMilestones(
        result.milestones.slice(0, 8).map((item) => ({
          title: item.title,
          weeks: item.weeks ?? '',
          hours: item.hours,
          description: item.description ?? '',
        })),
      );
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [plan.id, plan.title, plan.category, plan.motivation]);

  useEffect(() => {
    if (!open) return;
    setMode(null);
    setReason('依 AI 拆解草稿調整階段進度');
    setError(null);
    void runSplit();
  }, [open, runSplit]);

  async function apply() {
    setError(null);
    if (!reason.trim()) {
      setError('請填寫調整原因');
      return;
    }
    if (milestones.some((item) => item.title.trim().length === 0)) {
      setError('請填寫每個階段的目標');
      return;
    }
    setBusy(true);
    try {
      const response = await apiClient.createSelfDirectedPlanRevision(plan.id, {
        reason: reason.trim(),
        milestones: milestones.map((item) => ({
          title: item.title.trim(),
          weeks: item.weeks?.trim() ?? '',
          hours: item.hours,
          description: item.description?.trim() ?? '',
        })),
      });
      toast.show({ title: '已套用並保留原版對照', variant: 'success' });
      onApplied(response.plan);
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
      title="AI 幫我把點子拆成 18 週進度"
      description="草稿僅供參考，套用前可以自由改寫每一階段；套用後會在微調紀錄留下一筆。"
      wide
      footer={
        <div className="flex min-w-0 flex-wrap gap-2">
          <AppButton variant="primary" role="student" loading={busy} onClick={() => void apply()}>
            套用到我的計畫
          </AppButton>
          <AppButton variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </AppButton>
        </div>
      }
    >
      <div className="grid min-w-0 gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <AppButton
            variant="outline"
            icon={<AppIcon icon={Sparkles} />}
            loading={loading}
            onClick={() => void runSplit()}
          >
            重新拆解
          </AppButton>
        </div>
        {mode === 'fallback' ? (
          <p
            role="status"
            className="rounded-tile border border-dashed border-border-control bg-surface-panel p-3 text-body text-text-primary"
          >
            目前未啟用 AI 模型，已先給你標準 4 階段模板，可以直接修改。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="break-words text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}
        {loading ? (
          <p aria-busy="true" className="text-body text-text-secondary">
            處理中…
          </p>
        ) : (
          <MilestoneEditor value={milestones} onChange={setMilestones} idPrefix="ai-split" disabled={busy} />
        )}
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          調整原因（必填）
          <textarea
            rows={2}
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      </div>
    </Modal>
  );
}
