import type { AnnotationPin as AnnotationPinData } from '@comclass/contracts';
import { X } from 'lucide-react';
import { AppIcon } from '../AppIcon.js';

const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

export interface AnnotationPinProps {
  pin: AnnotationPinData;
  /** 目前的旋轉角；標籤文字反向旋轉保持水平可讀 */
  rotationDeg: number;
  /** 唯讀（學生端回饋）時以 span 呈現，不可點、無 tabindex */
  readonly?: boolean;
  /** 標記在清單中的順序（1 起算） */
  index: number;
  onRemove?: (pinId: string) => void;
  onNudge?: (pinId: string, direction: 'left' | 'right' | 'up' | 'down', large?: boolean) => void;
}

/**
 * 手寫照片上的紅圈標記。
 *
 * - 必須置於 .preview-sheet 內部（父層由 SubmissionPreviewCanvas 負責）。
 * - 位置一律使用紙張局部百分比座標（xPct / yPct），旋轉與縮放都不改動。
 * - 按鈕本身維持 48px 熱區，視覺膠囊由內層 .pin-chip 呈現。
 */
export function AnnotationPin({
  pin,
  rotationDeg,
  readonly = false,
  index,
  onRemove,
  onNudge,
}: AnnotationPinProps) {
  const marker = CIRCLED[(index - 1) % CIRCLED.length] ?? '①';
  const position = {
    left: `${pin.xPct}%`,
    top: `${pin.yPct}%`,
    transform: `translate(-50%, -50%) rotate(-${rotationDeg}deg)`,
  };
  const chip = (
    <span
      className="pin-chip inline-flex min-h-8 max-w-[12rem] items-center gap-1 truncate rounded-full border-2 border-surface-elevated bg-accent-warn px-2.5 pr-5 text-meta font-bold text-on-accent"
      title={pin.text}
    >
      {marker} {pin.text}
    </span>
  );

  if (readonly) {
    return (
      <span
        className="annotation-pin absolute z-10 inline-flex min-h-12 min-w-12 items-center justify-center"
        style={position}
        data-pin-id={pin.id}
        data-x-pct={pin.xPct}
        data-y-pct={pin.yPct}
      >
        {chip}
      </span>
    );
  }

  return (
    <span
      className="annotation-pin absolute z-10 inline-flex min-h-12 min-w-12 items-center justify-center"
      style={position}
      data-pin-id={pin.id}
      data-x-pct={pin.xPct}
      data-y-pct={pin.yPct}
    >
      <button
        type="button"
        className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-full focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        aria-label={`標記 ${marker}：${pin.text}`}
        onKeyDown={(event) => {
          if ((event.key === 'Delete' || event.key === 'Backspace') && onRemove) {
            event.preventDefault();
            onRemove(pin.id);
            return;
          }
          if (!onNudge) return;
          const direction =
            event.key === 'ArrowLeft'
              ? 'left'
              : event.key === 'ArrowRight'
                ? 'right'
                : event.key === 'ArrowUp'
                  ? 'up'
                  : event.key === 'ArrowDown'
                    ? 'down'
                    : null;
          if (!direction) return;
          event.preventDefault();
          onNudge(pin.id, direction);
        }}
      >
        {chip}
      </button>
      {onRemove ? (
        <button
          type="button"
          className="absolute -right-3 -top-3 inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border-2 border-surface-elevated bg-surface-elevated text-text-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
          aria-label={`移除標記 ${marker}`}
          onClick={() => onRemove(pin.id)}
        >
          <AppIcon icon={X} className="h-4 w-4" />
        </button>
      ) : null}
    </span>
  );
}
