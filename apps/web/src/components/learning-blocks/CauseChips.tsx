import type { ErrorCause } from '@comclass/contracts';
import { cx } from '../ui/cx.js';

/** 錯因晶片：篩選用單選、收錄用多選（學生角色色，選中另有框線與字重）。 */
export function CauseChips({
  causes,
  selected,
  onToggle,
  ariaLabel,
  maxSelected,
}: {
  causes: readonly ErrorCause[];
  selected: readonly ErrorCause[];
  onToggle: (cause: ErrorCause) => void;
  ariaLabel: string;
  maxSelected?: number;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className="flex min-w-0 flex-wrap gap-2">
      {causes.map((cause) => {
        const active = selected.includes(cause);
        const blocked = !active && typeof maxSelected === 'number' && selected.length >= maxSelected;
        return (
          <button
            key={cause}
            type="button"
            aria-pressed={active}
            disabled={blocked}
            onClick={() => onToggle(cause)}
            className={cx(
              'inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-border-control px-4 text-body font-semibold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary disabled:cursor-not-allowed disabled:opacity-50',
              active && 'border-role-student bg-surface-elevated font-bold text-role-student-strong',
            )}
          >
            {cause}
          </button>
        );
      })}
    </div>
  );
}
