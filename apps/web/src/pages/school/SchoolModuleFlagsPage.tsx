import { RoleShell } from '../../components/RoleShell.js';
import { PageTitleCard } from '../../components/ui/Card.js';
import { ModuleFlagsPanel } from '../../components/module-flags/ModuleFlagsPanel.js';

/** 學校行政：學習模組開關（兩層治理的上層） */
export function SchoolModuleFlagsPage() {
  return (
    <RoleShell>
      <div className="grid gap-4">
        <PageTitleCard
          role="school"
          badge="學校行政"
          title="學習模組開關"
          description="設定全校預設的 14 個學習模組，並可依學段一鍵套用。"
        />
        <ModuleFlagsPanel />
      </div>
    </RoleShell>
  );
}
