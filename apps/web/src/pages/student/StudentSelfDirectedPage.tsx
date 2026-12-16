import { useEffect, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { useToast } from '@comclass/ui';
import type { SelfDirectedPlan } from '@comclass/contracts';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { CATEGORY_LABELS, PLAN_STATUS_LABELS } from '../../lib/learning-blocks-labels.js';
import { RoleShell } from '../../components/RoleShell.js';
import { AppIcon } from '../../components/AppIcon.js';
import { AppButton } from '../../components/ui/AppButton.js';
import { Card, PageTitleCard } from '../../components/ui/Card.js';
import { Chip, StatusPill } from '../../components/ui/Chip.js';
import { ModuleGate, useModuleFlags, useModuleFlagsLoading } from '../../components/ui/ModuleGate.js';
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/StateViews.js';
import { MilestoneList } from '../../components/learning-blocks/MilestoneList.js';
import { RevisionHistory } from '../../components/learning-blocks/RevisionHistory.js';
import { WeeklyLogForm } from '../../components/learning-blocks/WeeklyLogForm.js';
import { WeeklyLogList } from '../../components/learning-blocks/WeeklyLogList.js';
import { NewPlanModal } from '../../components/learning-blocks/NewPlanModal.js';
import { PlanRevisionModal } from '../../components/learning-blocks/PlanRevisionModal.js';
import { PlanExportModal } from '../../components/learning-blocks/PlanExportModal.js';
import { AiSplitModal } from '../../components/learning-blocks/AiSplitModal.js';

const POLL_INTERVAL_MS = 3000;
const POLL_MAX_ATTEMPTS = 20;

export function StudentSelfDirectedPage() {
  return (
    <RoleShell>
      <StudentSelfDirectedGate />
    </RoleShell>
  );
}

function StudentSelfDirectedGate() {
  const flags = useModuleFlags();
  const flagsLoading = useModuleFlagsLoading();
  if (flagsLoading) return <Skeleton rows={2} label="模組設定載入中" />;
  if (!flags.selfDirectedPlan) {
    return (
      <Card>
        <p className="text-title font-bold text-text-primary">自主學習功能尚未開啟</p>
        <p className="mt-1 text-body text-text-secondary">
          請向學校確認學習模組設定，開啟後就能使用自主學習計畫。
        </p>
      </Card>
    );
  }
  return (
    <ModuleGate flag="selfDirectedPlan">
      <StudentSelfDirectedContent />
    </ModuleGate>
  );
}

function HoursProgress({ plan }: { plan: SelfDirectedPlan }) {
  const target = plan.targetHours;
  const hours = plan.totalHours;
  const pct = target > 0 ? Math.min(100, (hours / target) * 100) : 0;
  const remaining = Math.round((target - hours) * 10) / 10;
  return (
    <div className="mt-4 grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <p className="text-title font-bold tabular-nums text-text-primary">
          累計執行時數：{hours} / {target} 小時
        </p>
        <p className="text-body text-text-secondary">
          {remaining > 0
            ? `再完成 ${remaining} 小時即可達標，彙整上傳學習歷程多元表現`
            : `已達 ${target} 小時目標 ✓ 可隨時彙整成果報告`}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label="自主學習時數進度"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={hours}
        aria-valuetext={`累計 ${hours} 小時，目標 ${target} 小時`}
        className="h-3 w-full rounded-full border border-border-subtle bg-surface-panel"
      >
        <div className="h-full rounded-full bg-role-student" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function StudentSelfDirectedContent() {
  const toast = useToast();
  const [plans, setPlans] = useState<SelfDirectedPlan[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [newOpen, setNewOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [pollTick, setPollTick] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void apiClient
      .listSelfDirectedPlans(token)
      .then((response) => {
        if (active) setPlans(response.items);
      })
      .catch((caught) => {
        if (active) setError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadToken]);

  const plan = plans && plans.length > 0 ? plans[0]! : null;

  const hasPendingPhoto =
    plan?.logs.some(
      (log) => log.hasPhoto && (log.scanStatus === 'pending' || log.scanStatus === 'scanning'),
    ) ?? false;

  useEffect(() => {
    if (!plan || !hasPendingPhoto) return;
    if (pollTick >= POLL_MAX_ATTEMPTS) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const latest = await apiClient.getSelfDirectedPlan(plan.id);
        if (cancelled) return;
        setPlans((current) =>
          current ? current.map((item) => (item.id === latest.id ? latest : item)) : current,
        );
      } catch {
        // 下一輪再試
      } finally {
        if (!cancelled) setPollTick((value) => value + 1);
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [plan, hasPendingPhoto, pollTick]);

  function updatePlan(next: SelfDirectedPlan) {
    setPlans((current) =>
      current ? current.map((item) => (item.id === next.id ? next : item)) : current,
    );
  }

  async function submitPlan() {
    if (!plan) return;
    setSubmitBusy(true);
    try {
      const updated = await apiClient.submitSelfDirectedPlan(plan.id);
      updatePlan(updated);
      toast.show({ title: '計畫書已送出，指導老師會在雷達中收到通知', variant: 'success' });
    } catch (caught) {
      toast.show({ title: '送出失敗', description: getErrorMessage(caught), variant: 'error' });
    } finally {
      setSubmitBusy(false);
    }
  }

  const exportDisabled = !plan || !(plan.status === 'active' || plan.status === 'completed');
  const aiEligible =
    plan && (plan.status === 'draft' || plan.status === 'pending_approval');

  return (
    <div className="grid min-w-0 gap-4">
      <PageTitleCard
        role="student"
        badge="我的學習"
        title="自主學習計畫"
        description="18 週計畫、每週 30 秒微紀錄與成果彙整都在這裡。"
        action={
          plans && plans.length > 0 ? (
            <AppButton
              variant="outline"
              icon={<AppIcon icon={Plus} />}
              onClick={() => setNewOpen(true)}
            >
              ＋ 新增計畫書（3 分鐘範本）
            </AppButton>
          ) : null
        }
      />

      {loading ? (
        <Skeleton rows={3} label="自主學習資料載入中" />
      ) : error ? (
        <ErrorState
          title="載入自主學習資料失敗"
          message={error}
          onRetry={() => setReloadToken((value) => value + 1)}
        />
      ) : !plan ? (
        <EmptyState
          title="還沒有自主學習計畫"
          description="選一個起步範本，3 分鐘就能送出第一份計畫書。"
          action={
            <AppButton
              variant="primary"
              role="student"
              icon={<AppIcon icon={Plus} />}
              onClick={() => setNewOpen(true)}
            >
              ＋ 新增計畫書（3 分鐘範本）
            </AppButton>
          }
        />
      ) : (
        <>
          <Card className="border-l-4 border-role-student">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Chip>我的學習｜108 課綱彈性時間</Chip>
                  <StatusPill tone={PLAN_STATUS_LABELS[plan.status].tone}>
                    {PLAN_STATUS_LABELS[plan.status].label}
                  </StatusPill>
                </div>
                <h1 className="mt-2 break-words text-h1 font-bold text-text-primary">
                  {plan.title}
                </h1>
                <p className="mt-1 break-words text-body text-text-secondary">
                  類型：{CATEGORY_LABELS[plan.category]}｜指導老師：
                  {plan.advisorTeacherName ?? '尚未指派'}｜學期：{plan.academicTerm}
                </p>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {plan.status === 'draft' ? (
                  <AppButton variant="secondary" loading={submitBusy} onClick={() => void submitPlan()}>
                    送出計畫書給老師審核
                  </AppButton>
                ) : null}
                {aiEligible ? (
                  <ModuleGate flag="aiTutor">
                    <AppButton
                      variant="outline"
                      icon={<AppIcon icon={Sparkles} />}
                      onClick={() => setAiOpen(true)}
                    >
                      AI 幫我把點子拆成 18 週進度
                    </AppButton>
                  </ModuleGate>
                ) : null}
                <AppButton variant="outline" onClick={() => setRevisionOpen(true)}>
                  申請微調計畫
                </AppButton>
                <div className="grid gap-1">
                  <AppButton
                    variant="primary"
                    role="student"
                    disabled={exportDisabled}
                    aria-describedby={exportDisabled ? 'export-disabled-hint' : undefined}
                    onClick={() => setExportOpen(true)}
                  >
                    彙整成果報告
                  </AppButton>
                  {exportDisabled ? (
                    <span id="export-disabled-hint" className="text-meta text-text-secondary">
                      指導老師核准後才能彙整成果報告
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <HoursProgress plan={plan} />
          </Card>

          <div className="grid min-w-0 gap-4 min-[900px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            <Card className="grid min-w-0 content-start gap-3">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h2 className="text-h2 font-bold text-text-primary">階段里程碑</h2>
                <Chip>{plan.milestones.length} 階段進度・可隨時微調</Chip>
              </div>
              <MilestoneList milestones={plan.milestones} totalHours={plan.totalHours} />
              <RevisionHistory revisions={plan.revisions} />
            </Card>

            <Card className="grid min-w-0 content-start gap-4">
              <WeeklyLogForm plan={plan} onPlanUpdated={updatePlan} />
              <WeeklyLogList plan={plan} />
            </Card>
          </div>
        </>
      )}

      <NewPlanModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(created) => setPlans((current) => [created, ...(current ?? [])])}
      />
      {plan ? (
        <>
          <PlanRevisionModal
            open={revisionOpen}
            onClose={() => setRevisionOpen(false)}
            plan={plan}
            onUpdated={updatePlan}
          />
          <PlanExportModal
            open={exportOpen}
            onClose={() => setExportOpen(false)}
            plan={plan}
          />
          <ModuleGate flag="aiTutor">
            <AiSplitModal
              open={aiOpen}
              onClose={() => setAiOpen(false)}
              plan={plan}
              onApplied={updatePlan}
            />
          </ModuleGate>
        </>
      ) : null}
    </div>
  );
}
