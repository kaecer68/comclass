import type { PaletteKey } from '../../lib/palette.js';
import { PALETTE_CLASSES, PALETTE_KEYS, PALETTE_LABELS } from '../../lib/palette.js';
import { cx } from './cx.js';

/**
 * 個人 6 色票選擇器（M7.8 R3＋M8.2 共用）。
 *
 * - 每個選項附色名文字：顏色不是唯一訊息載體。
 * - 熱區 >= 48px；選中態加粗邊框 + 陰影。
 */
export function PalettePicker({
  value,
  onChange,
  label,
}: {
  value: PaletteKey;
  onChange: (key: PaletteKey) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {PALETTE_KEYS.map((key) => {
        const selected = key === value;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${PALETTE_LABELS[key]}色票`}
            onClick={() => onChange(key)}
            className={cx(
              'inline-flex min-h-12 items-center gap-2 rounded-control border px-3 text-body font-semibold',
              PALETTE_CLASSES[key],
              selected ? 'border-2 shadow-card' : 'border',
              'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
            )}
          >
            <span
              className="h-3 w-3 shrink-0 rounded-full bg-current"
              aria-hidden="true"
            />
            {PALETTE_LABELS[key]}
          </button>
        );
      })}
    </div>
  );
}
