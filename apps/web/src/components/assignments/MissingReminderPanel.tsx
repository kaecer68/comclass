import { BellRing } from 'lucide-react';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';
import { StatusPill } from '../ui/Chip.js';

export interface MissingStudent {
  studentId: string;
  studentName: string;
}

export interface MissingReminderPanelProps {
  missing: MissingStudent[];
  lastSentAt: string | null;
  cooldownRemainingSeconds: number;
  sending: boolean;
  onRemind: () => void;
}

/**
 * 缺交名單與一鍵催繳。
 * - 催繳不是錯誤，不得使用 danger 紅色。
 * - 冷卻期間按鈕 disabled 並說明剩餘時間。
 */
export function MissingReminderPanel({
  missing,
  lastSentAt,
  cooldownRemainingSeconds,
  sending,
  onRemind,
}: MissingReminderPanelProps) {
  const cooling = cooldownRemainingSeconds > 0;
  const lastSentLabel = lastSentAt
    ? new Intl.DateTimeFormat('zh-TW', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(
        new Date(lastSentAt),
      )
    : null;
  return (
    <section className="grid min-w-0 gap-3" aria-label="未繳交名單">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-h2 font-bold text-text-primary">未繳交名單（缺交 {missing.length} 人）</p>
          <p className="text-body text-text-secondary">
            可一次發送課堂與交流群提醒給所有尚未繳交的同學。
          </p>
        </div>
        <AppButton
          variant="outline"
          icon={<AppIcon icon={BellRing} />}
          loading={sending}
          disabled={cooling || missing.length === 0}
          aria-describedby={cooling ? 'reminder-cooldown' : undefined}
          onClick={onRemind}
        >
          {cooling ? '已發送催繳提醒 ✓' : `一鍵發送催繳提醒（${missing.length} 人）`}
        </AppButton>
      </div>

      {cooling ? (
        <p id="reminder-cooldown" className="text-meta text-text-secondary">
          冷卻中，約 {Math.ceil(cooldownRemainingSeconds / 60)} 分鐘後可再次發送。
        </p>
      ) : null}
      {lastSentLabel ? (
        <p className="text-meta text-text-secondary">已於 {lastSentLabel} 催繳</p>
      ) : null}

      <ul className="grid min-w-0 gap-2">
        {missing.map((student) => (
          <li
            key={student.studentId}
            className="flex min-h-16 min-w-0 flex-wrap items-center justify-between gap-3 rounded-tile px-4 py-3"
          >
            <span className="min-w-0 break-words text-title font-bold text-text-primary">
              {student.studentName}
            </span>
            <StatusPill tone="warn">尚未繳交</StatusPill>
          </li>
        ))}
      </ul>
    </section>
  );
}
