import { useEffect, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { CreatePlanRevisionInput, SelfDirectedMilestone, SelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { MilestoneEditor } from './MilestoneEditor.js';

const INPUT_CLASS =
  'min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary';

function milestonesEqual(a: SelfDirectedMilestone[], b: SelfDirectedMilestone[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function PlanRevisionModal({
  open,
  onClose,
  plan,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  plan: SelfDirectedPlan;
  onUpdated: (plan: SelfDirectedPlan) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [title, setTitle] = useState(plan.title);
  const [motivation, setMotivation] = useState(plan.motivation);
  const [targetHours, setTargetHours] = useState(String(plan.targetHours));
  const [milestones, setMilestones] = useState<SelfDirectedMilestone[]>(
    plan.milestones.map((item) => ({ ...item })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setTitle(plan.title);
    setMotivation(plan.motivation);
    setTargetHours(String(plan.targetHours));
    setMilestones(plan.milestones.map((item) => ({ ...item })));
    setError(null);
    setBusy(false);
  }, [open, plan]);

  async function submit() {
    setError(null);
    if (!reason.trim()) {
      setError('請填寫調整原因');
      return;
    }
    const payload: CreatePlanRevisionInput = { reason: reason.trim() };
    let changed = false;
    if (title.trim() !== plan.title) {
      payload.title = title.trim();
      changed = true;
    }
    if (motivation.trim() !== plan.motivation) {
      payload.motivation = motivation.trim();
      changed = true;
    }
    const hours = Number(targetHours);
    if (Number.isFinite(hours) && hours !== plan.targetHours) {
      payload.targetHours = hours;
      changed = true;
    }
    if (!milestonesEqual(milestones, plan.milestones)) {
      payload.milestones = milestones.map((item) => ({
        title: item.title.trim(),
        weeks: item.weeks?.trim() ?? '',
        hours: item.hours,
        description: item.description?.trim() ?? '',
      }));
      changed = true;
    }
    if (!changed) {
      setError('請至少調整一項內容');
      return;
    }
    if (payload.milestones?.some((item) => item.title.length === 0)) {
      setError('請填寫每個階段的目標');
      return;
    }
    setBusy(true);
    try {
      const response = await apiClient.createSelfDirectedPlanRevision(plan.id, payload);
      toast.show({ title: '已記錄期中調整並保留原版對照', variant: 'success' });
      onUpdated(response.plan);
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
      title="申請期中計畫微調（保留原版紀錄）"
      description="108 課綱重視學習調整過程，修改理由也會成為成果報告中的亮點。"
      wide
      footer={
        <div className="flex min-w-0 flex-wrap gap-2">
          <AppButton variant="primary" role="student" loading={busy} onClick={() => void submit()}>
            保留原版並提交調整
          </AppButton>
          <AppButton variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </AppButton>
        </div>
      }
    >
      <div className="grid min-w-0 gap-4">
        {error ? (
          <p id="plan-revision-error" role="alert" className="break-words text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          為什麼需要調整原定進度或目標？（必填）
          <textarea
            rows={4}
            className={INPUT_CLASS}
            value={reason}
            aria-invalid={error === '請填寫調整原因' || undefined}
            aria-describedby={error ? 'plan-revision-error' : undefined}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          學習主題名稱
          <input className={INPUT_CLASS} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          學習動機
          <textarea
            rows={3}
            className={INPUT_CLASS}
            value={motivation}
            onChange={(event) => setMotivation(event.target.value)}
          />
        </label>
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          目標時數（小時）
          <input
            type="number"
            inputMode="decimal"
            min={1}
            max={200}
            step={0.5}
            className={INPUT_CLASS}
            value={targetHours}
            onChange={(event) => setTargetHours(event.target.value)}
          />
        </label>
        <MilestoneEditor value={milestones} onChange={setMilestones} idPrefix="plan-revision" disabled={busy} />
      </div>
    </Modal>
  );
}
