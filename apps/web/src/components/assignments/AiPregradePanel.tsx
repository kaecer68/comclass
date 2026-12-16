import { Sparkles } from 'lucide-react';
import type { AiPregradeDraft, RubricCriterion, RubricLevelKey } from '@comclass/contracts';
import { LEVEL_LABELS } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

export interface AiPregradePanelProps {
  criteria?: RubricCriterion[];
  draft: AiPregradeDraft | null;
  loading: boolean;
  fallbackMessage: string | null;
  onRequest: () => void;
  onAdopt: () => void;
}

/**
 * AI 初評參考框（僅教師端）。
 * - 一律附「僅供老師參考，確認後才計分」。
 * - 產出的建議不寫入正式評分，教師按「採用建議」才套用。
 */
export function AiPregradePanel({
  criteria = [],
  draft,
  loading,
  fallbackMessage,
  onRequest,
  onAdopt,
}: AiPregradePanelProps) {
  return (
    <div className="grid min-w-0 gap-2 rounded-tile border border-dashed border-border-control bg-surface-panel p-3">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <AppIcon icon={Sparkles} className="mt-0.5 h-5 w-5 shrink-0 text-text-secondary" />
          <div className="min-w-0">
            <p className="text-title font-bold text-text-primary">AI 初評與評語協作</p>
            <p className="text-meta text-text-secondary">僅供老師參考，確認後才計分</p>
          </div>
        </div>
        <AppButton variant="outline" loading={loading} onClick={onRequest}>
          AI 依規準產出初評草稿
        </AppButton>
      </div>

      {fallbackMessage ? (
        <p role="status" className="break-words text-body text-text-secondary">
          {fallbackMessage}
        </p>
      ) : null}

      {draft ? (
        <div className="grid min-w-0 gap-2 rounded-tile border border-dashed border-border-control bg-surface-elevated p-3">
          <p className="text-meta font-semibold text-text-primary">AI 建議等第</p>
          <ul className="grid min-w-0 gap-1">
            {Object.entries(draft.suggestedSelections).map(([criterionId, selection]) => (
              <li key={criterionId} className="text-body text-text-primary">
                {criteria.find((criterion) => criterion.id === criterionId)?.title ?? '向度'}：
                {LEVEL_LABELS[selection.levelKey as RubricLevelKey]}
              </li>
            ))}
          </ul>
          {draft.suggestedComment ? (
            <p className="break-words text-body text-text-primary">{draft.suggestedComment}</p>
          ) : null}
          <div>
            <AppButton variant="secondary" onClick={onAdopt}>
              採用建議
            </AppButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
