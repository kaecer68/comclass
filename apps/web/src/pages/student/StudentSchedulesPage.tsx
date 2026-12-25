import { RoleShell } from '../../components/RoleShell.js';
import { SchedulePageView } from '../../components/schedule/SchedulePageView.js';

/** 學生：自己修課班級的課表（只能設定個人顏色與備忘） */
export function StudentSchedulesPage() {
  return (
    <RoleShell>
      <SchedulePageView role="student" />
    </RoleShell>
  );
}
