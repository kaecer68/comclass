import { GlassPanel } from '@comclass/ui';
import { RoleShell } from '../../components/RoleShell.js';

export function ParentReportsPage() {
  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">家長工作台</p>
          <h1 className="mt-1 text-3xl font-bold">學習報告</h1>
          <p className="mt-2 text-text-secondary">教師核准的報告會在此顯示；未核准草稿不會提前露出。</p>
        </GlassPanel>
      </div>
    </RoleShell>
  );
}
