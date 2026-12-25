import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage.js';
import { LandingPage } from './pages/LandingPage.js';
import { RoleGuard } from './components/RoleGuard.js';
import { ModuleFlagsProvider } from './components/ui/ModuleGate.js';
import { SystemCapabilitiesProvider } from './components/ui/SystemCapabilitiesGate.js';
import { SupportWidgetGuard } from './components/shell/SupportWidgetGuard.js';

// 首頁與登入維持 eager 載入以保住冷啟動 FCP；其餘頁面全部依路由拆 chunk。
const PrivacyPage = lazy(() =>
  import('./pages/PrivacyPage.js').then((m) => ({ default: m.PrivacyPage })),
);
const LessonEditorPage = lazy(() =>
  import('./pages/LessonEditorPage.js').then((m) => ({ default: m.LessonEditorPage })),
);
const LeadConsolePage = lazy(() =>
  import('./pages/LeadConsolePage.js').then((m) => ({ default: m.LeadConsolePage })),
);
const BridgeJoinPage = lazy(() =>
  import('./pages/BridgeJoinPage.js').then((m) => ({ default: m.BridgeJoinPage })),
);
const HubExplorePage = lazy(() =>
  import('./pages/hub/HubExplorePage.js').then((m) => ({ default: m.HubExplorePage })),
);
const HubDetailPage = lazy(() =>
  import('./pages/hub/HubDetailPage.js').then((m) => ({ default: m.HubDetailPage })),
);
const HubCreatePage = lazy(() =>
  import('./pages/hub/HubCreatePage.js').then((m) => ({ default: m.HubCreatePage })),
);
const HubBagPage = lazy(() =>
  import('./pages/hub/HubBagPage.js').then((m) => ({ default: m.HubBagPage })),
);
const HubAlliancePage = lazy(() =>
  import('./pages/hub/HubAlliancePage.js').then((m) => ({ default: m.HubAlliancePage })),
);
const HubAdminPage = lazy(() =>
  import('./pages/hub/HubAdminPage.js').then((m) => ({ default: m.HubAdminPage })),
);
const ProjectorPage = lazy(() =>
  import('./pages/ProjectorPage.js').then((m) => ({ default: m.ProjectorPage })),
);
const StudentSessionPage = lazy(() =>
  import('./pages/StudentSessionPage.js').then((m) => ({ default: m.StudentSessionPage })),
);
const FieldPage = lazy(() =>
  import('./pages/FieldPage.js').then((m) => ({ default: m.FieldPage })),
);
const FieldGuestPage = lazy(() =>
  import('./pages/FieldGuestPage.js').then((m) => ({ default: m.FieldGuestPage })),
);
const AuditSessionPage = lazy(() =>
  import('./pages/AuditSessionPage.js').then((m) => ({ default: m.AuditSessionPage })),
);
const RemoteJoinPage = lazy(() =>
  import('./pages/RemoteJoinPage.js').then((m) => ({ default: m.RemoteJoinPage })),
);
const ImpactVerifyPage = lazy(() =>
  import('./pages/ImpactVerifyPage.js').then((m) => ({ default: m.ImpactVerifyPage })),
);
const SchoolDashboardPage = lazy(() =>
  import('./pages/school/SchoolDashboardPage.js').then((m) => ({ default: m.SchoolDashboardPage })),
);
const SchoolCoursesPage = lazy(() =>
  import('./pages/school/SchoolCoursesPage.js').then((m) => ({ default: m.SchoolCoursesPage })),
);
const SchoolUsersPage = lazy(() =>
  import('./pages/school/SchoolUsersPage.js').then((m) => ({ default: m.SchoolUsersPage })),
);
const SchoolPortfoliosPage = lazy(() =>
  import('./pages/school/SchoolPortfoliosPage.js').then((m) => ({ default: m.SchoolPortfoliosPage })),
);
const SchoolVideoPage = lazy(() =>
  import('./pages/school/SchoolVideoPage.js').then((m) => ({ default: m.SchoolVideoPage })),
);
const SchoolSchedulesPage = lazy(() =>
  import('./pages/school/SchoolSchedulesPage.js').then((m) => ({ default: m.SchoolSchedulesPage })),
);
const SchoolCalendarPage = lazy(() =>
  import('./pages/school/SchoolCalendarPage.js').then((m) => ({ default: m.SchoolCalendarPage })),
);
const SchoolModuleFlagsPage = lazy(() =>
  import('./pages/school/SchoolModuleFlagsPage.js').then((m) => ({ default: m.SchoolModuleFlagsPage })),
);
const AiGovernancePage = lazy(() =>
  import('./pages/school/AiGovernancePage.js').then((m) => ({ default: m.AiGovernancePage })),
);
const SchoolIntegrationsPage = lazy(() =>
  import('./pages/school/SchoolIntegrationsPage.js').then((m) => ({ default: m.SchoolIntegrationsPage })),
);
const TeacherDashboardPage = lazy(() =>
  import('./pages/teacher/TeacherDashboardPage.js').then((m) => ({ default: m.TeacherDashboardPage })),
);
const TeacherCoursesPage = lazy(() =>
  import('./pages/teacher/TeacherCoursesPage.js').then((m) => ({ default: m.TeacherCoursesPage })),
);
const TeacherLessonsPage = lazy(() =>
  import('./pages/teacher/TeacherLessonsPage.js').then((m) => ({ default: m.TeacherLessonsPage })),
);
const TeacherImpactPage = lazy(() =>
  import('./pages/teacher/TeacherImpactPage.js').then((m) => ({ default: m.TeacherImpactPage })),
);
const TeacherSessionsPage = lazy(() =>
  import('./pages/teacher/TeacherSessionsPage.js').then((m) => ({ default: m.TeacherSessionsPage })),
);
const TeacherStudentsPage = lazy(() =>
  import('./pages/teacher/TeacherStudentsPage.js').then((m) => ({ default: m.TeacherStudentsPage })),
);
const TeacherCommunityPage = lazy(() =>
  import('./pages/teacher/TeacherCommunityPage.js').then((m) => ({ default: m.TeacherCommunityPage })),
);
const TeacherCoPrepPage = lazy(() =>
  import('./pages/teacher/TeacherCoPrepPage.js').then((m) => ({ default: m.TeacherCoPrepPage })),
);
const TeacherPortfoliosPage = lazy(() =>
  import('./pages/teacher/TeacherPortfoliosPage.js').then((m) => ({ default: m.TeacherPortfoliosPage })),
);
const TeacherSchedulesPage = lazy(() =>
  import('./pages/teacher/TeacherSchedulesPage.js').then((m) => ({ default: m.TeacherSchedulesPage })),
);
const StudentDashboardPage = lazy(() =>
  import('./pages/student/StudentDashboardPage.js').then((m) => ({ default: m.StudentDashboardPage })),
);
const StudentCoursesPage = lazy(() =>
  import('./pages/student/StudentCoursesPage.js').then((m) => ({ default: m.StudentCoursesPage })),
);
const StudentPreClassPage = lazy(() =>
  import('./pages/student/StudentPreClassPage.js').then((m) => ({ default: m.StudentPreClassPage })),
);
const StudentReviewPage = lazy(() =>
  import('./pages/student/StudentReviewPage.js').then((m) => ({ default: m.StudentReviewPage })),
);
const StudentPortfolioPage = lazy(() =>
  import('./pages/student/StudentPortfolioPage.js').then((m) => ({ default: m.StudentPortfolioPage })),
);
const StudentCommunityPage = lazy(() =>
  import('./pages/student/StudentCommunityPage.js').then((m) => ({ default: m.StudentCommunityPage })),
);
const StudentContentPage = lazy(() =>
  import('./pages/student/StudentContentPage.js').then((m) => ({ default: m.StudentContentPage })),
);
const StudentHistoryPage = lazy(() =>
  import('./pages/student/StudentHistoryPage.js').then((m) => ({ default: m.StudentHistoryPage })),
);
const StudentCalendarPage = lazy(() =>
  import('./pages/student/StudentCalendarPage.js').then((m) => ({ default: m.StudentCalendarPage })),
);
const StudentSchedulesPage = lazy(() =>
  import('./pages/student/StudentSchedulesPage.js').then((m) => ({ default: m.StudentSchedulesPage })),
);
const ParentDashboardPage = lazy(() =>
  import('./pages/parent/ParentDashboardPage.js').then((m) => ({ default: m.ParentDashboardPage })),
);
const ParentReportsPage = lazy(() =>
  import('./pages/parent/ParentReportsPage.js').then((m) => ({ default: m.ParentReportsPage })),
);
const TeacherAssignmentsPage = lazy(() =>
  import('./pages/teacher/TeacherAssignmentsPage.js').then((m) => ({ default: m.TeacherAssignmentsPage })),
);
const StudentAssignmentsPage = lazy(() =>
  import('./pages/student/StudentAssignmentsPage.js').then((m) => ({ default: m.StudentAssignmentsPage })),
);
const StudentAssignmentDetailPage = lazy(() =>
  import('./pages/student/StudentAssignmentDetailPage.js').then((m) => ({ default: m.StudentAssignmentDetailPage })),
);

const StudentSelfDirectedPage = lazy(() =>
  import('./pages/student/StudentSelfDirectedPage.js').then((m) => ({ default: m.StudentSelfDirectedPage })),
);
const StudentErrorNotebookPage = lazy(() =>
  import('./pages/student/StudentErrorNotebookPage.js').then((m) => ({ default: m.StudentErrorNotebookPage })),
);
const TeacherSelfDirectedPage = lazy(() =>
  import('./pages/teacher/TeacherSelfDirectedPage.js').then((m) => ({ default: m.TeacherSelfDirectedPage })),
);

const SCHOOL_ROLES = ['super_admin', 'org_admin'] as const;
const TEACHER_ROLES = ['super_admin', 'org_admin', 'teacher'] as const;

function ImpactVerifyPageRoute() {
  const { id } = useParams<{ id: string }>();
  return <ImpactVerifyPage id={id ?? ''} />;
}

function RootLandingRoute() {
  const isLearnHost =
    typeof window !== 'undefined' && window.location.hostname.startsWith('learn.');
  return isLearnHost ? <HubExplorePage /> : <LandingPage />;
}

function RouteFallback() {
  return (
    <main
      className="grid min-h-[40dvh] place-items-center bg-surface-canvas p-6 text-text-secondary"
      role="status"
      aria-live="polite"
    >
      頁面載入中…
    </main>
  );
}

export function App() {
  return (
    <SystemCapabilitiesProvider>
      <ModuleFlagsProvider>
        <SupportWidgetGuard />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
        <Route path="/verify/impact/:id" element={<ImpactVerifyPageRoute />} />
        <Route path="/" element={<RootLandingRoute />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/hub" element={<HubExplorePage />} />
        <Route path="/hub/resources/:id" element={<HubDetailPage />} />
        <Route path="/hub/create" element={<HubCreatePage />} />
        <Route path="/hub/bag" element={<HubBagPage />} />
        <Route path="/hub/alliance" element={<HubAlliancePage />} />
        <Route path="/hub/admin" element={<HubAdminPage />} />

        <Route
          path="/school"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolDashboardPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/courses"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolCoursesPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/users"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolUsersPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/portfolios"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolPortfoliosPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/video"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolVideoPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/ai"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <AiGovernancePage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/schedules"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolSchedulesPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/calendar"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolCalendarPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/module-flags"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolModuleFlagsPage />
            </RoleGuard>
          }
        />
        <Route
          path="/school/integrations"
          element={
            <RoleGuard allowedRoles={[...SCHOOL_ROLES]}>
              <SchoolIntegrationsPage />
            </RoleGuard>
          }
        />

        <Route
          path="/teacher"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherDashboardPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/courses"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherCoursesPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/community"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherCommunityPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/co-prep"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherCoPrepPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/co-prep/:lessonId"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherCoPrepPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/lessons"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherLessonsPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/lessons/new"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <LessonEditorPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/lessons/:id/edit"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <LessonEditorPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/sessions"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherSessionsPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/impact"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherImpactPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/portfolios"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherPortfoliosPage />
            </RoleGuard>
          }
        />

        <Route
          path="/teacher/schedules"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherSchedulesPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/assignments"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherAssignmentsPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/students"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherStudentsPage />
            </RoleGuard>
          }
        />
        <Route
          path="/teacher/self-directed"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <TeacherSelfDirectedPage />
            </RoleGuard>
          }
        />

        <Route
          path="/student"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentDashboardPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/community"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentCommunityPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/content"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentContentPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/history"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentHistoryPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/calendar"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentCalendarPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/courses"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentCoursesPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/pre-class"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentPreClassPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/review"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentReviewPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/schedules"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentSchedulesPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/portfolio"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentPortfolioPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/assignments"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentAssignmentsPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/assignments/:distributionId"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentAssignmentDetailPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/self-directed"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentSelfDirectedPage />
            </RoleGuard>
          }
        />
        <Route
          path="/student/error-notebook"
          element={
            <RoleGuard allowedRoles={['student']}>
              <StudentErrorNotebookPage />
            </RoleGuard>
          }
        />

        <Route
          path="/parent"
          element={
            <RoleGuard allowedRoles={['parent']}>
              <ParentDashboardPage />
            </RoleGuard>
          }
        />
        <Route
          path="/parent/reports"
          element={
            <RoleGuard allowedRoles={['parent']}>
              <ParentReportsPage />
            </RoleGuard>
          }
        />

        <Route
          path="/sessions/:id/lead"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <LeadConsolePage />
            </RoleGuard>
          }
        />
        <Route
          path="/bridge/join"
          element={
            <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
              <BridgeJoinPage />
            </RoleGuard>
          }
        />
        <Route path="/sessions/:id/projector" element={<ProjectorPage />} />
        <Route path="/projector" element={<ProjectorPage />} />
        <Route path="/join" element={<StudentSessionPage />} />
        <Route path="/sessions/:id/student" element={<StudentSessionPage />} />
        <Route path="/sessions/:id/audit" element={<AuditSessionPage />} />
        <Route path="/field/:id" element={<FieldPage />} />
        <Route path="/field-guest" element={<FieldGuestPage />} />
        <Route path="/remote/join" element={<RemoteJoinPage />} />

            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      </ModuleFlagsProvider>
    </SystemCapabilitiesProvider>
  );
}
