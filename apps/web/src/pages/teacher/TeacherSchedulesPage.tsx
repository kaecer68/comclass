import { RoleShell } from '../../components/RoleShell.js';
import { SchedulePageView } from '../../components/schedule/SchedulePageView.js';

/** 教師：自己任教的課程課表 */
export function TeacherSchedulesPage() {
  return (
    <RoleShell>
      <SchedulePageView role="teacher" />
    </RoleShell>
  );
}
