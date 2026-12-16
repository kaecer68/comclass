import { useState } from 'react';
import type { SelfDirectedPlanRevision, SelfDirectedPlanSnapshot } from '@comclass/contracts';
import { formatDateTime } from '../../lib/assignment-labels.js';
import { AppButton } from '../ui/AppButton.js';
import { StatusPill } from '../ui/Chip.js';

const REVISION_TYPE_LABELS: Record<string, { label: string; tone: 'neutral' | 'live' }> = {
  student_revision: { label: '學生調整', tone: 'neutral' },
  teacher_feedback: { label: '老師回饋', tone: 'neutral' },
  approval: { label: '已核准', tone: 'live' },
};

function SnapshotBlock({ label, snapshot }: { label: string; snapshot: SelfDirectedPlanSnapshot | null }) {
  return (
    <div className="grid min-w-0 gap-1 rounded-tile bg-surface-elevated p-3">
      <p className="text-meta font-semibold text-text-secondary">{label}</p>
      {snapshot ? (
        <>
          <p className="break-words text-body font-semibold text-text-primary">{snapshot.title}</p>
          <p className="text-meta tabular-nums text-text-secondary">
            目標 {snapshot.targetHours} 小時
          </p>
          <ul className="grid min-w-0 gap-1 text-body text-text-secondary">
            {snapshot.milestones.map((item, index) => (
              <li key={`${item.title}-${index}`} className="break-words">
                {item.weeks ? `${item.weeks}：` : ''}
                {item.title}
                {typeof item.hours === 'number' ? `（${item.hours} 小時）` : ''}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-body text-text-secondary">（無對照資料）</p>
      )}
    </div>
  );
}

/** 期中計畫微調歷史（保留歷次對照）。 */
export function RevisionHistory({ revisions }: { revisions: SelfDirectedPlanRevision[] }) {
  const [expanded, setExpanded] = useState(false);
  if (revisions.length === 0) return null;
  const ordered = [...revisions].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const visible = expanded ? ordered : ordered.slice(0, 1);
  return (
    <section className="grid min-w-0 gap-3 border-t border-border-subtle pt-3">
      <h3 className="text-title font-bold text-text-primary">
        期中計畫微調紀錄（保留歷次對照）
      </h3>
      <ul id="revision-history-list" className="grid min-w-0 gap-3">
        {visible.map((revision) => {
          const meta = REVISION_TYPE_LABELS[revision.revisionType] ?? {
            label: '調整紀錄',
            tone: 'neutral' as const,
          };
          return (
            <li
              key={revision.id}
              className="grid min-w-0 gap-2 rounded-tile border border-border-subtle bg-surface-panel p-3"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-meta tabular-nums text-text-secondary">
                  {formatDateTime(revision.createdAt)}
                </span>
                <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
              </div>
              <p className="break-words text-body text-text-primary">{revision.reason}</p>
              {revision.revisionType === 'student_revision' ? (
                <div className="grid min-w-0 gap-2 md:grid-cols-2">
                  <SnapshotBlock label="調整前" snapshot={revision.snapshotBefore} />
                  <SnapshotBlock label="調整後" snapshot={revision.snapshotAfter} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {ordered.length > 1 ? (
        <div className="flex min-w-0 flex-wrap">
          <AppButton
            variant="ghost"
            aria-expanded={expanded}
            aria-controls="revision-history-list"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? '收合微調紀錄' : `查看全部微調紀錄（共 ${ordered.length} 筆）`}
          </AppButton>
        </div>
      ) : null}
    </section>
  );
}
