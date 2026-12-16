import { CheckCircle2, PartyPopper, Send } from 'lucide-react';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

export interface ZeroPendingCardProps {
  onPublish: () => void;
  onViewAll: () => void;
  publishDisabled?: boolean;
}

/**
 * 待批改歸零引導卡。
 * 這是完成狀態，不是錯誤：不得使用 role="alert"，也不得使用 emoji 當圖示。
 */
export function ZeroPendingCard({ onPublish, onViewAll, publishDisabled = false }: ZeroPendingCardProps) {
  return (
    <div className="grid min-w-0 place-items-center gap-3 rounded-card border border-border-subtle bg-surface-elevated p-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center text-text-secondary">
        <AppIcon icon={PartyPopper} className="h-12 w-12" />
      </span>
      <p className="text-h2 font-bold text-text-primary">本次作業已全數批改完成</p>
      <p className="max-w-content break-words text-body text-text-secondary">
        所有待批改作業皆已處理完畢，可點擊下方按鈕統一發布，讓學生與家長同步收到回饋。
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <AppButton
          variant="primary"
          icon={<AppIcon icon={Send} />}
          onClick={onPublish}
          disabled={publishDisabled}
        >
          統一發布已批改成績
        </AppButton>
        <AppButton variant="secondary" icon={<AppIcon icon={CheckCircle2} />} onClick={onViewAll}>
          查看全部學生
        </AppButton>
      </div>
    </div>
  );
}
