import { RoleShell } from '../../components/RoleShell.js';
import { SchedulePageView } from '../../components/schedule/SchedulePageView.js';

/** 學校行政：全校視覺化週課表 */
export function SchoolSchedulesPage() {
  return (
    <RoleShell>
      <SchedulePageView role="school" />
    </RoleShell>
  );
}
