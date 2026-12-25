import type { RubricLevel, RubricLevelKey } from '@comclass/contracts';
import { LEVEL_CLASSES, LEVEL_LABELS, LEVEL_ORDER } from '../../lib/assignment-labels.js';
import { StatusPill } from '../ui/Chip.js';
import { cx } from '../ui/cx.js';

/** 唯讀等第指示（成績冊、學生端回饋、家長端）：色點＋文字，不填色 */
export function LevelIndicator({
  levelKey,
  className,
}: {
  levelKey: RubricLevelKey;
  className?: string;
}) {
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <span
        className={cx('h-2 w-2 shrink-0 rounded-full', LEVEL_CLASSES[levelKey].dot)}
        aria-hidden="true"
      />
      <span className="text-body font-semibold text-text-primary">{LEVEL_LABELS[levelKey]}</span>
    </span>
  );
}

export interface RubricLevelButtonsProps {
  /** 向度名稱（同時作為群組 aria-label） */
  criterionTitle: string;
  levels: RubricLevel[];
  selectedKey: RubricLevelKey | null;
  onSelect: (level: RubricLevel) => void;
  /** AI 建議等第（僅教師端參考框使用） */
  suggestedKey?: RubricLevelKey | null;
  /** 採用 AI 建議 */
  onAdoptSuggestion?: () => void;
  disabled?: boolean;
}

/**
 * 4 級制等第按鈕群。
 *
 * - 固定順序：優良 → 精熟 → 基礎 → 待加強。
 * - 選中狀態同時以填色、2px 框線與 aria-pressed 呈現（色彩不是唯一線索）。
 * - 1180px 以上 4 欄，390px 為 2×2。
 */
export function RubricLevelButtons({
  criterionTitle,
  levels,
  selectedKey,
  onSelect,
  suggestedKey,
  onAdoptSuggestion,
  disabled = false,
}: RubricLevelButtonsProps) {
  const ordered = LEVEL_ORDER.map((key) => levels.find((level) => level.key === key)).filter(
    (level): level is RubricLevel => Boolean(level),
  );
  const selected = ordered.find((level) => level.key === selectedKey) ?? null;

  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <p className="min-w-0 break-words text-title font-bold text-text-primary">{criterionTitle}</p>
        {suggestedKey ? (
          <StatusPill tone="neutral">AI 建議等第</StatusPill>
        ) : null}
      </div>

      <div
        role="group"
        aria-label={criterionTitle}
        className="grid min-w-0 grid-cols-2 gap-1.5 min-[900px]:grid-cols-4"
      >
        {ordered.map((level) => {
          const active = level.key === selectedKey;
          const tone = LEVEL_CLASSES[level.key];
          return (
            <button
              key={level.key}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => onSelect(level)}
              className={cx(
                'inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-control px-3 text-body font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50',
                active
                  ? cx(tone.solid, tone.border, 'border-2 text-on-accent')
                  : 'border border-border-control bg-surface-elevated text-text-primary',
              )}
            >
              {!active ? (
                <span className={cx('h-2 w-2 shrink-0 rounded-full', tone.dot)} aria-hidden="true" />
              ) : null}
              <span className="truncate">{level.label || LEVEL_LABELS[level.key]}</span>
            </button>
          );
        })}
      </div>

      {selected ? (
        <div
          className={cx(
            'level-desc min-w-0 rounded-control border-l-4 bg-surface-elevated p-3 text-body text-text-primary',
            LEVEL_CLASSES[selected.key].border,
          )}
        >
          <strong className="font-bold">
            {selected.label || LEVEL_LABELS[selected.key]}表現：
          </strong>
          <span className="break-words">{selected.description}</span>
        </div>
      ) : null}

      {suggestedKey && onAdoptSuggestion ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-meta text-text-secondary">
            AI 建議：{LEVEL_LABELS[suggestedKey]}
          </span>
          <button
            type="button"
            onClick={onAdoptSuggestion}
            className="inline-flex min-h-12 min-w-12 items-center rounded-control border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          >
            採用建議
          </button>
        </div>
      ) : null}
    </div>
  );
}
