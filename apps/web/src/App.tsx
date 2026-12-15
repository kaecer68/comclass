import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage.js';
import { LandingPage } from './pages/LandingPage.js';
import { LessonEditorPage } from './pages/LessonEditorPage.js';
import { LeadConsolePage } from './pages/LeadConsolePage.js';
import { ProjectorPage } from './pages/ProjectorPage.js';
import { StudentSessionPage } from './pages/StudentSessionPage.js';
import { FieldPage } from './pages/FieldPage.js';
import { RoleGuard } from './components/RoleGuard.js';
import { SchoolDashboardPage } from './pages/school/SchoolDashboardPage.js';
import { SchoolCoursesPage } from './pages/school/SchoolCoursesPage.js';
import { SchoolUsersPage } from './pages/school/SchoolUsersPage.js';
import { SchoolPortfoliosPage } from './pages/school/SchoolPortfoliosPage.js';
import { SchoolVideoPage } from './pages/school/SchoolVideoPage.js';
import { AiGovernancePage } from './pages/school/AiGovernancePage.js';
import { TeacherDashboardPage } from './pages/teacher/TeacherDashboardPage.js';
import { TeacherCoursesPage } from './pages/teacher/TeacherCoursesPage.js';
import { TeacherLessonsPage } from './pages/teacher/TeacherLessonsPage.js';
import { TeacherImpactPage } from './pages/teacher/TeacherImpactPage.js';
import { ImpactVerifyPage } from './pages/ImpactVerifyPage.js';
import { TeacherSessionsPage } from './pages/teacher/TeacherSessionsPage.js';
import { TeacherStudentsPage } from './pages/teacher/TeacherStudentsPage.js';
import { TeacherCommunityPage } from './pages/teacher/TeacherCommunityPage.js';
import { StudentDashboardPage } from './pages/student/StudentDashboardPage.js';
import { StudentCoursesPage } from './pages/student/StudentCoursesPage.js';
import { StudentPreClassPage } from './pages/student/StudentPreClassPage.js';
import { StudentReviewPage } from './pages/student/StudentReviewPage.js';
import { StudentPortfolioPage } from './pages/student/StudentPortfolioPage.js';
import { StudentCommunityPage } from './pages/student/StudentCommunityPage.js';
import { StudentContentPage } from './pages/student/StudentContentPage.js';
import { StudentHistoryPage } from './pages/student/StudentHistoryPage.js';
import { StudentCalendarPage } from './pages/student/StudentCalendarPage.js';
import { ParentDashboardPage } from './pages/parent/ParentDashboardPage.js';
import { ParentReportsPage } from './pages/parent/ParentReportsPage.js';
import { RemoteJoinPage } from './pages/RemoteJoinPage.js';

const SCHOOL_ROLES = ['super_admin', 'org_admin'] as const;
const TEACHER_ROLES = ['super_admin', 'org_admin', 'teacher'] as const;

function ImpactVerifyPageRoute() {
  const { id } = useParams<{ id: string }>();
  return <ImpactVerifyPage id={id ?? ''} />;
}

export function App() {
  return (
    <Routes>
      <Route path="/verify/impact/:id" element={<ImpactVerifyPageRoute />} />
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />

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
        path="/teacher/students"
        element={
          <RoleGuard allowedRoles={[...TEACHER_ROLES]}>
            <TeacherStudentsPage />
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
        path="/student/portfolio"
        element={
          <RoleGuard allowedRoles={['student']}>
            <StudentPortfolioPage />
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
      <Route path="/sessions/:id/projector" element={<ProjectorPage />} />
      <Route path="/projector" element={<ProjectorPage />} />
      <Route path="/join" element={<StudentSessionPage />} />
      <Route path="/sessions/:id/student" element={<StudentSessionPage />} />
      <Route path="/field/:id" element={<FieldPage />} />
      <Route path="/remote/join" element={<RemoteJoinPage />} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
