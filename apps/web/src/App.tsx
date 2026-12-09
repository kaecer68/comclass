import { Navigate, Route, Routes } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage.js';
import { LessonEditorPage } from './pages/LessonEditorPage.js';
import { LeadConsolePage } from './pages/LeadConsolePage.js';
import { ProjectorPage } from './pages/ProjectorPage.js';
import { StudentSessionPage } from './pages/StudentSessionPage.js';
import { AdminPage } from './pages/AdminPage.js';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/lessons/new" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/lessons/new" element={<LessonEditorPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/sessions/:id/lead" element={<LeadConsolePage />} />
      <Route path="/projector" element={<ProjectorPage />} />
      <Route path="/sessions/:id/projector" element={<ProjectorPage />} />
      <Route path="/join" element={<StudentSessionPage />} />
      <Route path="/sessions/:id/student" element={<StudentSessionPage />} />
    </Routes>
  );
}
