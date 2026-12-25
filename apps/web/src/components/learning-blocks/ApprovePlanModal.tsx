import { useEffect, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { TeacherSelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { CATEGORY_LABELS } from '../../lib/learning-blocks-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { MilestoneList } from './MilestoneList.js';

export function ApprovePlanModal({
  open,
  onClose,
  plan,
  onApproved,
}: {
  open: boolean;
  onClose: () => void;
  plan: TeacherSelfDirectedPlan;
  onApproved: (plan: TeacherSelfDirectedPlan) => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNote('');
    setError(null);
    setBusy(false);
  }, [open, plan.id]);

  async function approve() {
    setError(null);
    setBusy(true);
    try {
      const updated = await apiClient.approveTeacherSelfDirectedPlan(plan.id, {
        note: note.trim() || undefined,
      });
      toast.show({ title: `已核准 ${plan.studentName} 的自主學習計畫`, variant: 'success' });
      onApproved(updated);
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
      title="核准計畫書"
      description="核准後學生可以開始每週微紀錄與期中微調。"
      wide
      footer={
        <div className="flex min-w-0 flex-wrap gap-2">
          <AppButton variant="primary" role="teacher" loading={busy} onClick={() => void approve()}>
            核准計畫書
          </AppButton>
          <AppButton variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </AppButton>
        </div>
      }
    >
      <div className="grid min-w-0 gap-3">
        {error ? (
          <p role="alert" className="break-words text-body font-semibold text-text-primary">
            {error}
          </p>
        ) : null}
        <div className="min-w-0">
          <p className="break-words text-title font-bold text-text-primary">
            {plan.studentName}：{plan.title}
          </p>
          <p className="break-words text-body text-text-secondary">
            {CATEGORY_LABELS[plan.category]}｜目標 {plan.targetHours} 小時
          </p>
          {plan.motivation ? (
            <p className="mt-2 break-words text-body text-text-primary">{plan.motivation}</p>
          ) : null}
        </div>
        <div className="grid min-w-0 gap-2">
          <p className="text-title font-bold text-text-primary">4 階段進度</p>
          <MilestoneList milestones={plan.milestones} totalHours={plan.totalHours} showProgress={false} />
        </div>
        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          給學生的話（選填）
          <textarea
            rows={2}
            className="min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary"
            value={note}
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
    </Modal>
  );
}
