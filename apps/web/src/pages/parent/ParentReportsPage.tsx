import { RoleShell } from '../../components/RoleShell.js';
import { PageTitleCard } from '../../components/ui/Card.js';

export function ParentReportsPage() {
  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="parent"
          badge="家長關懷端"
          title="學習報告"
          description="教師核准的報告會在此顯示；未核准草稿不會提前露出。"
        />
      </div>
    </RoleShell>
  );
}
