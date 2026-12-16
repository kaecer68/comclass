import { Link } from 'react-router-dom';
import type { StudentAssignmentListItem } from '@comclass/contracts';
import { StatusPill } from '../ui/Chip.js';
import type { StatusTone } from '../ui/Chip.js';
import { formatDueAt } from '../../lib/assignment-labels.js';

/** 同儕互評配對進度（僅在互評開啟且已配對時存在） */
export interface StudentPeerReviewProgress {
  /** 需完成的互評份數 */
  total: number;
  /** 已完成的份數 */
  completed: number;
}

export interface StudentAssignmentCardProps {
  item: StudentAssignmentListItem;
  /** 同儕互評進度；未開啟或尚未配對時為 null */
  peerReview?: StudentPeerReviewProgress | null;
}

/**
 * 學生端任務狀態。
 * - 已繳交 → live；尚未繳交／老師請你訂正 → warn；遲交另以 warn 膠囊標示。
 */
export function studentTaskStatus(item: StudentAssignmentListItem): {
  tone: StatusTone;
  label: string;
} {
  if (item.submissionStatus === 'returned') {
    return { tone: 'warn', label: '老師請你訂正' };
  }
  if (item.submissionStatus === 'submitted') {
    const versionNo = item.latestVersion?.versionNo ?? 1;
    return { tone: 'live', label: `你的任務：已繳交 v${versionNo} ✓` };
  }
  return { tone: 'warn', label: '尚未繳交' };
}

/**
 * 學生端分段狀態膠囊（列表與詳情共用）。
 * 順序固定：任務狀態 → 同儕互評（已配對時）→ 教師進度。
 */
export function StudentStatusPills({
  item,
  peerReview,
}: {
  item: StudentAssignmentListItem;
  peerReview?: StudentPeerReviewProgress | null;
}) {
  const task = studentTaskStatus(item);
  const late = item.submissionStatus === 'submitted' && item.isLate;
  return (
    <div className="flex min-w-0 flex-wrap gap-2">
      <StatusPill tone={task.tone}>{task.label}</StatusPill>
      {late ? <StatusPill tone="warn">遲交</StatusPill> : null}
      {peerReview && peerReview.total > 0 ? (
        peerReview.completed >= peerReview.total ? (
          <StatusPill tone="live">
            同儕互評：{peerReview.completed}/{peerReview.total} 完成 ✓
          </StatusPill>
        ) : (
          <StatusPill tone="neutral">
            同儕互評：待完成 {peerReview.completed}/{peerReview.total}
          </StatusPill>
        )
      ) : null}
      {item.published ? (
        <StatusPill tone="live">老師已發布回饋</StatusPill>
      ) : (
        <StatusPill tone="neutral">教師進度：批改中（發布後會通知）</StatusPill>
      )}
    </div>
  );
}

/**
 * 學生作業卡（整張可點）。
 *
 * - 內容順序固定：單元名 → 標題 → 截止時間 → 分段狀態膠囊。
 * - 不得出現教師端控制項、未發布分數或他人資料。
 */
export function StudentAssignmentCard({ item, peerReview }: StudentAssignmentCardProps) {
  const unitLine = item.unitName?.trim() || item.courseName;
  return (
    <Link
      to={`/student/assignments/${item.distributionId}`}
      className="focus-ring grid min-h-12 min-w-0 gap-2 rounded-card border border-border-subtle bg-surface-elevated p-4 transition-colors hover:bg-surface-panel"
    >
      <p className="min-w-0 truncate text-meta text-text-secondary" title={unitLine}>
        {unitLine}
      </p>
      <p
        className="line-clamp-2 min-w-0 break-words text-title font-bold text-text-primary"
        title={item.title}
      >
        {item.title}
      </p>
      <p className="min-w-0 break-words text-meta text-text-secondary">
        截止：{formatDueAt(item.dueAt)}
      </p>
      <StudentStatusPills item={item} peerReview={peerReview} />
    </Link>
  );
}
