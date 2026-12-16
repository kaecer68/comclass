import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

export interface StudentSwitchOption {
  studentId: string;
  label: string;
}

export interface StudentSwitchBarProps {
  options: StudentSwitchOption[];
  currentStudentId: string | null;
  onSelect: (studentId: string) => void;
  currentLabel: string;
}

/**
 * 批改學生切換列：左覽、右評、上篩選。
 * 切換後焦點留在切換列，並以 aria-live 宣告目前批改對象。
 */
export function StudentSwitchBar({
  options,
  currentStudentId,
  onSelect,
  currentLabel,
}: StudentSwitchBarProps) {
  const index = options.findIndex((option) => option.studentId === currentStudentId);
  const atStart = index <= 0;
  const atEnd = index < 0 || index >= options.length - 1;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <AppButton
          variant="outline"
          icon={<AppIcon icon={ChevronLeft} />}
          onClick={() => {
            if (index > 0) onSelect(options[index - 1]!.studentId);
          }}
          disabled={atStart}
          aria-label="上一位"
        >
          上一位
        </AppButton>
        <select
          aria-label="選擇批改學生"
          value={currentStudentId ?? ''}
          onChange={(event) => onSelect(event.target.value)}
          className="min-h-12 min-w-0 max-w-full rounded-control border border-border-control bg-surface-elevated px-3 text-title text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary"
        >
          {options.map((option) => (
            <option key={option.studentId} value={option.studentId}>
              {option.label}
            </option>
          ))}
        </select>
        <AppButton
          variant="outline"
          icon={<AppIcon icon={ChevronRight} />}
          onClick={() => {
            if (!atEnd) onSelect(options[index + 1]!.studentId);
          }}
          disabled={atEnd}
          aria-label="下一位"
        >
          下一位
        </AppButton>
      </div>
      <p className="min-w-0 text-meta text-text-secondary">
        左覽、右評、上篩選：批改完點「儲存草稿並看下一位」不必跳頁
      </p>
      <p className="sr-only" aria-live="polite">
        目前批改：{currentLabel}
      </p>
    </div>
  );
}
