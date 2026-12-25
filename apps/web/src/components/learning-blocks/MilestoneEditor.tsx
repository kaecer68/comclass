import { Plus, Trash2 } from 'lucide-react';
import type { SelfDirectedMilestone } from '@comclass/contracts';
import { AppIcon } from '../AppIcon.js';
import { AppButton } from '../ui/AppButton.js';

const MAX_MILESTONES = 12;
const STAGE_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

const INPUT_CLASS =
  'min-h-12 w-full min-w-0 rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary';

/** 階段進度編輯器（新增計畫書、期中微調、AI 拆解共用）。 */
export function MilestoneEditor({
  value,
  onChange,
  idPrefix = 'milestone',
  disabled = false,
}: {
  value: SelfDirectedMilestone[];
  onChange: (next: SelfDirectedMilestone[]) => void;
  idPrefix?: string;
  disabled?: boolean;
}) {
  function update(index: number, patch: Partial<SelfDirectedMilestone>) {
    onChange(value.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  return (
    <div className="grid min-w-0 gap-3">
      {value.map((milestone, index) => {
        const numeral = STAGE_NUMERALS[index] ?? String(index + 1);
        return (
          <fieldset
            key={index}
            className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3"
          >
            <legend className="text-title font-bold text-text-primary">階段{numeral}</legend>
            <div className="grid min-w-0 gap-2 min-[900px]:grid-cols-[8rem_minmax(0,1fr)_6rem]">
              <label className="grid min-w-0 gap-1 text-meta font-semibold text-text-secondary">
                週次區間
                <input
                  className={INPUT_CLASS}
                  value={milestone.weeks ?? ''}
                  disabled={disabled}
                  aria-label={`階段${numeral} 週次區間`}
                  placeholder="例：第 1–3 週"
                  onChange={(event) => update(index, { weeks: event.target.value })}
                />
              </label>
              <label className="grid min-w-0 gap-1 text-meta font-semibold text-text-secondary">
                目標
                <input
                  className={INPUT_CLASS}
                  value={milestone.title}
                  disabled={disabled}
                  aria-label={`階段${numeral} 目標`}
                  aria-required="true"
                  onChange={(event) => update(index, { title: event.target.value })}
                />
              </label>
              <label className="grid min-w-0 gap-1 text-meta font-semibold text-text-secondary">
                預計時數
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={200}
                  step={0.5}
                  className={INPUT_CLASS}
                  value={milestone.hours ?? ''}
                  disabled={disabled}
                  aria-label={`階段${numeral} 預計時數`}
                  onChange={(event) => {
                    const raw = event.target.value;
                    update(index, {
                      hours: raw === '' ? undefined : Number(raw),
                    });
                  }}
                />
              </label>
            </div>
            <label className="grid min-w-0 gap-1 text-meta font-semibold text-text-secondary">
              說明
              <textarea
                rows={2}
                className={INPUT_CLASS}
                value={milestone.description ?? ''}
                disabled={disabled}
                aria-label={`階段${numeral} 說明`}
                onChange={(event) => update(index, { description: event.target.value })}
              />
            </label>
            <div className="flex min-w-0 flex-wrap justify-end">
              <AppButton
                variant="ghost"
                iconOnly
                aria-label={`移除階段${numeral}`}
                disabled={disabled || value.length <= 1}
                onClick={() => onChange(value.filter((_, i) => i !== index))}
                icon={<AppIcon icon={Trash2} />}
              />
            </div>
          </fieldset>
        );
      })}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <AppButton
          variant="outline"
          icon={<AppIcon icon={Plus} />}
          disabled={disabled || value.length >= MAX_MILESTONES}
          aria-describedby={`${idPrefix}-milestone-limit`}
          onClick={() =>
            onChange([...value, { title: '', weeks: '', description: '' }])
          }
        >
          ＋ 新增階段
        </AppButton>
        <span id={`${idPrefix}-milestone-limit`} className="text-meta text-text-secondary">
          最多 12 個階段
        </span>
      </div>
    </div>
  );
}
