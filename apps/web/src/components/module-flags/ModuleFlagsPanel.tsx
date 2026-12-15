import { useEffect, useMemo, useState } from 'react';
import { useToast } from '@comclass/ui';
import type { ModuleFlagKey, ModuleFlags } from '../../lib/module-flags.js';
import type { UpdateOrgModuleFlagsInput } from '@comclass/contracts';
import {
  MODULE_FLAG_KEYS,
  MODULE_FLAG_STAGE_PRESETS,
  MODULE_FLAG_STAGES,
  toApiModuleFlags,
  toModuleFlags,
} from '../../lib/module-flags.js';
import { apiClient, getErrorMessage, getToken } from '../../lib/api-client.js';
import { Card } from '../ui/Card.js';
import { StatusPill } from '../ui/Chip.js';
import { Modal } from '../ui/Modal.js';
import { AppButton } from '../ui/AppButton.js';
import { FlagSwitchRow } from './FlagSwitchRow.js';
import { ErrorState, Skeleton } from '../ui/StateViews.js';

const STAGE_BADGES: Record<string, { tone: 'lock' | 'neutral' | 'live'; label: string }> = {
  elementary: { tone: 'lock', label: '謹慎控管推薦' },
  junior: { tone: 'neutral', label: '穩健開放推薦' },
  high: { tone: 'live', label: '開放探究推薦' },
};

const STAGE_DESCRIPTIONS: Record<string, string> = {
  elementary:
    '關閉「學生發起同班小組討論」「自主學習計畫」「同儕互評」「學習自我評測」，維持教師主導討論。',
  junior: '開啟學習歷程與同儕互評，維持「學生發起同班小組討論」關閉。',
  high: '開啟「學生發起同班小組討論」「自主學習計畫」「同儕互評」等全部學習模組（商業授權除外）。',
};

/**
 * 學校端學習模組開關（M7.8 R3 視覺規格 §6.2／§6.3）。
 *
 * - 14 鍵開關切換即送出（樂觀更新 + 失敗回滾）。
 * - 學段一鍵預設套用前二次確認。
 */
export function ModuleFlagsPanel() {
  const toast = useToast();
  const token = getToken();
  const [flags, setFlags] = useState<ModuleFlags | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [pendingStage, setPendingStage] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');

  useEffect(() => {
    if (!token) return;
    setState('loading');
    void apiClient
      .getAdminModuleFlags(token)
      .then((response) => {
        setFlags(toModuleFlags(response.defaultModuleFlags));
        setState('ready');
      })
      .catch((cause) => {
        setError(getErrorMessage(cause));
        setState('error');
      });
  }, [token]);

  const changedCount = useMemo(() => {
    if (!flags || !pendingStage) return 0;
    const preset = MODULE_FLAG_STAGE_PRESETS[pendingStage as keyof typeof MODULE_FLAG_STAGE_PRESETS];
    if (!preset) return 0;
    return MODULE_FLAG_KEYS.filter((key) => preset[key] !== flags[key]).length;
  }, [flags, pendingStage]);

  async function toggle(flagKey: ModuleFlagKey, next: boolean) {
    if (!flags || !token) return;
    const previous = flags;
    const optimistic = { ...flags, [flagKey]: next };
    setFlags(optimistic);
    setLiveMessage(`${labelOf(flagKey)}已${next ? '開啟' : '關閉'}`);
    try {
      const response = await apiClient.updateAdminModuleFlags(
        {
          defaultModuleFlags: toApiModuleFlags({ [flagKey]: next }) as UpdateOrgModuleFlagsInput['defaultModuleFlags'],
        },
        token,
      );
      const server = toModuleFlags(response.defaultModuleFlags);
      setFlags((current) => ({ ...(current ?? optimistic), ...server }));
    } catch (cause) {
      setFlags(previous);
      toast.show({ title: '設定失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  async function applyStage() {
    if (!pendingStage || !token || !flags) return;
    const preset = MODULE_FLAG_STAGE_PRESETS[pendingStage as keyof typeof MODULE_FLAG_STAGE_PRESETS];
    if (!preset) return;
    const previous = flags;
    setFlags(preset);
    setPendingStage(null);
    try {
      const response = await apiClient.updateAdminModuleFlags(
        {
          defaultModuleFlags: toApiModuleFlags(preset) as UpdateOrgModuleFlagsInput['defaultModuleFlags'],
        },
        token,
      );
      setFlags(toModuleFlags(response.defaultModuleFlags));
      toast.show({ title: '已套用學段預設', variant: 'success' });
    } catch (cause) {
      setFlags(previous);
      toast.show({ title: '套用失敗', description: getErrorMessage(cause), variant: 'error' });
    }
  }

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
        {MODULE_FLAG_STAGES.map((stage) => {
          const badge = STAGE_BADGES[stage.key] ?? STAGE_BADGES.elementary!;
          return (
            <Card key={stage.key} className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-h2 font-bold text-text-primary">{stage.label}</h3>
                <StatusPill tone={badge.tone}>{badge.label}</StatusPill>
              </div>
              <p className="text-body text-text-secondary">{STAGE_DESCRIPTIONS[stage.key]}</p>
              <AppButton
                variant={stage.key === 'high' ? 'primary' : 'secondary'}
                onClick={() => setPendingStage(stage.key)}
              >
                一鍵套用{stage.label}預設
              </AppButton>
            </Card>
          );
        })}
      </section>

      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>

      {state === 'loading' ? <Skeleton rows={6} label="載入模組開關" /> : null}
      {state === 'error' ? (
        <ErrorState title="無法載入學習模組開關" message={error ?? ''} />
      ) : null}

      {state === 'ready' && flags ? (
        <section className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(320px,1fr))]">
          {MODULE_FLAG_KEYS.map((flagKey) => (
            <FlagSwitchRow
              key={flagKey}
              flagKey={flagKey}
              checked={Boolean(flags[flagKey])}
              source="inherit"
              hideInheritLabel
              onToggle={(key, next) => void toggle(key, next)}
            />
          ))}
        </section>
      ) : null}

      <Modal
        open={Boolean(pendingStage)}
        onClose={() => setPendingStage(null)}
        title="套用學段預設"
        description="套用後會覆寫全校的 14 個模組設定。"
        footer={
          <>
            <AppButton variant="primary" onClick={() => void applyStage()}>
              確認套用
            </AppButton>
            <AppButton variant="ghost" onClick={() => setPendingStage(null)}>
              取消
            </AppButton>
          </>
        }
      >
        <p className="text-body text-text-secondary">將覆寫 {changedCount} 個模組設定。</p>
      </Modal>
    </div>
  );
}

function labelOf(flagKey: ModuleFlagKey): string {
  const labels: Record<string, string> = {
    learningCommunity: '學習交流社群',
    studentGroupStart: '學生發起同班小組討論',
    remoteVideo: '線上教室',
    recordingMakeup: '課後回放與缺席補課',
    fieldCapture: '外景採集與離線同步',
    contentMarket: '教案市集與分享授權',
    studentOpenResources: '學生公開學習資源探索',
    aiTutor: 'AI 學習推薦與課中引導',
    portfolioDraft: '學習檔案草稿與匯出',
    parentDigest: '家長學習報告',
    selfAssessmentErrorlog: '學習自我評測與個人錯題本',
    selfDirectedPlan: '自主學習計畫追蹤',
    peerReview: '同儕互評',
    hubCommerce: '內容市集商業授權',
  };
  return labels[flagKey] ?? flagKey;
}
