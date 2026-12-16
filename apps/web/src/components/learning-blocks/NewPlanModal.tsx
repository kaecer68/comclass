import { useMemo, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { SelfDirectedCategory, SelfDirectedMilestone, SelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage } from '../../lib/api-client.js';
import { CATEGORY_LABELS, PLAN_TEMPLATES } from '../../lib/learning-blocks-labels.js';
import { cx } from '../ui/cx.js';
import { AppButton } from '../ui/AppButton.js';
import { Modal } from '../ui/Modal.js';
import { MilestoneEditor } from './MilestoneEditor.js';

const INPUT_CLASS =
  'min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary';

function defaultTerm(): string {
  const now = new Date();
  const rocYear = now.getFullYear() - 1911;
  const month = now.getMonth() + 1;
  const half = month >= 8 || month <= 1 ? 1 : 2;
  return `${rocYear} 學年度第 ${half} 學期`;
}

function emptyMilestones(): SelfDirectedMilestone[] {
  return [
    { title: '', weeks: '第 1–3 週', description: '' },
    { title: '', weeks: '第 4–9 週', description: '' },
    { title: '', weeks: '第 10–14 週', description: '' },
    { title: '', weeks: '第 15–18 週', description: '' },
  ];
}

export function NewPlanModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (plan: SelfDirectedPlan) => void;
}) {
  const toast = useToast();
  const [template, setTemplate] = useState<SelfDirectedCategory | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<SelfDirectedCategory | null>(null);
  const [title, setTitle] = useState('');
  const [motivation, setMotivation] = useState('');
  const [academicTerm, setAcademicTerm] = useState(defaultTerm);
  const [category, setCategory] = useState<SelfDirectedCategory>('other');
  const [targetHours, setTargetHours] = useState('18');
  const [milestones, setMilestones] = useState<SelfDirectedMilestone[]>(emptyMilestones);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const milestonesInvalid = useMemo(
    () => milestones.some((item) => item.title.trim().length === 0),
    [milestones],
  );

  function applyTemplate(nextCategory: SelfDirectedCategory) {
    const found = PLAN_TEMPLATES.find((item) => item.category === nextCategory);
    if (!found) return;
    setTemplate(nextCategory);
    setCategory(found.category);
    setTitle(found.title);
    setMotivation(found.motivation);
    setMilestones(found.milestones.map((item) => ({ ...item })));
    setDirty(false);
    setPendingTemplate(null);
    setError(null);
  }

  function chooseTemplate(nextCategory: SelfDirectedCategory) {
    if (dirty && title.trim().length > 0) {
      setPendingTemplate(nextCategory);
      return;
    }
    applyTemplate(nextCategory);
  }

  function resetForm() {
    setTemplate(null);
    setDirty(false);
    setPendingTemplate(null);
    setTitle('');
    setMotivation('');
    setAcademicTerm(defaultTerm());
    setCategory('other');
    setTargetHours('18');
    setMilestones(emptyMilestones());
    setError(null);
    setBusy(false);
  }

  async function submit(submitToTeacher: boolean) {
    setError(null);
    if (!title.trim()) {
      setError('請填寫學習主題名稱');
      return;
    }
    if (!academicTerm.trim()) {
      setError('請填寫學期');
      return;
    }
    const hours = Number(targetHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 200) {
      setError('請輸入 1 到 200 之間的時數');
      return;
    }
    if (milestonesInvalid) {
      setError('請填寫每個階段的目標');
      return;
    }
    setBusy(true);
    try {
      const plan = await apiClient.createSelfDirectedPlan({
        courseId: null,
        academicTerm: academicTerm.trim(),
        category,
        title: title.trim(),
        motivation: motivation.trim(),
        targetHours: hours,
        milestones: milestones.map((item) => ({
          title: item.title.trim(),
          weeks: item.weeks?.trim() ?? '',
          hours: item.hours,
          description: item.description?.trim() ?? '',
        })),
        submit: submitToTeacher,
      });
      toast.show({
        title: submitToTeacher
          ? '計畫書已送出，指導老師會在雷達中收到通知'
          : '已儲存草稿，可以隨時再修改',
        variant: 'success',
      });
      resetForm();
      onCreated(plan);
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
      onClose={() => {
        resetForm();
        onClose();
      }}
      title="新增 18 週自主學習計畫書"
      description="選一個起步範本，改成自己的題目，3 分鐘就能送出。"
      wide
      footer={
        <div className="grid min-w-0 gap-2">
          <p className="text-meta text-text-secondary">
            送出後將請指導老師審閱可行性與安全事項
          </p>
          <div className="flex min-w-0 flex-wrap gap-2">
            <AppButton
              variant="primary"
              role="student"
              loading={busy}
              onClick={() => void submit(true)}
            >
              送出計畫書給老師審核
            </AppButton>
            <AppButton variant="secondary" disabled={busy} onClick={() => void submit(false)}>
              先存草稿
            </AppButton>
            <AppButton
              variant="ghost"
              disabled={busy}
              onClick={() => {
                resetForm();
                onClose();
              }}
            >
              取消
            </AppButton>
          </div>
        </div>
      }
    >
      <div className="grid min-w-0 gap-4">
        <div role="group" aria-label="起步範本" className="flex min-w-0 flex-wrap gap-2">
          {PLAN_TEMPLATES.map((item) => {
            const active = template === item.category;
            return (
              <button
                key={item.category}
                type="button"
                aria-pressed={active}
                onClick={() => chooseTemplate(item.category)}
                className={cx(
                  'inline-flex min-h-12 min-w-12 items-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
                  active && 'border-role-student bg-surface-elevated font-bold text-role-student-strong',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {pendingTemplate ? (
          <div
            role="group"
            aria-label="覆蓋確認"
            className="grid min-w-0 gap-2 rounded-tile border border-border-control bg-surface-panel p-3"
          >
            <p className="text-body text-text-primary">選範本會覆蓋你已填的內容</p>
            <div className="flex flex-wrap gap-2">
              <AppButton variant="secondary" onClick={() => applyTemplate(pendingTemplate)}>
                覆蓋並套用範本
              </AppButton>
              <AppButton variant="ghost" onClick={() => setPendingTemplate(null)}>
                保留目前內容
              </AppButton>
            </div>
          </div>
        ) : null}

        {error ? (
          <p
            id="new-plan-error"
            role="alert"
            className="break-words text-body font-semibold text-text-primary"
          >
            {error}
          </p>
        ) : null}

        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          學習主題名稱（必填）
          <input
            className={INPUT_CLASS}
            value={title}
            aria-invalid={error === '請填寫學習主題名稱' || undefined}
            aria-describedby={error ? 'new-plan-error' : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              setDirty(true);
            }}
          />
        </label>

        <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
          我想解決什麼問題／學習動機
          <textarea
            rows={3}
            className={INPUT_CLASS}
            value={motivation}
            onChange={(event) => {
              setMotivation(event.target.value);
              setDirty(true);
            }}
          />
        </label>

        <div className="grid min-w-0 gap-3 min-[900px]:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            學期（必填）
            <input
              className={INPUT_CLASS}
              value={academicTerm}
              onChange={(event) => setAcademicTerm(event.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-title font-semibold text-text-primary">
            學習類別
            <select
              className={INPUT_CLASS}
              value={category}
              onChange={(event) => setCategory(event.target.value as SelfDirectedCategory)}
            >
              {(Object.keys(CATEGORY_LABELS) as SelfDirectedCategory[]).map((key) => (
                <option key={key} value={key}>
                  {CATEGORY_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </div>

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

        <MilestoneEditor value={milestones} onChange={setMilestones} idPrefix="new-plan" disabled={busy} />
      </div>
    </Modal>
  );
}
