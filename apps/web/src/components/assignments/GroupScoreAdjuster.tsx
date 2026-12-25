import { Minus, Plus } from 'lucide-react';
import { AppButton } from '../ui/AppButton.js';
import { AppIcon } from '../AppIcon.js';

export interface GroupMember {
  studentId: string;
  studentName: string;
  groupId: string;
  groupName: string;
}

export interface GroupScoreAdjusterProps {
  groupName: string;
  members: GroupMember[];
  baseScore: number;
  maxScore: number;
  adjustments: Record<string, number>;
  onAdjustmentChange: (studentId: string, delta: number) => void;
  onApplyToGroup: () => void;
}

/**
 * 分組套用與組員個別微調（±1）。
 * 容器使用 bg-surface-panel（角色色只給角色識別）。
 */
export function GroupScoreAdjuster({
  groupName,
  members,
  baseScore,
  maxScore,
  adjustments,
  onAdjustmentChange,
  onApplyToGroup,
}: GroupScoreAdjusterProps) {
  return (
    <div className="grid min-w-0 gap-3 rounded-tile border border-border-subtle bg-surface-panel p-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words text-title font-bold text-text-primary">
          分組套用：{groupName}（{members.map((member) => member.studentName).join('、')}）
        </p>
        <AppButton variant="secondary" onClick={onApplyToGroup}>
          批改分數套用全組
        </AppButton>
      </div>
      <ul className="grid min-w-0 gap-2">
        {members.map((member) => {
          const adjustment = adjustments[member.studentId] ?? 0;
          const finalScore = Math.max(0, Math.min(maxScore, baseScore + adjustment));
          const atMax = finalScore >= maxScore;
          const atMin = finalScore <= 0;
          return (
            <li
              key={member.studentId}
              className="flex min-w-0 flex-wrap items-center justify-between gap-3"
            >
              <span className="min-w-0 break-words text-body text-text-primary">
                {member.studentName}
              </span>
              <span className="text-meta tabular-nums text-text-secondary">
                基礎分數 {baseScore}
              </span>
              <span className="flex items-center gap-2">
                <AppButton
                  variant="outline"
                  iconOnly
                  icon={<AppIcon icon={Minus} />}
                  aria-label={`減少 1 分：${member.studentName}`}
                  disabled={atMin}
                  aria-describedby={atMin ? `adjust-min-${member.studentId}` : undefined}
                  onClick={() => onAdjustmentChange(member.studentId, -1)}
                />
                <AppButton
                  variant="outline"
                  iconOnly
                  icon={<AppIcon icon={Plus} />}
                  aria-label={`增加 1 分：${member.studentName}`}
                  disabled={atMax}
                  aria-describedby={atMax ? `adjust-max-${member.studentId}` : undefined}
                  onClick={() => onAdjustmentChange(member.studentId, 1)}
                />
                <span className="text-body tabular-nums text-text-primary">
                  {adjustment > 0 ? `+${adjustment}` : adjustment}
                </span>
                <span className="text-body tabular-nums text-text-primary">最終 {finalScore}</span>
              </span>
              {atMin ? (
                <span id={`adjust-min-${member.studentId}`} className="sr-only">
                  已達 0 分
                </span>
              ) : null}
              {atMax ? (
                <span id={`adjust-max-${member.studentId}`} className="sr-only">
                  已達最高分
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
