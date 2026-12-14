import { RoleShell } from '../../components/RoleShell.js';
import { PageTitleCard } from '../../components/ui/Card.js';

export function StudentPortfolioPage() {
  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="student"
          badge="學生專屬空間"
          title="個人學習歷程"
          description="課堂作答與反思紀錄會在此彙整。"
        />
      </div>
    </RoleShell>
  );
}
