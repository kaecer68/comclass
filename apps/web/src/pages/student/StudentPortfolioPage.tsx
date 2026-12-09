import { GlassPanel } from '@comclass/ui';
import { RoleShell } from '../../components/RoleShell.js';

export function StudentPortfolioPage() {
  return (
    <RoleShell>
      <div className="grid gap-4">
        <GlassPanel className="rounded-3xl p-6">
          <p className="text-sm font-bold text-accent-primary">學生工作台</p>
          <h1 className="mt-1 text-3xl font-bold">個人學習歷程</h1>
          <p className="mt-2 text-text-secondary">課堂作答與反思紀錄會在此彙整。</p>
        </GlassPanel>
      </div>
    </RoleShell>
  );
}
