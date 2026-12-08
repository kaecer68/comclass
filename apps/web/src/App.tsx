import { Navigate, Route, Routes } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage.js';
import { LessonEditorPage } from './pages/LessonEditorPage.js';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/lessons/new" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/lessons/new" element={<LessonEditorPage />} />
    </Routes>
  );
}
