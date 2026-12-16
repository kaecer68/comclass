export interface GradeChangeEntry {
  studentName: string;
  beforeScore: number | null;
  afterScore: number;
  reason: string;
  changedAt: string;
  actorName?: string;
}

/** 成績修改紀錄（不得出現「稽核」字眼）。 */
export function GradeChangeLog({ entries }: { entries: GradeChangeEntry[] }) {
  if (entries.length === 0) {
    return (
      <section className="grid min-w-0 gap-2" aria-label="成績修改紀錄">
        <h3 className="text-title font-bold text-text-primary">成績修改紀錄</h3>
        <p className="text-body text-text-secondary">目前沒有分數修改紀錄。</p>
      </section>
    );
  }
  return (
    <section className="grid min-w-0 gap-2" aria-label="成績修改紀錄">
      <h3 className="text-title font-bold text-text-primary">成績修改紀錄</h3>
      <ul className="grid min-w-0 gap-2">
        {entries.map((entry, index) => (
          <li
            key={`${entry.studentName}-${entry.changedAt}-${index}`}
            className="min-w-0 rounded-tile bg-surface-panel px-3 py-2"
          >
            <p className="min-w-0 break-words text-body text-text-primary">
              {entry.studentName}：{entry.beforeScore ?? '未評分'} → {entry.afterScore}（{entry.reason}）
            </p>
            <p className="text-meta text-text-secondary">
              {entry.changedAt}
              {entry.actorName ? `・修改者：${entry.actorName}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
